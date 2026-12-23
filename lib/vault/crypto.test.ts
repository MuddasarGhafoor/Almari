import assert from "node:assert/strict";
import { before, test } from "node:test";
import {
  changePassword,
  createPin,
  createVault,
  lockRecord,
  passwordKeys,
  pinProof,
  recoveryProof,
  unlockRecord,
  unlockVault,
  unlockWithPin,
  WrongSecretError,
  type VaultLock,
} from "./crypto.ts";

const PASSWORD = "correct horse battery";
const note = { title: "Web dev interview", body: "میں ایک ڈویلپر ہوں 👋" };
let vault: Awaited<ReturnType<typeof createVault>>;

before(async () => {
  vault = await createVault(PASSWORD);
});

test("the password opens the vault and reads a note", async () => {
  const sealed = await lockRecord(vault.key, "n1", note);
  const { key } = await unlockVault(vault.lock, { password: PASSWORD });
  assert.deepEqual(await unlockRecord(key, "n1", sealed), note);
});

test("the recovery key opens the same vault, also when typed carelessly", async () => {
  const sealed = await lockRecord(vault.key, "n1", note);
  const careless = vault.recoveryKey.toLowerCase().replaceAll("-", " ").replaceAll("0", "o").replaceAll("1", "l");
  for (const recoveryKey of [vault.recoveryKey, careless]) {
    const { key } = await unlockVault(vault.lock, { recoveryKey });
    assert.deepEqual(await unlockRecord(key, "n1", sealed), note);
  }
});

test("recovery keys have the promised shape and are never the same", async () => {
  assert.match(vault.recoveryKey, /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.notEqual((await createVault(PASSWORD)).recoveryKey, vault.recoveryKey);
});

test("a wrong password or recovery key is refused", async () => {
  const other = (vault.recoveryKey[0] === "A" ? "B" : "A") + vault.recoveryKey.slice(1);
  const wrong = [{ password: PASSWORD + "x" }, { recoveryKey: other }, { recoveryKey: "short" }, { recoveryKey: "" }];
  for (const secret of wrong) await assert.rejects(unlockVault(vault.lock, secret), WrongSecretError);
});

test("a new password works, the old one stops, notes and recovery key stay", async () => {
  const sealed = await lockRecord(vault.key, "n1", note);
  const { lock: viaPassword } = await changePassword(vault.lock, { password: PASSWORD }, "a brand new password");
  const { lock: viaRecovery } = await changePassword(vault.lock, { recoveryKey: vault.recoveryKey }, "a brand new password");
  for (const lock of [viaPassword, viaRecovery]) {
    const { key } = await unlockVault(lock, { password: "a brand new password" });
    assert.deepEqual(await unlockRecord(key, "n1", sealed), note);
    await assert.rejects(unlockVault(lock, { password: PASSWORD }), WrongSecretError);
    await unlockVault(lock, { recoveryKey: vault.recoveryKey });
  }
});

test("nothing readable is stored", async () => {
  const stored = JSON.stringify(vault.lock) + (await lockRecord(vault.key, "n1", note));
  for (const secret of ["interview", PASSWORD, vault.recoveryKey, vault.recoveryKey.replaceAll("-", "")]) {
    assert.ok(!stored.includes(secret));
  }
});

test("the same note locks differently every time", async () => {
  assert.notEqual(await lockRecord(vault.key, "n1", note), await lockRecord(vault.key, "n1", note));
});

test("changed or swapped data is refused", async () => {
  const sealed = await lockRecord(vault.key, "n1", note);
  const at = 40;
  const changed = sealed.slice(0, at) + (sealed[at] === "A" ? "B" : "A") + sealed.slice(at + 1);
  await assert.rejects(unlockRecord(vault.key, "n1", changed));
  await assert.rejects(unlockRecord(vault.key, "n2", sealed));
  await assert.rejects(unlockRecord((await createVault(PASSWORD)).key, "n1", sealed));
});

test("weakened password settings are refused", async () => {
  const weak: VaultLock = { ...vault.lock, kdf: { memory: 8, iterations: 1, parallelism: 1 } };
  await assert.rejects(unlockVault(weak, { password: PASSWORD }), /Unsafe/);
});

test("the vault key can't be read out", async () => {
  await assert.rejects(crypto.subtle.exportKey("raw", vault.key));
});

test("short passwords are refused", async () => {
  await assert.rejects(createVault("123456789"), /too short/);
});

test("the sign-in key is always the same for a password, and doesn't open the vault", async () => {
  const keys = await passwordKeys(PASSWORD, vault.lock);
  assert.equal(keys.authKey, vault.authKey);
  assert.notEqual((await passwordKeys(PASSWORD + "x", vault.lock)).authKey, vault.authKey);
  assert.deepEqual((await unlockVault(vault.lock, { wrappingKey: keys.wrappingKey })).raw, vault.raw);
  const bytes = Uint8Array.from(atob(vault.authKey.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
  const wrappingKey = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["decrypt"]);
  await assert.rejects(unlockVault(vault.lock, { wrappingKey }), WrongSecretError);
});

test("the recovery proof is the same for a carelessly typed key, and isn't the key", async () => {
  assert.equal(await recoveryProof(vault.recoveryKey.toLowerCase().replaceAll("-", " ")), vault.recoveryProof);
  await assert.rejects(unlockVault(vault.lock, { recoveryKey: vault.recoveryProof }), WrongSecretError);
});

test("a PIN opens the vault only together with the server's half", async () => {
  const pin = await createPin(vault.raw, "4821");
  assert.equal(await pinProof(pin.lock.half, "4821"), pin.proof);
  assert.notEqual(await pinProof(pin.lock.half, "4822"), pin.proof);
  assert.deepEqual((await unlockWithPin(pin.lock, pin.secret)).raw, vault.raw);
  const other = await createPin(vault.raw, "4821");
  assert.notEqual(other.proof, pin.proof);
  await assert.rejects(unlockWithPin(pin.lock, other.secret), WrongSecretError);
  await assert.rejects(createPin(vault.raw, "48a1"), /Not a PIN/);
});
