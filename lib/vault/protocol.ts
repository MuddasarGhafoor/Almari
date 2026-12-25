import { z } from "zod";

/** What the browser and the server send each other. Used by both, so they always agree. */

const base64url = z.string().regex(/^[A-Za-z0-9_-]+$/);
/** 32 bytes made from the password or recovery key. The secret itself is never sent. */
const key = base64url.length(43);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Check the email address."));

/** The longest locked note: about 200,000 letters. */
export const MAX_SEALED = 400_000;
/** One request may not get too big for the server. */
export const MAX_PUSH_COUNT = 200;
export const MAX_PUSH_BYTES = 1_500_000;
/** Space for one account: about 20,000 normal notes. */
export const MAX_VAULT_BYTES = 20_000_000;

const sealed = z.string().regex(/^v1\.[A-Za-z0-9_-]+$/);
/** p1 = from the private notes */
const sealedRecord = z.string().regex(/^[vp]1\.[A-Za-z0-9_-]+$/);
const lock = z.object({
  version: z.literal(1),
  kdf: z.object({ memory: z.int(), iterations: z.int(), parallelism: z.int() }),
  salt: base64url.max(64),
  byPassword: sealed.max(200),
  byRecovery: sealed.max(200),
  private: z.object({ byPassword: sealed.max(200), byRecovery: sealed.max(200) }).optional(),
});
const pin = z.object({ id: z.uuid(), sealed: sealed.max(600) });

export const requests = {
  "send-code": z.object({ email }),
  "sign-up": z.object({ email, code: z.string().regex(/^\d{6}$/, "The code has 6 digits."), authKey: key, recoveryProof: key, lock }),
  prelogin: z.object({ email }),
  "sign-in": z.object({ email, authKey: key }),
  "sign-out": z.object({}),
  "recover-start": z.object({ email, recoveryProof: key }),
  "recover-finish": z.object({ email, recoveryProof: key, authKey: key, lock }),
  "change-password": z.object({ authKey: key, newAuthKey: key, lock }),
  "delete-account": z.object({ authKey: key }),
  /** For accounts from before private notes: the private key and a new recovery key. */
  "add-private": z.object({ authKey: key, recoveryProof: key, lock: lock.required({ private: true }) }),
  account: z.object({}),
  "set-pin": pin.extend({ proof: key, secret: key }),
  "check-pin": z.object({ id: z.uuid(), proof: key }),
  /** The only request with something readable from a note in it: a link, sent when someone asks for its title. */
  "link-info": z.object({ url: z.url({ protocol: /^https?$/ }).max(4000) }),
  sync: z.object({
    since: z.int().min(0),
    changes: z
      .array(z.object({ id: z.uuid(), sealed: sealedRecord.max(MAX_SEALED).nullable(), base: z.int().min(0) }))
      .max(MAX_PUSH_COUNT)
      .refine((changes) => new Set(changes.map((change) => change.id)).size === changes.length),
  }),
};

export type Action = keyof typeof requests;
export type RequestOf<A extends Action> = z.infer<(typeof requests)[A]>;
export type Lock = z.infer<typeof lock>;

type Pin = z.infer<typeof pin>;

export type SignedIn = { userId: string; email: string; lock: Lock; pin: Pin | null };
export type SyncReply = {
  /** Changes that were saved, with their new revision. The others were made to an older version. */
  accepted: { id: string; revision: number }[];
  /** What changed since `since`, oldest first */
  records: { id: string; sealed: string | null; revision: number }[];
  /** Send this as `since` next time */
  cursor: number;
  /** There is more to fetch */
  more: boolean;
};

export type Replies = {
  "send-code": null;
  "sign-up": SignedIn;
  prelogin: { salt: string; kdf: Lock["kdf"] };
  "sign-in": SignedIn;
  "sign-out": null;
  "recover-start": { lock: Lock };
  "recover-finish": SignedIn;
  "change-password": null;
  "delete-account": null;
  "add-private": null;
  account: { lock: Lock; pin: Pin | null };
  "set-pin": null;
  /**
   * Wrong PIN: `secret` is null. `pin` is the one there is now: another id = it was changed on
   * another device, null = no tries left or no PIN, so the password is needed.
   */
  "check-pin": { secret: string | null; triesLeft: number; pin: Pin | null };
  "link-info": { title: string };
  sync: SyncReply;
};
