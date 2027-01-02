import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CheckId } from "@tessera/core/qa/index";
import { boardKeys } from "~/components/strings/board-data";
import { ignoreFindingFn } from "~/server/functions/checks";

export type IgnoreChange = {
  keyId: string;
  lang: string;
  check: CheckId;
  detail: string;
  ignored: boolean;
};

export function useIgnoreFinding(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: IgnoreChange) => ignoreFindingFn({ data: { slug, ...change } }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: boardKeys.all(slug) }),
        client.invalidateQueries({ queryKey: ["checks", slug] }),
      ]),
  });
}
