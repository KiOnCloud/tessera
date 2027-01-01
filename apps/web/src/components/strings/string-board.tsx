import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { findMarks, type GlossaryTerm, type PlaceholderSyntax } from "@tessera/core/qa/index";
import { type TileStatus, tileStatus } from "@tessera/core/status";
import { type CSSProperties, memo, useRef } from "react";
import { useText } from "~/hooks/use-text";
import { useWhenVisible } from "~/hooks/use-when-visible";
import type { StringRow } from "~/server/repo/strings";
import { languageTone, matchesStatus, type TileRef, tileElementId, tileOf } from "./board-model";
import { type BoardSelection, isSelected } from "./bulk-model";
import type { FillMarks } from "./fill-model";
import { languageName } from "./language-name";
import { SourceCard } from "./source-card";
import { TranslationTile } from "./translation-tile";

type RowsProps = {
  rows: readonly StringRow[];
  languages: readonly string[];
  shown: readonly string[];
  status: TileStatus | null;
  selected: TileRef | null;
  terms: readonly GlossaryTerm[];
  syntax: PlaceholderSyntax;
  fills: FillMarks;
  picks: BoardSelection;
  onToggle: ((keyId: string) => void) | null;
  onPick: (at: TileRef) => void;
};

type StringBoardProps = RowsProps & {
  virtual: boolean;
  pages: number;
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
};

type BoardRowProps = Omit<RowsProps, "rows" | "selected" | "fills" | "picks"> & {
  row: StringRow;
  fills: FillMarks[string] | undefined;
  selectedLang: string | null;
  picked: boolean;
};

const STAGGERED_ROWS = 8;
const ESTIMATED_ROW_HEIGHT = 132;
const SERVER_VIEWPORT = { width: 1280, height: 900 };

const BoardRow = memo(function BoardRow(props: BoardRowProps) {
  const { row, languages, shown, status, selectedLang, terms, syntax, fills, onPick } = props;
  const marks = findMarks(row.sourceText, terms, syntax);
  return (
    <div className="board-row-inner">
      <SourceCard row={row} marks={marks} picked={props.picked} onToggle={props.onToggle} />
      {languages.map((lang) => {
        const tile = tileOf(row, lang);
        const at = { keyId: row.id, lang };
        return (
          <div
            key={lang}
            className="board-cell"
            data-shown={shown.includes(lang)}
            data-edge={shown.at(-1) === lang}
            data-tone={languageTone(languages, lang)}
          >
            <TranslationTile
              id={tileElementId(at)}
              keyName={row.name}
              lang={lang}
              tile={tile}
              fill={fills?.[lang] ?? null}
              syntax={syntax}
              openThreads={row.openThreads[lang] ?? 0}
              selected={selectedLang === lang}
              dimmed={status !== null && tileStatus(tile) !== status}
              onPick={() => onPick(at)}
            />
          </div>
        );
      })}
    </div>
  );
});

const selectedLangOf = (selected: TileRef | null, row: StringRow) =>
  selected !== null && selected.keyId === row.id ? selected.lang : null;

function FlowRows({ rows, selected, fills, picks, ...shared }: RowsProps) {
  return rows.map((row, index) => (
    <div
      key={row.id}
      className="board-row"
      data-hidden={!matchesStatus(row, shared.status, shared.shown)}
      style={{ "--row": Math.min(index, STAGGERED_ROWS) } as CSSProperties}
    >
      <div className="board-row-clip">
        <BoardRow
          row={row}
          selectedLang={selectedLangOf(selected, row)}
          fills={fills[row.id]}
          picked={isSelected(picks, row.id)}
          {...shared}
        />
      </div>
    </div>
  ));
}

function VirtualRows({ rows, selected, fills, picks, ...shared }: RowsProps) {
  const list = useRef<HTMLDivElement>(null);
  const visible = rows.filter((row) => matchesStatus(row, shared.status, shared.shown));
  const virtualizer = useWindowVirtualizer({
    count: visible.length,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    overscan: 6,
    scrollMargin: list.current?.offsetTop ?? 0,
    initialRect: SERVER_VIEWPORT,
    getItemKey: (index) => visible[index]?.id ?? index,
  });
  const margin = virtualizer.options.scrollMargin;

  return (
    <div ref={list} className="board-virtual" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((item) => {
        const row = visible[item.index];
        if (row === undefined) return null;
        return (
          <div
            key={item.key}
            ref={virtualizer.measureElement}
            data-index={item.index}
            className="board-row-virtual"
            style={{ transform: `translateY(${item.start - margin}px)` }}
          >
            <BoardRow
              row={row}
              selectedLang={selectedLangOf(selected, row)}
              fills={fills[row.id]}
              picked={isSelected(picks, row.id)}
              {...shared}
            />
          </div>
        );
      })}
    </div>
  );
}

export function StringBoard(props: StringBoardProps) {
  const t = useText();
  const { virtual, pages, hasMore, loadingMore, onMore, ...rows } = props;
  const sentinel = useWhenVisible(onMore);
  const style = { "--shown": rows.shown.length } as CSSProperties;

  return (
    <div className="board-scroll">
      <div className="board" style={style}>
        <div className="board-head" aria-hidden="true">
          <span className="board-head-source">{t("strings.source")}</span>
          {rows.languages.map((lang) => (
            <span key={lang} className="board-head-cell" data-shown={rows.shown.includes(lang)}>
              <span lang={lang}>{languageName(lang)}</span>
            </span>
          ))}
        </div>
        {virtual ? <VirtualRows {...rows} /> : <FlowRows {...rows} />}
        {hasMore ? (
          <p key={pages} ref={sentinel} className="board-more" aria-live="polite">
            {loadingMore ? t("strings.loadingMore") : ""}
          </p>
        ) : null}
      </div>
    </div>
  );
}
