export type Context = {
  cwd: string;
  home: string;
  machine: string;
  input: AsyncIterable<string>;
  env: Record<string, string | undefined>;
  fetch: typeof fetch;
  sleep: (milliseconds: number) => Promise<void>;
  out: (line: string) => void;
  err: (line: string) => void;
};

export class Failure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Failure";
  }
}

export class UsageError extends Failure {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}
