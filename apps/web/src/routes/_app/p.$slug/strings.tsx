import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";
import { blockingErrors, syntaxForFormat } from "@tessera/core/qa/index";
import { approve, saveDraft, type TileStatus } from "@tessera/core/status";
import { useMemo, useRef, useState } from "react";
import {
  type TileChange,
  useAiStatus,
  useBoardRows,
  useCoverage,
  useDraftedTiles,
  useGlossaryTerms,
  useNamespaces,
  useProjectTags,
  useRefreshBoard,
  useRowOutsideList,
  useTileChange,
} from "~/components/strings/board-data";
import {
  type BoardView,
  boardCounts,
  boardQuery,
  defaultLanguages,
  fillOffer,
  fillSummary,
  matchesStatus,
  nextReviewTile,
  readBoardSearch,
  resolveView,
  rowWithTile,
  shouldVirtualize,
  type TileRef,
  tileElementId,
  tileOf,
  toggleLanguage,
  toSearch,
} from "~/components/strings/board-model";
import { BulkDialog } from "~/components/strings/bulk-dialog";
import {
  type BoardSelection,
  type BulkAction,
  describeOperation,
  NOTHING_SELECTED,
  skippedLines,
  toggleSelected,
} from "~/components/strings/bulk-model";
import { CoverageHeader } from "~/components/strings/coverage-header";
import { EditorPanel } from "~/components/strings/editor-panel";
import { CommentIcon, SparkIcon } from "~/components/strings/icons";
import { LanguageChips } from "~/components/strings/language-chips";
import { languageName } from "~/components/strings/language-name";
import { NewKeyDialog } from "~/components/strings/new-key-dialog";
import { SelectionBar } from "~/components/strings/selection-bar";
import { SourceEditor } from "~/components/strings/source-editor";
import { StatusFilter } from "~/components/strings/status-filter";
import { StringBoard } from "~/components/strings/string-board";
import { checksOf } from "~/components/strings/tile-checks";
import { type DoneOperation, UndoNote } from "~/components/strings/undo-note";
import { Button } from "~/components/ui/button";
import { RichText } from "~/components/ui/rich-text";
import { useAiFill } from "~/hooks/use-ai-fill";
import type { BulkRequest } from "~/hooks/use-bulk-action";
import { useDebouncedCallback } from "~/hooks/use-debounced-callback";
import { useFocusReturn } from "~/hooks/use-focus-return";
import { useShortcut } from "~/hooks/use-shortcut";
import { useText } from "~/hooks/use-text";
import { FILL_RUN_LIMIT } from "~/server/ai/usage";
import { allows, mayTranslate } from "~/server/authz";
import { getAiStatusFn } from "~/server/functions/ai";
import { getGlossaryFn } from "~/server/functions/glossary";
import { getCoverageFn, getProjectFn } from "~/server/functions/projects";
import { listNamespacesFn, listStringsFn, listTagsFn } from "~/server/functions/strings";
import type { StringRow, Tile } from "~/server/repo/strings";

const projectRoute = getRouteApi("/_app/p/$slug");
const appRoute = getRouteApi("/_app");
const SEARCH_DELAY_MS = 250;

export const Route = createFileRoute("/_app/p/$slug/strings")({
  validateSearch: readBoardSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ params, deps }) => {
    if (!import.meta.env.SSR) return null;
    const slug = params.slug;
    const { project, access } = await getProjectFn({ data: { slug } });
    const assigned = access.languages ?? [];
    const defaults = defaultLanguages(project.languages, assigned);
    const query = boardQuery(resolveView(deps, project.languages, defaults));
    const [rows, coverage, glossary, ai, tags, namespaces] = await Promise.all([
      listStringsFn({ data: { slug, ...query } }),
      getCoverageFn({ data: { slug } }),
      getGlossaryFn({ data: { slug } }),
      getAiStatusFn(),
      listTagsFn({ data: { slug } }),
      listNamespacesFn({ data: { slug } }),
    ]);
    const queryId = JSON.stringify(query);
    return { queryId, rows, coverage, terms: glossary.terms, ai, tags, namespaces };
  },
  component: StringsPage,
});

type OpenDialog =
  | { kind: "new-key" }
  | { kind: "source"; row: StringRow }
  | { kind: "bulk"; request: BulkRequest }
  | null;

const sameTile = (a: TileRef | null, b: TileRef | null) =>
  a?.keyId === b?.keyId && a?.lang === b?.lang;

function StringsPage() {
  const t = useText();
  const { project, access } = projectRoute.useLoaderData();
  const { app } = appRoute.useRouteContext();
  const canManage = allows(access, "edit");
  const seed = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const slug = project.slug;
  const assigned = access.languages ?? [];
  const defaults = defaultLanguages(project.languages, assigned);
  const view = resolveView(search, project.languages, defaults);
  const query = boardQuery(view);
  const queryId = JSON.stringify(query);
  const syntax = syntaxForFormat(project.fileFormat);
  const shownId = view.shown.join(",");
  const shown = useMemo(() => (shownId === "" ? [] : shownId.split(",")), [shownId]);
  const translatable = project.languages.filter((lang) => mayTranslate(access, lang));
  const reviewable = translatable.filter((lang) => mayTranslate(access, lang, "review"));

  const [notice, setNotice] = useState<string | null>(null);
  const [fillNotice, setFillNotice] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [opens, setOpens] = useState(0);
  const [lastOpened, setLastOpened] = useState(view.selected);
  if (view.selected !== null && !sameTile(view.selected, lastOpened)) {
    setLastOpened(view.selected);
  }
  const [picks, setPicks] = useState<{ queryId: string; selection: BoardSelection }>({
    queryId,
    selection: NOTHING_SELECTED,
  });
  const selection = picks.queryId === queryId ? picks.selection : NOTHING_SELECTED;
  const select = (next: BoardSelection) => setPicks({ queryId, selection: next });
  const [done, setDone] = useState<DoneOperation | null>(null);
  const [undone, setUndone] = useState<string | null>(null);
  const tagInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const board = useBoardRows(slug, query, seed?.queryId === queryId ? seed.rows : undefined);
  const coverage = useCoverage(slug, seed?.coverage).data ?? [];
  const terms = useGlossaryTerms(slug, seed?.terms).data ?? [];
  const ai = useAiStatus(seed?.ai).data;
  const tags = useProjectTags(slug, seed?.tags).data ?? [];
  const namespaces = (useNamespaces(slug, seed?.namespaces).data ?? []).map(
    ({ namespace }) => namespace,
  );
  const drafted = useDraftedTiles(slug);
  const refresh = useRefreshBoard(slug);
  const rows = useMemo(() => board.data?.pages.flatMap((page) => page.rows) ?? [], [board.data]);
  const at = view.selected ?? lastOpened;
  const listed = at === null ? undefined : rows.find((row) => row.id === at.keyId);
  const outside = useRowOutsideList(slug, at !== null && listed === undefined ? at.keyId : null);
  const editorRow = listed ?? outside.data ?? null;

  const forgetTyped = (at: TileRef) =>
    setTyped((current) => {
      const { [tileElementId(at)]: _replaced, ...others } = current;
      return others;
    });
  const aiFill = useAiFill(slug, {
    onDrafted: (job, tile) => {
      forgetTyped(job);
      drafted.show(job, job.previous, tile);
    },
    onStopped: (why, during) => (during === "tile" ? setNotice(why) : setFillNotice(why)),
    onSettled: drafted.settle,
  });

  const change = useTileChange(slug, {
    onSaved: (saved: TileChange) => {
      aiFill.forget(saved);
      setTyped((current) => {
        const { [tileElementId(saved)]: text, ...others } = current;
        return text === saved.text ? others : current;
      });
    },
    onRefused: (refused: TileChange, why) => {
      const name = rows.find((row) => row.id === refused.keyId)?.name ?? {
        key: "strings.thisTranslation" as const,
      };
      setNotice(t("strings.notSaved", { name, language: languageName(refused.lang), why }));
    },
  });

  const show = (next: BoardView, replace = false) =>
    navigate({ search: toSearch(next, defaults), replace, resetScroll: false });
  const close = () => show({ ...view, selected: null });
  const pick = (tile: TileRef) => {
    setOpens((count) => count + 1);
    setNotice(null);
    void navigate({
      search: ({ thread: _left, ...previous }) => ({
        ...previous,
        key: tile.keyId,
        lang: tile.lang,
      }),
      resetScroll: false,
    });
  };
  const applySearch = useDebouncedCallback((text: string) => {
    void navigate({
      search: (previous) => ({ ...previous, q: text.trim() === "" ? undefined : text.trim() }),
      replace: true,
      resetScroll: false,
    });
  }, SEARCH_DELAY_MS);
  const applyTags = useDebouncedCallback((text: string) => {
    void navigate({
      search: (previous) => ({ ...previous, tags: text.trim() === "" ? undefined : text.trim() }),
      replace: true,
      resetScroll: false,
    });
  }, SEARCH_DELAY_MS);
  const showAll = () => {
    applySearch.cancel();
    applyTags.cancel();
    if (tagInput.current !== null) tagInput.current.value = "";
    if (searchInput.current !== null) searchInput.current.value = "";
    void show({
      ...view,
      status: null,
      search: "",
      tags: "",
      namespace: null,
      openComments: false,
    });
  };

  useShortcut("Escape", () => void close(), view.selected !== null);
  useFocusReturn(view.selected === null ? null : tileElementId(view.selected));

  const submit = (text: string, approving: boolean) => {
    if (at === null || editorRow === null) return;
    const previous = tileOf(editorRow, at.lang);
    const result = approving
      ? approve(previous, {
          text,
          allowed: reviewable.includes(at.lang),
          blockingErrors: blockingErrors(
            checksOf(project, editorRow, { lang: at.lang, text }, terms),
          ),
        })
      : saveDraft(previous, text);
    if (!result.ok) {
      setNotice(result.reason);
      return;
    }
    if (result.cell === null || result.history.length === 0) return;
    const next: Tile = { ...result.cell, updatedBy: app.user.name };
    setNotice(null);
    change.mutate({ ...at, text, approve: approving, next, previous });
    if (!approving) return;
    const after = nextReviewTile(
      rows.map((row) => rowWithTile(row, at, next)),
      shown,
      translatable,
      at,
    );
    if (after !== null) pick(after);
  };

  const fillLanguages = shown.filter((lang) => translatable.includes(lang));
  const offer =
    ai?.available === true && fillLanguages.length > 0
      ? fillOffer(t, coverage, fillLanguages, ai, FILL_RUN_LIMIT)
      : null;
  const editorFill = at === null ? undefined : aiFill.marks[at.keyId]?.[at.lang];
  const maySelect = canManage || fillLanguages.length > 0;
  const toggle = (keyId: string) =>
    select(
      toggleSelected(
        selection,
        keyId,
        rows.map((row) => row.id),
      ),
    );
  const startBulk = (action: BulkAction) => {
    setDone(null);
    setUndone(null);
    setDialog({
      kind: "bulk",
      request: {
        operationId: crypto.randomUUID(),
        action,
        selection,
        filter: query,
        languages: fillLanguages,
      },
    });
  };
  const finishUndo = async (message: string) => {
    setDone(null);
    aiFill.forgetRun();
    setUndone(message);
    setTyped({});
    await refresh();
  };
  const counts = boardCounts(coverage, shown);
  const keys = coverage[0]?.total ?? rows.length;
  const visible = rows.filter((row) => matchesStatus(row, view.status, shown)).length;
  const filtered =
    view.status !== null ||
    view.search !== "" ||
    view.tags !== "" ||
    view.namespace !== null ||
    view.openComments;
  const hasNext =
    at !== null &&
    nextReviewTile(rows, shown, reviewable, at) !== null &&
    reviewable.includes(at.lang);

  if (project.languages.length === 0) {
    return (
      <section className="card">
        <h2>{t("nav.strings")}</h2>
        <p className="muted">
          <RichText
            id="strings.noLanguage"
            parts={{
              link: (text) => (
                <Link to="/p/$slug/settings" params={{ slug }}>
                  {text}
                </Link>
              ),
            }}
          />
        </p>
      </section>
    );
  }

  return (
    <>
      <CoverageHeader sourceLanguage={languageName(project.sourceLang)} counts={counts}>
        <LanguageChips
          languages={project.languages}
          shown={shown}
          coverage={coverage}
          onToggle={(lang) => void show(toggleLanguage(view, lang, project.languages))}
        />
      </CoverageHeader>

      <div className="strings-toolbar">
        <label className="visually-hidden" htmlFor="strings-search">
          {t("strings.search")}
        </label>
        <input
          id="strings-search"
          ref={searchInput}
          type="search"
          className="strings-search"
          placeholder={t("strings.search")}
          defaultValue={view.search}
          onChange={(event) => applySearch.call(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") applySearch.flush();
          }}
        />
        {namespaces.length > 1 || view.namespace !== null ? (
          <select
            className="strings-search strings-namespace"
            aria-label={t("strings.filterByNamespace")}
            value={view.namespace ?? ""}
            onChange={(event) =>
              void show({
                ...view,
                namespace: event.target.value === "" ? null : event.target.value,
              })
            }
          >
            <option value="">{t("strings.everyNamespace")}</option>
            {[
              ...new Set([...namespaces, ...(view.namespace === null ? [] : [view.namespace])]),
            ].map((namespace) => (
              <option key={namespace} value={namespace}>
                {namespace}
              </option>
            ))}
          </select>
        ) : null}
        {tags.length > 0 || view.tags !== "" ? (
          <>
            <label className="visually-hidden" htmlFor="strings-tags">
              {t("strings.filterByTag")}
            </label>
            <input
              id="strings-tags"
              ref={tagInput}
              type="search"
              className="strings-search strings-tags"
              placeholder={t("strings.tagsExample")}
              list="strings-known-tags"
              autoComplete="off"
              defaultValue={view.tags}
              onChange={(event) => applyTags.call(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") applyTags.flush();
              }}
            />
            <datalist id="strings-known-tags">
              {tags.map(({ tag }) => (
                <option key={tag} value={tag} />
              ))}
            </datalist>
          </>
        ) : null}
        <StatusFilter
          status={view.status}
          counts={counts}
          onPick={(status: TileStatus | null) => void show({ ...view, status })}
        />
        <Button
          className="comments-filter"
          aria-pressed={view.openComments}
          onClick={() => void show({ ...view, openComments: !view.openComments })}
        >
          <CommentIcon />
          {t("comments.filter")}
        </Button>
        <span className="strings-toolbar-space" />
        {aiFill.running ? (
          <>
            <span className="fill-progress" role="status">
              {aiFill.progress === null
                ? t("strings.findingMissing")
                : t("strings.draftingOf", {
                    at: Math.min(aiFill.progress.done + 1, aiFill.progress.total),
                    total: aiFill.progress.total,
                  })}
            </span>
            <Button onClick={aiFill.stop}>{t("strings.stop")}</Button>
          </>
        ) : offer !== null && (offer.count > 0 || offer.blocked !== null) ? (
          <Button
            className="fill-button"
            disabled={offer.blocked !== null}
            title={offer.blocked ?? undefined}
            onClick={() => {
              setFillNotice(null);
              aiFill.fill(fillLanguages);
            }}
          >
            <SparkIcon />
            {offer.blocked === null
              ? t("strings.draftMissing", { count: offer.count })
              : t("ai.draftWithAi")}
          </Button>
        ) : null}
        {canManage ? (
          <Button onClick={() => setDialog({ kind: "new-key" })}>{t("strings.newKey")}</Button>
        ) : null}
      </div>

      {offer?.blocked != null ? <p className="fill-note">{offer.blocked}</p> : null}
      {fillNotice !== null ? (
        <p className="form-error" role="alert">
          {fillNotice}
        </p>
      ) : null}
      {aiFill.summary !== null && !aiFill.running && fillNotice === null ? (
        aiFill.summary.saved > 0 ? (
          <UndoNote
            slug={slug}
            done={{
              id: aiFill.summary.operationId,
              message: fillSummary(t, aiFill.summary),
              details: [],
            }}
            onUndone={finishUndo}
            onDismiss={aiFill.forgetRun}
          />
        ) : (
          <p className="fill-note" role="status">
            {fillSummary(t, aiFill.summary)}
          </p>
        )
      ) : null}
      {done === null ? null : (
        <UndoNote slug={slug} done={done} onUndone={finishUndo} onDismiss={() => setDone(null)} />
      )}
      {undone === null ? null : (
        <p className="fill-note" role="status">
          {undone}
        </p>
      )}
      <SelectionBar
        selection={selection}
        mayTranslate={fillLanguages.length > 0}
        mayReview={allows(access, "review")}
        canManage={canManage}
        onSelectAll={() => select({ kind: "all" })}
        onClear={() => select(NOTHING_SELECTED)}
        onPick={startBulk}
      />

      <div className="strings-layout">
        <div className="strings-main">
          {board.isError ? (
            <p className="form-error" role="alert">
              {board.error.message}
            </p>
          ) : null}
          {board.isPending ? (
            <div className="board-loading" aria-busy="true">
              <span className="visually-hidden">{t("strings.loading")}</span>
              <span className="shimmer" />
              <span className="shimmer" />
              <span className="shimmer" />
            </div>
          ) : (
            <StringBoard
              rows={rows}
              languages={project.languages}
              shown={shown}
              status={view.status}
              selected={view.selected}
              terms={terms}
              syntax={syntax}
              fills={aiFill.marks}
              picks={selection}
              onToggle={maySelect ? toggle : null}
              virtual={shouldVirtualize(keys, project.languages.length)}
              pages={board.data?.pages.length ?? 0}
              hasMore={board.hasNextPage}
              loadingMore={board.isFetchingNextPage}
              onMore={() => {
                if (!board.isFetchingNextPage) void board.fetchNextPage();
              }}
              onPick={pick}
            />
          )}
          {!board.isPending && visible === 0 && !board.hasNextPage ? (
            <div className="board-empty">
              {filtered ? (
                <>
                  <p className="board-empty-title">{t("strings.nothingLeft")}</p>
                  <p className="muted">{t("strings.noMatch")}</p>
                  <Button onClick={showAll}>{t("strings.showAll")}</Button>
                </>
              ) : (
                <>
                  <p className="board-empty-title">{t("strings.noKeys")}</p>
                  <p className="muted">
                    {canManage ? t("strings.emptyMayAdd") : t("strings.emptyMayNotAdd")}
                  </p>
                </>
              )}
            </div>
          ) : null}
        </div>

        <EditorPanel
          open={view.selected !== null && editorRow !== null}
          focusKey={opens}
          project={project}
          at={at}
          row={editorRow}
          terms={terms}
          mayTranslate={at !== null && translatable.includes(at.lang)}
          mayReview={at !== null && reviewable.includes(at.lang)}
          access={access}
          linkedThread={search.thread ?? null}
          hasNext={hasNext}
          notice={notice}
          typed={at === null ? null : (typed[tileElementId(at)] ?? null)}
          ai={
            ai?.available === true
              ? {
                  drafting: editorFill?.state === "drafting",
                  blocked: ai.limitReached
                    ? t("ai.limitReached")
                    : aiFill.running
                      ? t("ai.waitForFill")
                      : null,
                  failure: editorFill?.state === "failed" ? editorFill.reason : null,
                }
              : null
          }
          onDraft={() => {
            if (at === null || editorRow === null) return;
            setNotice(null);
            aiFill.draftTile({ ...at, previous: tileOf(editorRow, at.lang) });
          }}
          onType={(text) => {
            if (at !== null) setTyped((current) => ({ ...current, [tileElementId(at)]: text }));
          }}
          onClose={() => void close()}
          onSave={(text) => submit(text, false)}
          onApprove={(text) => submit(text, true)}
          onEditSource={() => {
            if (editorRow !== null) setDialog({ kind: "source", row: editorRow });
          }}
        />
      </div>

      {dialog?.kind === "new-key" ? (
        <NewKeyDialog
          slug={slug}
          namespaces={namespaces}
          namespace={view.namespace}
          onClose={() => setDialog(null)}
          onCreated={refresh}
        />
      ) : null}
      {dialog?.kind === "source" ? (
        <SourceEditor
          slug={slug}
          row={dialog.row}
          onClose={() => setDialog(null)}
          onChanged={refresh}
          onDeleted={() => void close()}
        />
      ) : null}
      {dialog?.kind === "bulk" ? (
        <BulkDialog
          slug={slug}
          request={dialog.request}
          knownTags={tags.map(({ tag }) => tag)}
          knownNamespaces={namespaces}
          onClose={() => setDialog(null)}
          onFinished={(outcome) => {
            const { operationId, action } = dialog.request;
            setDialog(null);
            select(NOTHING_SELECTED);
            setTyped({});
            setDone({
              id: operationId,
              message: describeOperation(t, action, outcome.changed),
              details: [
                ...skippedLines(t, outcome.skipped),
                ...(outcome.stopped === null
                  ? []
                  : [t("strings.stoppedEarly", { reason: outcome.stopped })]),
              ],
            });
            void refresh();
          }}
        />
      ) : null}
    </>
  );
}
