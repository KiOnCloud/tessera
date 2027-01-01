import { LOSSES_HEADER } from "@tessera/core/api";
import { fileAdapterFor } from "@tessera/core/formats/file-adapters";
import type { FormatId } from "@tessera/core/formats/types";
import { strToU8, zipSync } from "fflate";
import type { ExportedFile } from "./repo/file-export";

const WORKBOOK = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const CONTENT_TYPES: Record<string, string> = {
  json: "application/json; charset=utf-8",
  arb: "application/json; charset=utf-8",
  xcstrings: "application/json; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  xlsx: WORKBOOK,
  xml: "application/xml; charset=utf-8",
  resx: "application/xml; charset=utf-8",
  xlf: "application/xml; charset=utf-8",
  xliff: "application/xml; charset=utf-8",
  stringsdict: "application/xml; charset=utf-8",
};

export const contentTypeOf = (format: FormatId) =>
  CONTENT_TYPES[fileAdapterFor(format).extension] ?? "text/plain; charset=utf-8";

const attachment = (name: string) => ({ "content-disposition": `attachment; filename="${name}"` });

type Downloaded = Pick<ExportedFile, "name" | "data"> & { losses?: ExportedFile["losses"] };

const lossesOf = (files: readonly Downloaded[]) => ({
  [LOSSES_HEADER]: String(files.reduce((total, file) => total + (file.losses?.length ?? 0), 0)),
});

const bodyOf = ({ data }: ExportedFile) =>
  typeof data === "string" ? data : new Blob([new Uint8Array(data)]);

export function tmxDownload(
  file: { name: string; text: string },
  headers: Record<string, string> = {},
): Response {
  return new Response(file.text, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      ...attachment(file.name),
      ...headers,
    },
  });
}

export function fileDownload(file: ExportedFile): Response {
  return new Response(bodyOf(file), {
    headers: {
      "content-type": contentTypeOf(file.format),
      ...attachment(file.name.split("/").at(-1) ?? file.name),
      ...lossesOf([file]),
    },
  });
}

export function zipDownload(files: readonly Downloaded[], name: string): Response {
  const archive = zipSync(
    Object.fromEntries(
      files.map(({ name: path, data }) => [path, typeof data === "string" ? strToU8(data) : data]),
    ),
  );
  return new Response(new Blob([archive]), {
    headers: { "content-type": "application/zip", ...attachment(name), ...lossesOf(files) },
  });
}
