import { argon2id } from "hash-wasm";
import { KDF, type KdfSettings } from "./kdf.ts";

/**
 * End-to-end encryption. Everything here runs in the browser; the storage side only ever gets
 * locked text.
 *
 *   password ──Argon2id──► master ──HKDF──► wrapping key ─┐
 *                                                         ├─ each unlocks a copy of the vault key
 *   recovery key ───────────────────HKDF──► wrapping key ─┘
 *   vault key (random) ──AES-256-GCM──► every folder, category and note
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
};

export type Secret = { password: string } | { recoveryKey: string } | { wrappingKey: CryptoKey };

/** An unlocked vault. `raw` is only for setting up a PIN: don't keep it longer than needed. */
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
const IV_LENGTH = 12;

/** `context` says what the data is. Unlocking with another context fails, so data can't be swapped. */
async function seal(key: CryptoKey, data: Bytes, context: string): Promise<string> {
  const iv = randomBytes(IV_LENGTH);
  const locked = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: text(context) }, key, data);
  const out = new Uint8Array(IV_LENGTH + locked.byteLength);
  out.set(iv);
  out.set(new Uint8Array(locked), IV_LENGTH);
  return PREFIX + toBase64Url(out);
}

async function open(key: CryptoKey, sealed: string, context: string): Promise<Bytes> {
  if (!sealed.startsWith(PREFIX)) throw new Error("Unknown format.");
  const bytes = fromBase64Url(sealed.slice(PREFIX.length));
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
const BY_PIN = "vault/v1/key/pin";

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

/** Throws WrongSecretError when the password or recovery key is wrong. */
export async function unlockVault(lock: VaultLock, secret: Secret): Promise<VaultKey> {
  if ("recoveryKey" in secret) return openVaultKey(await recoveryWrappingKey(secret.recoveryKey), lock.byRecovery, BY_RECOVERY);
  const wrappingKey = "password" in secret ? (await passwordKeys(secret.password, lock)).wrappingKey : secret.wrappingKey;
  return openVaultKey(wrappingKey, lock.byPassword, BY_PASSWORD);
}

async function lockWithPassword(raw: Bytes, password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error("The password is too short.");
  const settings = { kdf: KDF, salt: toBase64Url(randomBytes(16)) };
  const { wrappingKey, authKey } = await passwordKeys(password, settings);
  return { authKey, part: { ...settings, byPassword: await seal(wrappingKey, raw, BY_PASSWORD) } };
}

/** Makes a new vault. Show `recoveryKey` once and never store it. */
export async function createVault(password: string) {
  const vault = await vaultKey(randomBytes(32));
  const recoveryKey = formatRecoveryKey(randomBytes(RECOVERY_BYTES));
  const { authKey, part } = await lockWithPassword(vault.raw, password);
  const byRecovery = await seal(await recoveryWrappingKey(recoveryKey), vault.raw, BY_RECOVERY);
  const lock: VaultLock = { version: 1, ...part, byRecovery };
  return { ...vault, lock, authKey, recoveryKey, recoveryProof: await recoveryProof(recoveryKey) };
}

/** Sets a new password with the old one or the recovery key. The notes and recovery key stay as they are. */
export async function changePassword(lock: VaultLock, secret: Secret, newPassword: string) {
  const vault = await unlockVault(lock, secret);
  const { authKey, part } = await lockWithPassword(vault.raw, newPassword);
  return { ...vault, authKey, lock: { ...lock, ...part } as VaultLock };
}

// --- PIN ------------------------------------------------------------------------------------

/**
 * Kept on the device. Can't be opened with the PIN alone: that needs `secret`, which the server
 * only gives after the right PIN, five tries at most (lib/server/pin.ts).
 */
export type PinLock = { half: string; byPin: string };

export const PIN_LENGTH = 4;

/** The device's random half is mixed in, so the server can't find out the PIN by trying them all. */
export const pinProof = (half: string, pin: string) => deriveProof(fromBase64Url(half), `vault/v1/auth/pin/${pin}`);

const pinWrappingKey = (half: string, secret: string) =>
  deriveWrappingKey(fromBase64Url(secret), "vault/v1/wrap/pin", fromBase64Url(half));

export async function createPin(raw: Bytes, pin: string): Promise<{ lock: PinLock; proof: string; secret: string }> {
  if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) throw new Error("Not a PIN.");
  const half = toBase64Url(randomBytes(32));
  const secret = toBase64Url(randomBytes(32));
  const byPin = await seal(await pinWrappingKey(half, secret), raw, BY_PIN);
  return { lock: { half, byPin }, proof: await pinProof(half, pin), secret };
}

export const unlockWithPin = async ({ half, byPin }: PinLock, secret: string) =>
  openVaultKey(await pinWrappingKey(half, secret), byPin, BY_PIN);

// --- Folders, categories and notes ----------------------------------------------------------

const recordContext = (id: string) => `vault/v1/record/${id}`;

export async function lockRecord(key: CryptoKey, id: string, data: unknown): Promise<string> {
  return seal(key, text(JSON.stringify(data)), recordContext(id));
}

export async function unlockRecord<T>(key: CryptoKey, id: string, sealed: string): Promise<T> {
  return JSON.parse(decoder.decode(await open(key, sealed, recordContext(id)))) as T;
}
