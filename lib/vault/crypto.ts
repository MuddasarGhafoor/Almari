import { argon2id } from "hash-wasm";
import { KDF, type KdfSettings } from "./kdf.ts";

/**
 * End-to-end encryption. Everything here runs in the browser; the storage side only ever gets
 * locked text.
 *
 *   password ──Argon2id──► master ──HKDF──► wrapping key ─┐
 *                                                         ├─ each unlocks a copy of the vault key
 *   recovery key ───────────────────HKDF──► wrapping key ─┘
 *   vault key (random) ──AES-256-GCM──► every note, task, folder and category
 *
 * Private notes have a second random key, the private key. It is locked with the password and the
 * recovery key in the same way, and with the PIN. The vault key stays on a signed-in device, so
 * the normal notes open right away; the private key never does, so nobody can read the private
 * notes there without the PIN or the password. Neither key says anything about the other.
 *
 * The server needs to know that it's really you. For that, HKDF makes a second, separate key from
 * the password (`authKey`) and from the recovery key (`recoveryProof`). Those are sent; the
 * password, recovery key and wrapping keys can't be worked out from them.
 *
 * The vault key never changes, so a new password only re-locks that one key, not every note.
 * The "vault/..." labels are part of the format: changing one makes existing data unreadable.
 * They don't use the app's name, so the app can be renamed.
 */

type Bytes = Uint8Array<ArrayBuffer>;

/** What is stored next to the notes. Safe to store: useless without the password or recovery key. */
export type VaultLock = {
  version: 1;
  kdf: KdfSettings;
  salt: string;
  /** The vault key, locked with the password */
  byPassword: string;
  /** The vault key, locked with the recovery key */
  byRecovery: string;
  /** The private key, locked in the same two ways. Accounts from before private notes don't have it yet. */
  private?: { byPassword: string; byRecovery: string };
};

export type Secret = { password: string } | { recoveryKey: string } | { wrappingKey: CryptoKey };

/** An unlocked key. `raw` is only for locking it again (a PIN, a new password): don't keep it longer than needed. */
export type VaultKey = { key: CryptoKey; raw: Bytes };

/** Wrong password or recovery key (or the stored data was changed). */
export class WrongSecretError extends Error {
  name = "WrongSecretError";
}

/** Weaker (or absurdly heavy) settings than these mean the stored lock was tampered with. */
const KDF_LIMITS = { memory: [19 * 1024, 1024 * 1024], iterations: [2, 20], parallelism: [1, 4] } as const;

export const MIN_PASSWORD_LENGTH = 10;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const text = (value: string) => encoder.encode(value) as Bytes;
const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Bytes {
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

// --- Locking and unlocking bytes ------------------------------------------------------------

const PREFIX = "v1.";
/** Folders, categories and notes of the private space, so a device knows them without the key */
const PRIVATE_PREFIX = "p1.";
const IV_LENGTH = 12;

export const isPrivate = (sealed: string) => sealed.startsWith(PRIVATE_PREFIX);

/** `context` says what the data is. Unlocking with another context fails, so data can't be swapped. */
async function seal(key: CryptoKey, data: Bytes, context: string, prefix = PREFIX): Promise<string> {
  const iv = randomBytes(IV_LENGTH);
  const locked = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: text(context) }, key, data);
  const out = new Uint8Array(IV_LENGTH + locked.byteLength);
  out.set(iv);
  out.set(new Uint8Array(locked), IV_LENGTH);
  return prefix + toBase64Url(out);
}

async function open(key: CryptoKey, sealed: string, context: string): Promise<Bytes> {
  if (!sealed.startsWith(PREFIX) && !isPrivate(sealed)) throw new Error("Unknown format.");
  const bytes = fromBase64Url(sealed.slice(sealed.indexOf(".") + 1));
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, IV_LENGTH), additionalData: text(context) },
    key,
    bytes.slice(IV_LENGTH),
  );
  return new Uint8Array(data);
}

/** The key can be used but not read back out of the browser's crypto store. */
const importAesKey = (bytes: Bytes) =>
  crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);

const hkdf = (info: string, salt: Bytes) => ({ name: "HKDF", hash: "SHA-256", salt, info: text(info) });

async function deriveWrappingKey(secret: Bytes, info: string, salt: Bytes = new Uint8Array(32)): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(hkdf(info, salt), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Proves to the server that someone has the secret, without giving it away. */
async function deriveProof(secret: Bytes, info: string): Promise<string> {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return toBase64Url(new Uint8Array(await crypto.subtle.deriveBits(hkdf(info, new Uint8Array(32)), base, 256)));
}

// --- Password and recovery key --------------------------------------------------------------

function checkKdf(kdf: KdfSettings) {
  for (const name of ["memory", "iterations", "parallelism"] as const) {
    const [min, max] = KDF_LIMITS[name];
    if (!Number.isInteger(kdf[name]) || kdf[name] < min || kdf[name] > max) {
      throw new Error("Unsafe password settings.");
    }
  }
}

export type PasswordKeys = { wrappingKey: CryptoKey; authKey: string };

/** The slow part: turns the password into the key for the vault and the key for signing in. */
export async function passwordKeys(password: string, { salt, kdf }: Pick<VaultLock, "salt" | "kdf">): Promise<PasswordKeys> {
  checkKdf(kdf);
  const master = await argon2id({
    // The same password typed on different keyboards must give the same bytes.
    password: password.normalize("NFKC"),
    salt: fromBase64Url(salt),
    memorySize: kdf.memory,
    iterations: kdf.iterations,
    parallelism: kdf.parallelism,
    hashLength: 32,
    outputType: "binary",
  });
  const bytes = new Uint8Array(master);
  return {
    wrappingKey: await deriveWrappingKey(bytes, "vault/v1/wrap/password"),
    authKey: await deriveProof(bytes, "vault/v1/auth/password"),
  };
}

// Crockford's alphabet: no I, L, O or U, so a key written on paper is hard to misread.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const RECOVERY_BYTES = 20;
const RECOVERY_CHARS = 32;

/** 160 random bits as eight groups of four: "7K3M-..." */
function formatRecoveryKey(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >> bits) & 31];
      value &= (1 << bits) - 1;
    }
  }
  return out.match(/.{4}/g)!.join("-");
}

/** Accepts small letters, spaces, missing dashes, and O / I / L typed for 0 / 1 / 1. */
function parseRecoveryKey(input: string): Bytes {
  const clean = input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replaceAll("O", "0")
    .replace(/[IL]/g, "1");
  const digits = [...clean].map((char) => ALPHABET.indexOf(char));
  if (clean.length !== RECOVERY_CHARS || digits.includes(-1)) throw new WrongSecretError();

  const out = new Uint8Array(RECOVERY_BYTES);
  let bits = 0;
  let value = 0;
  let index = 0;
  for (const digit of digits) {
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (value >> bits) & 255;
      value &= (1 << bits) - 1;
    }
  }
  return out;
}

const recoveryWrappingKey = (recoveryKey: string) =>
  deriveWrappingKey(parseRecoveryKey(recoveryKey), "vault/v1/wrap/recovery");

export const recoveryProof = (recoveryKey: string) => deriveProof(parseRecoveryKey(recoveryKey), "vault/v1/auth/recovery");

const BY_PASSWORD = "vault/v1/key/password";
const BY_RECOVERY = "vault/v1/key/recovery";
const PRIVATE_BY_PASSWORD = "vault/v1/private/key/password";
const PRIVATE_BY_RECOVERY = "vault/v1/private/key/recovery";
const PRIVATE_BY_PIN = "vault/v1/private/key/pin";

const vaultKey = async (raw: Bytes): Promise<VaultKey> => ({ raw, key: await importAesKey(raw) });

async function openVaultKey(wrappingKey: CryptoKey, sealed: string, context: string): Promise<VaultKey> {
  let raw: Bytes;
  try {
    raw = await open(wrappingKey, sealed, context);
  } catch {
    throw new WrongSecretError();
  }
  return vaultKey(raw);
}

/** The slow part is done once, also when both keys are opened. */
const prepare = async (lock: VaultLock, secret: Secret) =>
  "password" in secret ? { wrappingKey: (await passwordKeys(secret.password, lock)).wrappingKey } : secret;

/** Throws WrongSecretError when the password or recovery key is wrong. */
export async function unlockVault(lock: VaultLock, secret: Secret): Promise<VaultKey> {
  const ready = await prepare(lock, secret);
  if ("recoveryKey" in ready) return openVaultKey(await recoveryWrappingKey(ready.recoveryKey), lock.byRecovery, BY_RECOVERY);
  return openVaultKey(ready.wrappingKey, lock.byPassword, BY_PASSWORD);
}

/** The key of the private notes. Throws WrongSecretError when the password or recovery key is wrong. */
export async function unlockPrivate(lock: VaultLock, secret: Secret): Promise<VaultKey> {
  if (!lock.private) throw new Error("There is no private key yet.");
  const ready = await prepare(lock, secret);
  if ("recoveryKey" in ready) {
    return openVaultKey(await recoveryWrappingKey(ready.recoveryKey), lock.private.byRecovery, PRIVATE_BY_RECOVERY);
  }
  return openVaultKey(ready.wrappingKey, lock.private.byPassword, PRIVATE_BY_PASSWORD);
}

async function newRecoveryKey(vaultRaw: Bytes, privateRaw: Bytes) {
  const recoveryKey = formatRecoveryKey(randomBytes(RECOVERY_BYTES));
  const wrappingKey = await recoveryWrappingKey(recoveryKey);
  return {
    recoveryKey,
    recoveryProof: await recoveryProof(recoveryKey),
    byRecovery: await seal(wrappingKey, vaultRaw, BY_RECOVERY),
    privateByRecovery: await seal(wrappingKey, privateRaw, PRIVATE_BY_RECOVERY),
  };
}

/** Makes a new vault. Show `recoveryKey` once and never store it. */
export async function createVault(password: string) {
  const vault = await vaultKey(randomBytes(32));
  const privateRaw = randomBytes(32);
  const { recoveryKey, recoveryProof: proof, byRecovery, privateByRecovery } = await newRecoveryKey(vault.raw, privateRaw);
  const { settings, wrappingKey, authKey } = await newPasswordKeys(password);
  const lock: VaultLock = {
    version: 1,
    ...settings,
    byPassword: await seal(wrappingKey, vault.raw, BY_PASSWORD),
    byRecovery,
    private: { byPassword: await seal(wrappingKey, privateRaw, PRIVATE_BY_PASSWORD), byRecovery: privateByRecovery },
  };
  return { ...vault, lock, authKey, recoveryKey, recoveryProof: proof };
}

/**
 * For accounts from before private notes: adds the private key. The recovery key has to open it
 * too, and nobody has that at hand, so a new recovery key replaces the old one.
 */
export async function addPrivate(lock: VaultLock, secret: { wrappingKey: CryptoKey }) {
  const vault = await unlockVault(lock, secret);
  const key = await vaultKey(randomBytes(32));
  const { recoveryKey, recoveryProof: proof, byRecovery, privateByRecovery } = await newRecoveryKey(vault.raw, key.raw);
  const byPassword = await seal(secret.wrappingKey, key.raw, PRIVATE_BY_PASSWORD);
  const next: VaultLock = { ...lock, byRecovery, private: { byPassword, byRecovery: privateByRecovery } };
  return { key, lock: next, recoveryKey, recoveryProof: proof };
}

async function newPasswordKeys(password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error("The password is too short.");
  const settings = { kdf: KDF, salt: toBase64Url(randomBytes(16)) };
  return { settings, ...(await passwordKeys(password, settings)) };
}

/** Sets a new password with the old one or the recovery key. The notes, PIN and recovery key stay as they are. */
export async function changePassword(lock: VaultLock, secret: Secret, newPassword: string) {
  const ready = await prepare(lock, secret);
  const vault = await unlockVault(lock, ready);
  const hidden = lock.private && (await unlockPrivate(lock, ready));
  const { settings, wrappingKey, authKey } = await newPasswordKeys(newPassword);
  const next: VaultLock = { ...lock, ...settings, byPassword: await seal(wrappingKey, vault.raw, BY_PASSWORD) };
  if (lock.private && hidden) next.private = { ...lock.private, byPassword: await seal(wrappingKey, hidden.raw, PRIVATE_BY_PASSWORD) };
  return { ...vault, authKey, lock: next };
}

// --- PIN ------------------------------------------------------------------------------------

/**
 * The PIN opens the private notes, on every device of the account. Can't be opened with the PIN
 * alone: that needs `secret`, which the server only gives after the right PIN, five tries at most
 * (lib/server/pin.ts).
 */
type PinLock = { half: string; byPin: string };

/**
 * How it is stored: locked with the vault key, so the server, which has the other half, can't use
 * it. `id` is new for every PIN.
 */
export type SealedPin = { id: string; sealed: string };

export const PIN_LENGTH = 4;

const pinContext = (id: string) => `vault/v1/private/pin/${id}`;
const readPin = async (key: CryptoKey, { id, sealed }: SealedPin): Promise<PinLock> =>
  JSON.parse(decoder.decode(await open(key, sealed, pinContext(id))));

/** The random half is mixed in, so the server can't find out the PIN by trying them all. */
const proofOf = (half: string, pin: string) => deriveProof(fromBase64Url(half), `vault/v1/auth/pin/${pin}`);

/** Proves to the server that the right PIN was typed. */
export const pinProof = async (key: CryptoKey, lock: SealedPin, pin: string) => proofOf((await readPin(key, lock)).half, pin);

const pinWrappingKey = (half: string, secret: string) =>
  deriveWrappingKey(fromBase64Url(secret), "vault/v1/wrap/pin", fromBase64Url(half));

/** `key` is the vault key, `raw` the private key. */
export async function createPin(
  key: CryptoKey,
  raw: Bytes,
  pin: string,
): Promise<{ lock: SealedPin; proof: string; secret: string }> {
  if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) throw new Error("Not a PIN.");
  const half = toBase64Url(randomBytes(32));
  const secret = toBase64Url(randomBytes(32));
  const byPin = await seal(await pinWrappingKey(half, secret), raw, PRIVATE_BY_PIN);
  const id = crypto.randomUUID();
  const lock: PinLock = { half, byPin };
  const sealed = await seal(key, text(JSON.stringify(lock)), pinContext(id));
  return { lock: { id, sealed }, proof: await proofOf(half, pin), secret };
}

/** The private key. */
export async function unlockWithPin(key: CryptoKey, lock: SealedPin, secret: string): Promise<VaultKey> {
  const { half, byPin } = await readPin(key, lock);
  return openVaultKey(await pinWrappingKey(half, secret), byPin, PRIVATE_BY_PIN);
}

// --- Folders, categories and notes ----------------------------------------------------------

/** `private` is null while the private notes are locked. */
export type SpaceKeys = { normal: CryptoKey; private: CryptoKey | null };

const recordContext = (id: string, inPrivate: boolean) => `vault/v1/${inPrivate ? "private/" : ""}record/${id}`;

export async function lockRecord(key: CryptoKey, id: string, data: unknown, inPrivate = false): Promise<string> {
  return seal(key, text(JSON.stringify(data)), recordContext(id, inPrivate), inPrivate ? PRIVATE_PREFIX : PREFIX);
}

export async function unlockRecord<T>(key: CryptoKey, id: string, sealed: string): Promise<T> {
  return JSON.parse(decoder.decode(await open(key, sealed, recordContext(id, isPrivate(sealed))))) as T;
}
