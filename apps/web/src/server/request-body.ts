import { untranslated } from "~/i18n/text";
import { InputError } from "./input";

export const readJson = (request: Request): Promise<unknown> =>
  request.json().catch(() => {
    throw new InputError(untranslated("The request body must be JSON."));
  });
