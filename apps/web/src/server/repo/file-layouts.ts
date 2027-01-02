import { type FormatId, isFileFormatId } from "@tessera/core/formats/types";
import { and, eq } from "drizzle-orm";
import { fileLayout } from "../db/schema";
import type { Db } from "../platform";
import type { Project } from "./projects";

export async function storedLayouts(
  db: Db,
  target: Project,
  format: FormatId,
): Promise<Map<string, string>> {
  if (!isFileFormatId(format)) return new Map();
  const rows = await db
    .select({ namespace: fileLayout.namespace, layout: fileLayout.layout })
    .from(fileLayout)
    .where(and(eq(fileLayout.projectId, target.id), eq(fileLayout.format, format)));
  return new Map(rows.map((row) => [row.namespace, row.layout]));
}
