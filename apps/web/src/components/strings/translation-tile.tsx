import { findMarks, type PlaceholderSyntax } from "@tessera/core/qa/index";
import { tileStatus } from "@tessera/core/status";
import type { Tile } from "~/server/repo/strings";
import { tileLabel } from "./board-model";
import type { TileFill } from "./fill-model";
import { CheckIcon, PlusIcon, SparkIcon } from "./icons";
import { languageName } from "./language-name";
import { MarkedText } from "./marked-text";

type TranslationTileProps = {
  id: string;
  keyName: string;
  lang: string;
  tile: Tile | null;
  fill: TileFill | null;
  syntax: PlaceholderSyntax;
  selected: boolean;
  dimmed: boolean;
  onPick: () => void;
};

const NO_TERMS = [] as const;

export function TranslationTile(props: TranslationTileProps) {
  const { id, keyName, lang, tile, fill, syntax, selected, dimmed, onPick } = props;
  const status = tileStatus(tile);
  const drafting = fill?.state === "drafting";
  const failure = fill?.state === "failed" ? fill.reason : null;
  const label = drafting ? "Drafting…" : tileLabel(tile);
  const text = tile === null || status === "missing" ? null : tile.text;
  const said = failure ?? text;
  const name = `${keyName}, ${languageName(lang)}, ${label}${said === null ? "" : `: ${said}`}`;

  return (
    <button
      type="button"
      id={id}
      className="tile"
      data-status={status}
      data-selected={selected}
      data-dimmed={dimmed}
      data-fill={fill?.state}
      aria-busy={drafting}
      aria-label={name}
      aria-expanded={selected}
      onClick={onPick}
    >
      <span className="tile-label">
        <span>{label}</span>
        {status === "approved" ? <CheckIcon drawn /> : null}
        {status === "review" && tile?.origin === "ai" && !tile.stale ? <SparkIcon /> : null}
        {status === "missing" && !drafting ? <PlusIcon /> : null}
      </span>
      {drafting ? (
        <span className="tile-drafting">
          <span className="shimmer" />
          <span className="shimmer" />
        </span>
      ) : failure !== null ? (
        <span className="tile-failed">{failure}</span>
      ) : text === null ? (
        <span className="tile-empty">Add translation</span>
      ) : (
        <span className="tile-text" lang={lang}>
          <MarkedText text={text} marks={findMarks(text, NO_TERMS, syntax)} />
        </span>
      )}
    </button>
  );
}
