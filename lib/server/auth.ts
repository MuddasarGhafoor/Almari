import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { headers } from "next/headers";
import { PublicError } from "@/lib/server/errors";
import { prisma } from "@/lib/server/prisma";

const DAY = 24 * 60 * 60;

/**
 * Better Auth looks after sessions, cookies and password hashes. Its own web addresses
 * (/api/auth/...) are not switched on: everything goes through app/api/[action]/route.ts.
 * Its "password" is the sign-in key made in the browser, never the real password.
 */
export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: { enabled: true, disableSignUp: true },
  // A device stays signed in for 60 days after it was last used.
  session: { expiresIn: 60 * DAY, updateAge: DAY },
  // nextCookies lets our routes set the session cookie. Must be the last plugin.
  plugins: [nextCookies()],
});

export async function requireSession() {
  const current = await auth.api.getSession({ headers: await headers() });
  if (!current) throw new PublicError(401, "Sign in again to continue.");
  return current;
}
