import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { CheckFinding } from "@tessera/core/api";
import type { CheckId, CheckLevel } from "@tessera/core/qa/index";
import { listFindingsFn, listIgnoredFn } from "~/server/functions/checks";

const FINDINGS_PER_STEP = 50;

type Place = { name: string; id: string } | null;

export type FindingFilter = {
  languages: readonly string[];
  check: CheckId | null;
  level: CheckLevel | null;
};

export const matchesFilter = (finding: CheckFinding, filter: FindingFilter) =>
  (filter.check === null || finding.check === filter.check) &&
  (filter.level === null || finding.level === filter.level);

export function useFindings(slug: string, filter: FindingFilter) {
  return useInfiniteQuery({
    queryKey: ["checks", slug, "findings", filter],
    queryFn: async ({ pageParam }) => {
      const findings: CheckFinding[] = [];
      let checked = 0;
      let cursor = pageParam;
      do {
        const page = await listFindingsFn({
          data: { slug, languages: [...filter.languages], cursor },
        });
        findings.push(...page.findings.filter((finding) => matchesFilter(finding, filter)));
        checked += page.checked;
        cursor = page.nextCursor;
      } while (cursor !== null && findings.length < FINDINGS_PER_STEP);
      return { findings, checked, nextCursor: cursor };
    },
    initialPageParam: null as Place,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
  });
}

export function useIgnored(slug: string) {
  return useQuery({
    queryKey: ["checks", slug, "ignored"],
    queryFn: () => listIgnoredFn({ data: { slug } }),
  });
}
