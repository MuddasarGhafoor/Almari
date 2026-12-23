/** Something the person can understand and fix. The message is shown to them. */
export class PublicError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
