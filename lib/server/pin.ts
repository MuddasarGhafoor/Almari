import "server-only";
import { same, sha256 } from "@/lib/server/account";
import { requireSession } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import type { RequestOf } from "@/lib/vault/protocol";

/**
 * The PIN opens the private notes, on every device of the account.
 *
 * A PIN is short, so on its own it could be guessed from the locked data in seconds. That's why
 * the key it opens is split: half is with the devices (`sealed`, which only they can read), half
 * is here. This half is only given out after the right PIN, and the PIN is deleted after five
 * wrong ones. Then the password is needed.
 */
const PIN_TRIES = 5;

const shown = { select: { id: true, sealed: true } } as const;

export const pinOf = (userId: string) => prisma.privatePin.findUnique({ where: { userId }, ...shown });

/** The locked keys and the PIN as they are now: another device can have changed them. */
export async function account() {
  const { user } = await requireSession();
  const vault = await prisma.vault.findUniqueOrThrow({ where: { userId: user.id }, select: { lock: true, privatePin: shown } });
  return { lock: vault.lock as RequestOf<"sign-up">["lock"], pin: vault.privatePin };
}

export async function setPin({ id, sealed, proof, secret }: RequestOf<"set-pin">) {
  const { user } = await requireSession();
  const data = { id, sealed, hash: sha256(proof), secret, failed: 0, createdAt: new Date() };
  await prisma.privatePin.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
  return null;
}

export async function checkPin({ id, proof }: RequestOf<"check-pin">) {
  const { user } = await requireSession();
  // Counts the try before looking at it, so many tries at the same moment can't get around the limit.
  const [pin] = await prisma.privatePin.updateManyAndReturn({
    where: { userId: user.id, id, failed: { lt: PIN_TRIES } },
    data: { failed: { increment: 1 } },
  });
  // Another PIN was set in the meantime, or there is none.
  if (!pin) return { secret: null, triesLeft: 0, pin: await pinOf(user.id) };
  const current = { id: pin.id, sealed: pin.sealed };
  if (same(pin.hash, sha256(proof))) {
    await prisma.privatePin.updateMany({ where: { userId: user.id, id }, data: { failed: 0 } });
    return { secret: pin.secret, triesLeft: PIN_TRIES, pin: current };
  }
  const triesLeft = PIN_TRIES - pin.failed;
  if (triesLeft > 0) return { secret: null, triesLeft, pin: current };
  await prisma.privatePin.deleteMany({ where: { userId: user.id, id } });
  return { secret: null, triesLeft: 0, pin: null };
}
