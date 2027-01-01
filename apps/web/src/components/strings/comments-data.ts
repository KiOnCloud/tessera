import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listPeopleFn, listThreadsFn } from "~/server/functions/comments";
import { boardKeys } from "./board-data";

const threadsKey = (slug: string, keyId: string) => ["comments", slug, keyId] as const;

export function useThreads(slug: string, keyId: string, enabled: boolean) {
  return useQuery({
    queryKey: threadsKey(slug, keyId),
    queryFn: () => listThreadsFn({ data: { slug, keyId } }),
    enabled,
    staleTime: 0,
  });
}

export function usePeople(slug: string, enabled: boolean) {
  return useQuery({
    queryKey: ["people", slug] as const,
    queryFn: () => listPeopleFn({ data: { slug } }),
    enabled,
  });
}

export function useRefreshComments(slug: string, keyId: string) {
  const client = useQueryClient();
  return async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: threadsKey(slug, keyId) }),
      client.invalidateQueries({ queryKey: boardKeys.everyRows(slug) }),
      client.invalidateQueries({ queryKey: boardKeys.row(slug, keyId) }),
      client.invalidateQueries({ queryKey: ["bell"] }),
    ]);
  };
}
