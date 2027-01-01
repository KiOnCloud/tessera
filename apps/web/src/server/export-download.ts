import { strToU8, zipSync } from "fflate";
import type { ExportedFile } from "./repo/files";

const attachment = (name: string) => ({ "content-disposition": `attachment; filename="${name}"` });

export function tmxDownload(file: ExportedFile, headers: Record<string, string> = {}): Response {
  return new Response(file.text, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      ...attachment(file.name),
      ...headers,
    },
  });
}

export function fileDownload(file: ExportedFile): Response {
  return new Response(file.text, {
    headers: { "content-type": "application/json; charset=utf-8", ...attachment(file.name) },
  });
}

export function zipDownload(files: readonly ExportedFile[], name: string): Response {
  const archive = zipSync(Object.fromEntries(files.map((file) => [file.name, strToU8(file.text)])));
  return new Response(new Blob([archive]), {
    headers: { "content-type": "application/zip", ...attachment(name) },
  });
}
