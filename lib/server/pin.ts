import "server-only";
import { requireSession } from "@/lib/server/auth";
import { same, sha256 } from "@/lib/server/account";
import { prisma } from "@/lib/server/prisma";
import type { RequestOf } from "@/lib/vault/protocol";

/**
 * A PIN is short, so on its own it could be guessed from the locked data in seconds. That's why
 * the key it opens is split: half is on the device, half is here. This half is only given out
 * after the right PIN, and is deleted after five wrong ones. Then the password is needed.
 *
 * A PIN belongs to one signed-in device and goes away when that device is signed out.
 */
export const PIN_TRIES = 5;

export async function setPin({ proof, secret }: RequestOf<"set-pin">) {
  const { session } = await requireSession();
  const data = { hash: sha256(proof), secret, failed: 0 };
  await prisma.pin.upsert({ where: { sessionId: session.id }, create: { sessionId: session.id, ...data }, update: data });
  return null;
}

export async function checkPin({ proof }: RequestOf<"check-pin">) {
  const { session } = await requireSession();
  // Counts the try before looking at it, so many tries at the same moment can't get around the limit.
  const [pin] = await prisma.pin.updateManyAndReturn({
    where: { sessionId: session.id, failed: { lt: PIN_TRIES } },
    data: { failed: { increment: 1 } },
  });
  if (pin && same(pin.hash, sha256(proof))) {
    await prisma.pin.updateMany({ where: { sessionId: session.id }, data: { failed: 0 } });
    return { secret: pin.secret, triesLeft: PIN_TRIES };
  }
  const triesLeft = pin ? PIN_TRIES - pin.failed : 0;
  if (triesLeft <= 0) await removePin();
  return { secret: null, triesLeft };
}

export async function removePin() {
  const { session } = await requireSession();
  await prisma.pin.deleteMany({ where: { sessionId: session.id } });
  return null;
}
