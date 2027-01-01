import type { TileStatus } from "@tessera/core/status";
import { isEmptyPattern, type TagFilter, type TagPatterns } from "@tessera/core/tags";
import {
  and,
  type Column,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { keyTag, stringKey, translation } from "../db/schema";
import { hasOpenThread } from "./open-threads";
import type { Project } from "./projects";

export type Cursor = { name: string; id: string };

export type StringFilter = {
  status?: TileStatus;
  languages?: readonly string[];
  search?: string;
  tags?: TagFilter | null;
  namespace?: string;
  comments?: "open";
};

export const inJson = (column: Column, values: readonly string[]): SQL =>
  sql`${column} in (select value from json_each(${JSON.stringify(values)}))`;

const contains = (column: Column, search: string) =>
  sql`instr(lower(${column}), lower(${search})) > 0`;

function statusCondition(status: TileStatus, languages: readonly string[]): SQL {
  const inLanguages = and(
    eq(translation.keyId, stringKey.id),
    inArray(translation.lang, [...languages]),
  );
  if (status === "missing") {
    return sql`(select count(*) from ${translation} where ${inLanguages}) < ${languages.length}`;
  }
  return exists(
    sql`(select 1 from ${translation} where ${inLanguages} and ${translation.status} = ${status})`,
  );
}

const tagIs = ({ names, starts }: TagPatterns): SQL =>
  sql`(lower(${keyTag.tag}) in (select lower(value) from json_each(${JSON.stringify(names)}))
    or exists (select 1 from json_each(${JSON.stringify(starts)}) beginning
      where substr(lower(${keyTag.tag}), 1, length(beginning.value)) = lower(beginning.value)))`;

const hasTag = (patterns: TagPatterns): SQL =>
  exists(
    sql`(select 1 from ${keyTag} where ${keyTag.keyId} = ${stringKey.id} and ${tagIs(patterns)})`,
  );

export function tagConditions({ any, none }: TagFilter): SQL[] {
  return [
    ...(isEmptyPattern(any) ? [] : [hasTag(any)]),
    ...(isEmptyPattern(none) ? [] : [not(hasTag(none))]),
  ];
}

export function afterCursor(cursor: Cursor): SQL | undefined {
  return or(
    gt(stringKey.name, cursor.name),
    and(eq(stringKey.name, cursor.name), gt(stringKey.id, cursor.id)),
  );
}

export function matchingKeys(
  target: Project,
  filter: StringFilter & { languages: readonly string[] },
): (SQL | undefined)[] {
  const { languages, status } = filter;
  const search = filter.search?.trim() ?? "";
  const inTranslations =
    languages.length === 0
      ? undefined
      : exists(
          sql`(select 1 from ${translation} where ${eq(translation.keyId, stringKey.id)} and ${inArray(translation.lang, [...languages])} and ${contains(translation.text, search)})`,
        );
  return [
    eq(stringKey.projectId, target.id),
    isNull(stringKey.deletedAt),
    filter.namespace === undefined ? undefined : eq(stringKey.namespace, filter.namespace),
    search === ""
      ? undefined
      : or(
          contains(stringKey.name, search),
          contains(stringKey.sourceText, search),
          inTranslations,
        ),
    status === undefined ? undefined : statusCondition(status, languages),
    filter.comments === undefined ? undefined : hasOpenThread(languages),
    ...(filter.tags ? tagConditions(filter.tags) : []),
  ];
}
