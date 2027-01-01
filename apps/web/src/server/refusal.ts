export type RefusalStatus = 400 | 403 | 404 | 409 | 410 | 422 | 429 | 503;

export class Refusal extends Error {
  readonly status: RefusalStatus;

  constructor(status: RefusalStatus, message: string) {
    super(message);
    this.name = "Refusal";
    this.status = status;
  }
}
