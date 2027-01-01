import { InputError } from "./input";

export const readJson = (request: Request): Promise<unknown> =>
  request.json().catch(() => {
    throw new InputError("The request body must be JSON.");
  });
