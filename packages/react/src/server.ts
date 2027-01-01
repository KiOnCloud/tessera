import { rememberingGet, serverTexts } from "./server-texts.ts";

export type { Key, Namespace, ServerOptions, StringsOptions, TextOptions } from "./server-texts.ts";
export type { Files, Strings } from "./texts.ts";
export type { Components, RichValues, Translate, Values } from "./translate.ts";

export const { getStrings, getT } = serverTexts(rememberingGet());
