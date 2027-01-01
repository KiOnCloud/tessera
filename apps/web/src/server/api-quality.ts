import {
  type ApiFindingChange,
  type ApiFindingChanged,
  type ApiGlossary,
  type ApiTerm,
  type ApiTermRequest,
  GLOSSARY_TERM_LENGTH,
  GLOSSARY_TEXT_LENGTH,
} from "@tessera/core/api";
import { CHECK_IDS, GLOSSARY_KINDS } from "@tessera/core/qa/index";
import type { Doer } from "./api-keys";
import { allows, requireLanguage } from "./authz";
import { fields, flag, language, oneOf, optionalText, text, textByLanguage } from "./input";
import type { Db } from "./platform";
import { ignoreFinding, reportFindingAgain } from "./repo/checks";
import {
  createTerm,
  type GlossaryEntry,
  listGlossary,
  type TermInput,
  updateTerm,
} from "./repo/glossary";
import type { Project } from "./repo/projects";

type Given<Body> = Partial<Record<keyof Body, unknown>>;

const DETAIL_LENGTH = 400;

const asApi = ({ id, term, kind, caseSensitive, note, translations }: GlossaryEntry): ApiTerm => ({
  id,
  term,
  kind,
  caseSensitive,
  note,
  translations,
});

export function termOf(body: unknown): TermInput {
  const given: Given<ApiTermRequest> = fields(body);
  return {
    term: text(given.term, "field.term", GLOSSARY_TERM_LENGTH),
    kind: oneOf(given.kind, GLOSSARY_KINDS, "field.rule"),
    caseSensitive:
      given.caseSensitive === undefined ? false : flag(given.caseSensitive, "field.matchCase"),
    note: optionalText(given.note, "field.note", GLOSSARY_TEXT_LENGTH),
    translations: textByLanguage(
      given.translations ?? {},
      "field.translations",
      GLOSSARY_TEXT_LENGTH,
    ),
  };
}

export const readGlossary = async (db: Db, target: Project): Promise<ApiGlossary> => ({
  terms: (await listGlossary(db, target)).map(asApi),
});

export const addTerm = async (db: Db, target: Project, body: unknown): Promise<ApiTerm> =>
  asApi(await createTerm(db, target, termOf(body)));

export const replaceTerm = async (
  db: Db,
  target: Project,
  termId: string,
  body: unknown,
): Promise<ApiTerm> => asApi(await updateTerm(db, target, termId, termOf(body)));

export async function changeFinding(
  db: Db,
  target: Project,
  body: unknown,
  by: Doer,
): Promise<ApiFindingChanged> {
  const given: Given<ApiFindingChange> = fields(body);
  const at = {
    keyId: text(given.keyId, "field.key", 60),
    lang: language(given.lang, "field.language"),
    check: oneOf(given.check, CHECK_IDS, "field.check"),
    detail: text(given.detail, "field.finding", DETAIL_LENGTH),
  };
  const ignored = flag(given.ignored, "field.ignored");
  requireLanguage(by.access, at.lang);
  const mayIgnoreErrors = allows(by.access, "edit");
  if (ignored) await ignoreFinding(db, target, at, { ...by, mayIgnoreErrors });
  else await reportFindingAgain(db, target, at);
  return { ignored };
}
