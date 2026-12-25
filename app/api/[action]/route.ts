import { z } from "zod";
import * as account from "@/lib/server/account";
import { PublicError } from "@/lib/server/errors";
import { linkInfo } from "@/lib/server/link-info";
import * as pin from "@/lib/server/pin";
import { sync } from "@/lib/server/sync";
import { requests, type Action, type Replies, type RequestOf } from "@/lib/vault/protocol";

const actions: { [A in Action]: (body: RequestOf<A>) => Promise<Replies[A]> } = {
  "send-code": account.sendCode,
  "sign-up": account.signUp,
  prelogin: account.prelogin,
  "sign-in": account.signIn,
  "sign-out": account.signOut,
  "recover-start": account.recoverStart,
  "recover-finish": account.recoverFinish,
  "change-password": account.changePassword,
  "delete-account": account.deleteAccount,
  "add-private": account.addPrivate,
  account: pin.account,
  "set-pin": pin.setPin,
  "check-pin": pin.checkPin,
  "link-info": linkInfo,
  sync,
};

const answer = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Every request of the app: POST /api/<action> with JSON. */
export async function POST(request: Request, { params }: RouteContext<"/api/[action]">) {
  const { action } = await params;
  if (!Object.hasOwn(actions, action)) return answer({ error: "Not found." }, 404);
  if (!isOurs(request)) return answer({ error: "Not allowed." }, 403);

  try {
    const body = await request.json().catch(() => {
      throw new PublicError(400, "The request couldn't be read.");
    });
    const run = actions[action as Action] as (body: unknown) => Promise<unknown>;
    return answer({ data: await run(requests[action as Action].parse(body)) });
  } catch (error) {
    if (error instanceof PublicError) return answer({ error: error.message }, error.status);
    if (error instanceof z.ZodError) return answer({ error: error.issues[0].message }, 400);
    // Never log the request: it can hold keys.
    console.error(`[api] ${action} failed.`, error);
    return answer({ error: "Something went wrong. Try again." }, 500);
  }
}

/** Other websites can't make a visitor's browser send these (they can't send JSON to us either). */
function isOurs(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  return (
    request.headers.get("content-type")?.startsWith("application/json") === true &&
    origin !== null &&
    URL.canParse(origin) &&
    new URL(origin).host === host
  );
}
