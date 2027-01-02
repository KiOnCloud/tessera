import {
  type InfiniteData,
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { GlossaryTerm } from "@tessera/core/qa/index";
import { tileStatus } from "@tessera/core/status";
import { useText } from "~/hooks/use-text";
import type { AiStatus } from "~/server/ai/usage";
import { getAiStatusFn } from "~/server/functions/ai";
import { getGlossaryFn } from "~/server/functions/glossary";
import { suggestFn } from "~/server/functions/memory";
import { getCoverageFn } from "~/server/functions/projects";
import { listScreenshotsFn } from "~/server/functions/screenshots";
import {
  approveTranslationFn,
  getHistoryFn,
  getStringFn,
  listNamespacesFn,
  listStringsFn,
  listTagsFn,
  saveTranslationFn,
} from "~/server/functions/strings";
import type { NamespaceCount } from "~/server/repo/namespaces";
import type { Coverage, Cursor, StringRow, StringsPage, Tile } from "~/server/repo/strings";
import type { TagCount } from "~/server/repo/tags";
import {
  type BoardQuery,
  coverageWithMove,
  pagesWithTile,
  rowWithTile,
  type TileRef,
} from "./board-model";

type RowsData = InfiniteData<StringsPage, Cursor | null>;

export type TileChange = TileRef & {
  text: string;
  approve: boolean;
  next: Tile;
  previous: Tile | null;
};

const ROWS = "rows";

const refetchUnlessSeeded = (seed: unknown) => (seed === undefined ? "always" : false);

export const boardKeys = {
  all: (slug: string) => ["strings", slug] as const,
  everyRows: (slug: string) => ["strings", slug, ROWS] as const,
  rows: (slug: string, query: BoardQuery) => ["strings", slug, ROWS, query] as const,
  row: (slug: string, keyId: string) => ["strings", slug, "row", keyId] as const,
  namespaces: (slug: string) => ["strings", slug, "namespaces"] as const,
  tags: (slug: string) => ["strings", slug, "tags"] as const,
  coverage: (slug: string) => ["strings", slug, "coverage"] as const,
  history: (slug: string, at: TileRef) => ["strings", slug, "history", at.keyId, at.lang] as const,
  screenshots: (slug: string, keyId: string) => ["strings", slug, "screenshots", keyId] as const,
  suggestions: (slug: string, at: TileRef, source: string) =>
    ["strings", slug, "suggestions", at.keyId, at.lang, source] as const,
  glossary: (slug: string) => ["glossary", slug] as const,
  ai: ["ai", "status"] as const,
};

export function useBoardRows(slug: string, query: BoardQuery, seed: StringsPage | undefined) {
  return useInfiniteQuery({
    queryKey: boardKeys.rows(slug, query),
    queryFn: ({ pageParam }) => listStringsFn({ data: { slug, ...query, cursor: pageParam } }),
    initialPageParam: null as Cursor | null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
    initialData: seed === undefined ? undefined : { pages: [seed], pageParams: [null] },
    refetchOnMount: refetchUnlessSeeded(seed),
  });
}

export function useCoverage(slug: string, seed: Coverage[] | undefined) {
  return useQuery({
    queryKey: boardKeys.coverage(slug),
    queryFn: () => getCoverageFn({ data: { slug } }),
    initialData: seed,
    refetchOnMount: refetchUnlessSeeded(seed),
  });
}

export function useGlossaryTerms(slug: string, seed: GlossaryTerm[] | undefined) {
  return useQuery({
    queryKey: boardKeys.glossary(slug),
    queryFn: async (): Promise<GlossaryTerm[]> => (await getGlossaryFn({ data: { slug } })).terms,
    initialData: seed,
    refetchOnMount: refetchUnlessSeeded(seed),
  });
}

export function useProjectTags(slug: string, seed: TagCount[] | undefined) {
  return useQuery({
    queryKey: boardKeys.tags(slug),
    queryFn: () => listTagsFn({ data: { slug } }),
    initialData: seed,
    refetchOnMount: refetchUnlessSeeded(seed),
  });
}

export function useNamespaces(slug: string, seed: NamespaceCount[] | undefined) {
  return useQuery({
    queryKey: boardKeys.namespaces(slug),
    queryFn: () => listNamespacesFn({ data: { slug } }),
    initialData: seed,
    refetchOnMount: refetchUnlessSeeded(seed),
  });
}

export function useRowOutsideList(slug: string, keyId: string | null) {
  return useQuery({
    queryKey: boardKeys.row(slug, keyId ?? ""),
    queryFn: () => getStringFn({ data: { slug, keyId } }),
    enabled: keyId !== null,
  });
}

export function useScreenshots(slug: string, keyId: string, enabled: boolean) {
  return useQuery({
    queryKey: boardKeys.screenshots(slug, keyId),
    queryFn: () => listScreenshotsFn({ data: { slug, keyId } }),
    enabled,
  });
}

export function useRefreshScreenshots(slug: string, keyId: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: boardKeys.screenshots(slug, keyId) });
}

export function useHistory(slug: string, at: TileRef, enabled: boolean) {
  return useQuery({
    queryKey: boardKeys.history(slug, at),
    queryFn: () => getHistoryFn({ data: { slug, ...at } }),
    enabled,
  });
}

export function useSuggestions(slug: string, at: TileRef, source: string, enabled: boolean) {
  return useQuery({
    queryKey: boardKeys.suggestions(slug, at, source),
    queryFn: () => suggestFn({ data: { slug, keyId: at.keyId, lang: at.lang } }),
    enabled,
  });
}

export function useAiStatus(seed: AiStatus | undefined) {
  return useQuery({
    queryKey: boardKeys.ai,
    queryFn: () => getAiStatusFn(),
    initialData: seed,
    refetchOnMount: refetchUnlessSeeded(seed),
  });
}

function useTilePut(slug: string) {
  const client = useQueryClient();
  const putTile = (at: TileRef, to: Tile | null) => {
    client.setQueriesData<RowsData>({ queryKey: boardKeys.everyRows(slug) }, (data) =>
      data === undefined ? data : { ...data, pages: pagesWithTile(data.pages, at, to) },
    );
    client.setQueryData<StringRow>(boardKeys.row(slug, at.keyId), (row) =>
      row === undefined ? row : rowWithTile(row, at, to),
    );
  };
  const put = (at: TileRef, from: Tile | null, to: Tile | null) => {
    putTile(at, to);
    client.setQueryData<Coverage[]>(boardKeys.coverage(slug), (coverage) =>
      coverage === undefined
        ? coverage
        : coverageWithMove(coverage, at.lang, tileStatus(from), tileStatus(to)),
    );
  };
  return { client, putTile, put };
}

export function useDraftedTiles(slug: string) {
  const { client, put } = useTilePut(slug);
  return {
    show: (at: TileRef, from: Tile | null, to: Tile) => {
      put(at, from, to);
      void client.invalidateQueries({ queryKey: boardKeys.history(slug, at) });
    },
    settle: () => {
      void client.invalidateQueries({ queryKey: boardKeys.coverage(slug) });
      void client.invalidateQueries({ queryKey: boardKeys.ai });
      void client.invalidateQueries({ queryKey: boardKeys.everyRows(slug), refetchType: "none" });
    },
  };
}

export function useRefreshBoard(slug: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: boardKeys.all(slug) });
}

type TileChangeHandlers = {
  onSaved: (change: TileChange) => void;
  onRefused: (change: TileChange, why: string) => void;
};

export function useTileChange(slug: string, handlers: TileChangeHandlers) {
  const t = useText();
  const { client, putTile, put } = useTilePut(slug);

  return useMutation({
    mutationFn: (change: TileChange) => {
      const data = { slug, keyId: change.keyId, lang: change.lang, text: change.text };
      return change.approve ? approveTranslationFn({ data }) : saveTranslationFn({ data });
    },
    onMutate: async (change) => {
      await client.cancelQueries({ queryKey: boardKeys.coverage(slug) });
      put(change, change.previous, change.next);
    },
    onSuccess: (_saved, change) => {
      putTile(change, change.next);
      handlers.onSaved(change);
    },
    onError: (error, change) => {
      put(change, change.next, change.previous);
      handlers.onRefused(change, error instanceof Error ? error.message : t("strings.refused"));
    },
    onSettled: (_saved, _error, change) => {
      void client.invalidateQueries({ queryKey: boardKeys.coverage(slug) });
      void client.invalidateQueries({ queryKey: boardKeys.history(slug, change) });
      void client.invalidateQueries({ queryKey: boardKeys.everyRows(slug), refetchType: "none" });
    },
  });
}
