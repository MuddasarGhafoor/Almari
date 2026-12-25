import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import { requireSession } from "@/lib/server/auth";
import { PublicError } from "@/lib/server/errors";
import { prisma } from "@/lib/server/prisma";
import { MAX_VAULT_BYTES, type RequestOf, type SyncReply } from "@/lib/vault/protocol";

const MAX_RECORDS = 30_000;
/** One answer may not get too big for the server to send. */
const PAGE_BYTES = 3_000_000;
const PAGE_RECORDS = 1000;

/**
 * Saves changes and returns what other devices changed since the last time, in one request.
 *
 * Every saved change gets the vault's next revision number. A change says which revision it was
 * made to (`base`); if the server has another one by now, it is refused and the browser first
 * combines the two versions.
 */
export async function sync({ since, changes }: RequestOf<"sync">): Promise<SyncReply> {
  const { user } = await requireSession();
  if (changes.length === 0) return { accepted: [], ...(await changedSince(prisma, user.id, since)) };

  return prisma.$transaction(
    async (tx) => {
      // Devices of the same person wait for each other here, so revisions never overlap.
      const [vault] = await tx.$queryRaw<{ revision: number; bytes: number }[]>`
        select revision, bytes from vault where "userId" = ${user.id} for update`;
      if (!vault) throw new PublicError(404, "This account has no notes storage.");

      const existing = new Map(
        (
          await tx.record.findMany({
            where: { userId: user.id, id: { in: changes.map((change) => change.id) } },
            select: { id: true, revision: true, size: true },
          })
        ).map((record) => [record.id, record]),
      );
      const saved = changes.filter((change) => {
        const current = existing.get(change.id);
        // Size 0 = deleted. Devices forget what they deleted, so undoing that comes without its revision.
        // Nothing can get lost: there is no other version to combine it with.
        return !current || current.size === 0 || current.revision === change.base;
      });

      const rows = saved.map((change, index) => ({
        id: change.id,
        sealed: change.sealed,
        size: change.sealed?.length ?? 0,
        revision: vault.revision + index + 1,
      }));
      const growth = rows.reduce((sum, row) => sum + row.size - (existing.get(row.id)?.size ?? 0), 0);
      // Deleting must always work, also when it's full.
      if (growth > 0 && vault.bytes + growth > MAX_VAULT_BYTES) throw full();
      const added = rows.filter((row) => !existing.has(row.id)).length;
      if (added > 0 && (await tx.record.count({ where: { userId: user.id } })) + added > MAX_RECORDS) throw full();

      if (rows.length > 0) {
        await tx.$executeRaw`
          insert into record ("userId", id, sealed, size, revision)
          select ${user.id}, * from unnest(
            ${rows.map((row) => row.id)}::text[],
            ${rows.map((row) => row.sealed)}::text[],
            ${rows.map((row) => row.size)}::int[],
            ${rows.map((row) => row.revision)}::int[]
          )
          on conflict ("userId", id) do update
          set sealed = excluded.sealed, size = excluded.size, revision = excluded.revision`;
        await tx.vault.update({
          where: { userId: user.id },
          data: { revision: vault.revision + rows.length, bytes: vault.bytes + growth },
        });
      }

      const accepted = rows.map(({ id, revision }) => ({ id, revision }));
      const reply = await changedSince(tx, user.id, since);
      const own = new Set(accepted.map((record) => record.id));
      return { accepted, ...reply, records: reply.records.filter((record) => !own.has(record.id)) };
    },
    { timeout: 15_000 },
  );
}

const full = () => new PublicError(413, "Your storage is full. Delete some notes for good to make space.");

/** One query, so the records and the revision always belong to the same moment. */
async function changedSince(db: Prisma.TransactionClient, userId: string, since: number) {
  const rows = await db.$queryRaw<{ latest: number; id: string | null; sealed: string | null; revision: number }[]>`
    select v.revision as latest, r.id, r.sealed, r.revision
    from vault v
    left join (
      select id, sealed, revision,
        sum(size) over (order by revision) - size as before,
        row_number() over (order by revision) as place
      from record
      -- A higher number than ours means the database was put back to an earlier day: send everything.
      where "userId" = ${userId}
        and revision > (select case when ${since}::int > revision then 0 else ${since}::int end from vault where "userId" = ${userId})
    ) r on r.before < ${PAGE_BYTES}::int and r.place <= ${PAGE_RECORDS}::int
    where v."userId" = ${userId}
    order by r.revision`;
  if (rows.length === 0) throw new PublicError(404, "This account has no notes storage.");

  const { latest } = rows[0];
  const records = rows.flatMap(({ id, sealed, revision }) => (id ? [{ id, sealed, revision }] : []));
  const cursor = records.at(-1)?.revision ?? latest;
  return { records, cursor, more: cursor < latest };
}
