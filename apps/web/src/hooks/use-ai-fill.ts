import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  type DraftJob,
  FILL_WIDTH,
  type FillMarks,
  type FillProgress,
  type FillSummary,
  runPool,
  type TileAt,
  withMark,
} from "~/components/strings/fill-model";
import { useText } from "~/hooks/use-text";
import { draftTranslationFn, listMissingTilesFn } from "~/server/functions/ai";
import type { Tile } from "~/server/repo/strings";

type FillRun = FillSummary & { operationId: string };

type Handlers = {
  onDrafted: (job: DraftJob, tile: Tile) => void;
  onStopped: (why: string, during: "tile" | "run") => void;
  onSettled: () => void;
};

export function useAiFill(slug: string, handlers: Handlers) {
  const t = useText();
  const [marks, setMarks] = useState<FillMarks>({});
  const [progress, setProgress] = useState<FillProgress | null>(null);
  const [summary, setSummary] = useState<FillRun | null>(null);
  const stopRequested = useRef(false);

  const reasonOf = (error: unknown) =>
    error instanceof Error ? error.message : t("common.noAnswer");

  const draft = async (
    job: DraftJob,
    during: "tile" | "run",
    operationId?: string,
  ): Promise<"saved" | "kept" | "stop"> => {
    const at = { keyId: job.keyId, lang: job.lang };
    setMarks((current) => withMark(current, at, { state: "drafting" }));
    try {
      const result = await draftTranslationFn({ data: { slug, ...at, operationId } });
      if (result.outcome === "saved") {
        setMarks((current) => withMark(current, at, null));
        handlers.onDrafted(job, result.tile);
        return "saved";
      }
      setMarks((current) => withMark(current, at, { state: "failed", reason: result.reason }));
      return "kept";
    } catch (error) {
      setMarks((current) => withMark(current, at, null));
      handlers.onStopped(reasonOf(error), during);
      return "stop";
    }
  };

  const one = useMutation({
    mutationFn: (job: DraftJob) => draft(job, "tile"),
    onSettled: handlers.onSettled,
  });

  const run = useMutation({
    mutationFn: async (languages: readonly string[]) => {
      stopRequested.current = false;
      setSummary(null);
      setMarks({});
      const tiles = await listMissingTilesFn({ data: { slug, languages: [...languages] } });
      const counted = { saved: 0, notSaved: 0 };
      const operationId = crypto.randomUUID();
      setProgress({ done: 0, total: tiles.length });
      await runPool(
        tiles,
        FILL_WIDTH,
        async (at) => {
          const result = await draft({ ...at, previous: null }, "run", operationId);
          if (result === "saved") counted.saved += 1;
          if (result === "kept") counted.notSaved += 1;
          setProgress((current) =>
            current === null ? null : { ...current, done: current.done + 1 },
          );
          return result !== "stop";
        },
        () => stopRequested.current,
      );
      return { ...counted, operationId };
    },
    onSuccess: setSummary,
    onError: (error) => handlers.onStopped(reasonOf(error), "run"),
    onSettled: () => {
      setProgress(null);
      handlers.onSettled();
    },
  });

  return {
    marks,
    progress,
    summary,
    running: run.isPending,
    forgetRun: () => setSummary(null),
    fill: (languages: readonly string[]) => run.mutate(languages),
    draftTile: (job: DraftJob) => one.mutate(job),
    forget: (at: TileAt) => setMarks((current) => withMark(current, at, null)),
    stop: () => {
      stopRequested.current = true;
    },
  };
}
