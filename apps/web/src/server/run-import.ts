import type { ImportPreview, ImportResult } from "@tessera/core/api";
import type { RequestedImport } from "./import-input";
import type { Db } from "./platform";
import {
  applyEveryLanguage,
  applySourceImport,
  applyTranslationImport,
  previewEveryLanguage,
  previewSourceImport,
  previewTranslationImport,
} from "./repo/files";
import type { Project } from "./repo/projects";

export function previewImport(
  db: Db,
  target: Project,
  wanted: RequestedImport,
): Promise<ImportPreview> {
  switch (wanted.kind) {
    case "source":
      return previewSourceImport(db, target, wanted.file);
    case "translation":
      return previewTranslationImport(db, target, wanted.file, wanted);
    case "every-language":
      return previewEveryLanguage(db, target, wanted.file, wanted);
  }
}

export async function applyImport(
  db: Db,
  target: Project,
  wanted: RequestedImport,
  actorId: string | null,
  now: Date,
): Promise<ImportResult> {
  switch (wanted.kind) {
    case "source":
      return {
        kind: wanted.kind,
        ...(await applySourceImport(db, target, wanted.file, wanted, actorId, now)),
      };
    case "translation":
      return {
        kind: wanted.kind,
        ...(await applyTranslationImport(db, target, wanted.file, wanted, actorId, now)),
      };
    case "every-language":
      return {
        kind: wanted.kind,
        ...(await applyEveryLanguage(db, target, wanted.file, wanted, actorId, now)),
      };
  }
}
