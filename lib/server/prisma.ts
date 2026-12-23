import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/lib/generated/prisma/client";
import { supabaseCa } from "@/lib/server/supabase-ca";

const url = process.env.DATABASE_URL;

/** Supabase connections are always encrypted, and only to a server with Supabase's certificate. */
function connection() {
  if (!url) return {};
  const address = new URL(url);
  if (!/\.supabase\.(com|co)$/.test(address.hostname)) return { connectionString: url };
  // An sslmode in the address would replace the stricter `ssl` setting below.
  address.searchParams.delete("sslmode");
  return { connectionString: address.href, ssl: { ca: supabaseCa, rejectUnauthorized: true } };
}

function connect() {
  return new PrismaClient({
    // Opening a connection takes several round trips, so idle ones are kept for a while.
    adapter: new PrismaPg({ ...connection(), idleTimeoutMillis: 5 * 60 * 1000, keepAlive: true, max: 10 }),
  });
}

// In development, reuse one client so hot reloads don't open new connections. A new one is made
// after `prisma generate` (another PrismaClient class) or when DATABASE_URL changes.
const store = globalThis as unknown as {
  prismaCache?: { client: PrismaClient; type: typeof PrismaClient; url?: string };
};
const cached = store.prismaCache;

export const prisma = cached?.type === PrismaClient && cached.url === url ? cached.client : connect();

if (process.env.NODE_ENV !== "production") {
  if (cached && cached.client !== prisma) void cached.client.$disconnect().catch(() => {});
  store.prismaCache = { client: prisma, type: PrismaClient, url };
}
