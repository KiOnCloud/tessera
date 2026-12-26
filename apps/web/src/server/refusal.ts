export class Refusal extends Error {
  readonly status: 400 | 403 | 404 | 409 | 422;

  constructor(status: 400 | 403 | 404 | 409 | 422, message: string) {
    super(message);
    this.name = "Refusal";
    this.status = status;
  }
}
