import { getThroughNext, serverTexts } from "./server-texts.ts";

export const { getStrings, getT } = serverTexts(getThroughNext());
