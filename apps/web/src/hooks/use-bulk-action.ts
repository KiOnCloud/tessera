import { useMutation, useQuery } from "@tanstack/react-query";
import { KEY_ACTIONS } from "@tessera/core/bulk";
import {
  type BoardSelection,
  type BulkAction,
  type BulkOutcome,
  runThroughPages,
} from "~/components/strings/bulk-model";
import type { Translate } from "~/i18n/text";
import { changeKeysFn, changeTilesFn } from "~/server/functions/bulk";
import { useText } from "./use-text";

export type BulkRequest = {
  operationId: string;
  action: BulkAction;
  selection: BoardSelection;
  filter: {
    status?: string;
    languages?: string[];
    search?: string;
    tags?: string;
    namespace?: string;
  };
  languages: string[];
};

const isKeyAction = (action: BulkAction) => (KEY_ACTIONS as readonly string[]).includes(action);

export type BulkNames = { tags?: readonly string[]; namespace?: string };

function send(t: Translate, slug: string, request: BulkRequest, names: BulkNames, dryRun: boolean) {
  const { operationId, action, selection, filter, languages } = request;
  return runThroughPages(t, (cursor) => {
    const shared = {
      slug,
      operationId,
      action,
      dryRun,
      selection: selection.kind === "keys" ? { keyIds: [...selection.ids] } : { filter, cursor },
    };
    return isKeyAction(action)
      ? changeKeysFn({
          data: { ...shared, tags: [...(names.tags ?? [])], namespace: names.namespace },
        })
      : changeTilesFn({ data: { ...shared, languages, status: filter.status } });
  });
}

export function useBulkPreview(slug: string, request: BulkRequest, enabled: boolean) {
  const t = useText();
  return useQuery({
    queryKey: ["bulk-preview", slug, request.operationId],
    queryFn: async () => {
      const outcome = await send(t, slug, request, {}, true);
      if (outcome.stopped !== null) throw new Error(outcome.stopped);
      return outcome;
    },
    enabled,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export function useBulkRun(
  slug: string,
  request: BulkRequest,
  onFinished: (outcome: BulkOutcome) => void,
) {
  const t = useText();
  return useMutation({
    mutationFn: (names: BulkNames) => send(t, slug, request, names, false),
    onSuccess: (outcome) => {
      if (outcome.stopped === null || outcome.changed > 0) onFinished(outcome);
    },
  });
}
