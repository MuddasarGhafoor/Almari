import "server-only";
import { createHash } from "node:crypto";
import { PublicError } from "@/lib/server/errors";
import { prisma } from "@/lib/server/prisma";

/**
 * How often someone can try. Counts live in the database because the app can run on several
 * servers at once. Keys are hashed: no emails or IP addresses are stored.
 */

const MINUTE = 60;
type Limit = { key: string; max: number; seconds: number };

const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);
const signInKey = (email: string) => `sign-in:${hash(email)}`;

export const limits = {
  /** Emails with a code: each one costs an email, and could annoy someone else. */
  sendCode: (email: string, ip: string): Limit[] => [
    { key: `code-send:${hash(email)}`, max: 5, seconds: 60 * MINUTE },
    { key: `code-send-ip:${hash(ip)}`, max: 20, seconds: 60 * MINUTE },
  ],
  /** Typing the code. A new code doesn't give new tries. */
  signUp: (email: string, ip: string): Limit[] => [
    { key: `code-try:${hash(email)}:${hash(ip)}`, max: 5, seconds: 15 * MINUTE },
    { key: `code-try:${hash(email)}`, max: 20, seconds: 15 * MINUTE },
  ],
  signIn: (email: string, ip: string): Limit[] => [
    // One person guessing one account
    { key: `${signInKey(email)}:${hash(ip)}`, max: 5, seconds: 15 * MINUTE },
    // One account, guessed from many places
    { key: signInKey(email), max: 30, seconds: 15 * MINUTE },
    // Many accounts from one place (high, because homes and campuses share one address)
    { key: `sign-in-ip:${hash(ip)}`, max: 60, seconds: 15 * MINUTE },
  ],
  prelogin: (ip: string): Limit[] => [{ key: `prelogin:${hash(ip)}`, max: 120, seconds: 15 * MINUTE }],
  recover: (ip: string): Limit[] => [{ key: `recover:${hash(ip)}`, max: 20, seconds: 15 * MINUTE }],
  /** Each one makes the server open another website. */
  linkInfo: (userId: string): Limit[] => [{ key: `link:${hash(userId)}`, max: 60, seconds: 10 * MINUTE }],
  /** Changing the password or deleting the account: both ask for the current password. */
  confirm: (userId: string): Limit[] => [{ key: `confirm:${hash(userId)}`, max: 5, seconds: 15 * MINUTE }],
};

/** Counts one try and returns how many there were and when it starts over (one query). */
async function countTry({ key, seconds }: Limit) {
  // The first part removes other keys that ran out over a day ago, so the table stays small.
  const [row] = await prisma.$queryRaw<{ count: number; wait: number }[]>`
    with cleanup as (
      delete from rate_limit where "resetAt" < now() - interval '1 day' and key <> ${key}
    )
    insert into rate_limit as r (key, count, "resetAt")
    values (${key}, 1, now() + make_interval(secs => ${seconds}::int))
    on conflict (key) do update set
      count = case when r."resetAt" <= now() then 1 else r.count + 1 end,
      "resetAt" = case when r."resetAt" <= now() then excluded."resetAt" else r."resetAt" end
    returning count, ceil(extract(epoch from "resetAt" - now()))::int as wait`;
  return row;
}

export async function enforceLimits(list: Limit[]) {
  const results = await Promise.all(list.map(async (limit) => ({ limit, ...(await countTry(limit)) })));
  const waits = results.filter((result) => result.count > result.limit.max).map((result) => result.wait);
  if (waits.length === 0) return;
  const minutes = Math.max(1, Math.ceil(Math.max(...waits) / MINUTE));
  throw new PublicError(429, `Too many tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}, then try again.`);
}

/** Forgets the wrong tries after a right one. */
export const clearSignInTries = (email: string) =>
  prisma.rateLimit.deleteMany({ where: { key: { startsWith: signInKey(email) } } });
export const clearConfirmTries = (userId: string) =>
  prisma.rateLimit.deleteMany({ where: { key: { in: limits.confirm(userId).map((limit) => limit.key) } } });
