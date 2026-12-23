import type { Action, Replies, RequestOf } from "./protocol";

/** The server refused. `message` is written for the person using the app. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export class OfflineError extends Error {
  constructor() {
    super("No connection. Check your internet and try again.");
  }
}

export async function call<A extends Action>(action: A, body: RequestOf<A>): Promise<Replies[A]> {
  let response: Response;
  try {
    response = await fetch(`/api/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new OfflineError();
  }
  const reply = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, reply?.error ?? "Something went wrong. Try again.");
  return reply.data;
}
