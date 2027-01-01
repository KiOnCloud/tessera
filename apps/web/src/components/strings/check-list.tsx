import { type Check, isConfigurable } from "@tessera/core/qa/index";
import { Button } from "~/components/ui/button";
import { useIgnoreFinding } from "~/hooks/use-ignore-finding";
import type { TileRef } from "./board-model";
import { CheckIcon, WarningIcon } from "./icons";

type Ignoring = { slug: string; at: TileRef; mayIgnoreErrors: boolean };

type CheckListProps = {
  checks: readonly Check[];
  onFix: ((text: string) => void) | null;
  ignore: Ignoring | null;
};

function IgnoreButton({ check, ignore }: { check: Check; ignore: Ignoring }) {
  const ignoring = useIgnoreFinding(ignore.slug);
  return (
    <>
      <Button
        className="btn-small"
        disabled={ignoring.isPending}
        aria-label={`Ignore: ${check.message}`}
        onClick={() =>
          ignoring.mutate({
            ...ignore.at,
            check: check.check,
            detail: check.detail ?? "",
            ignored: true,
          })
        }
      >
        Ignore
      </Button>
      {ignoring.isError ? <span role="alert">{ignoring.error.message}</span> : null}
    </>
  );
}

export function CheckList({ checks, onFix, ignore }: CheckListProps) {
  return (
    <ul className="check-list" aria-label="Checks">
      {checks.map((check) => {
        const { fix } = check;
        const mayIgnore =
          ignore !== null &&
          !check.ok &&
          isConfigurable(check.check) &&
          (check.level === "warn" || ignore.mayIgnoreErrors);
        return (
          <li key={check.id} data-ok={check.ok} data-level={check.level}>
            {check.ok ? <CheckIcon /> : <WarningIcon />}
            <span className="check-text">
              {check.message}
              {!check.ok && check.level === "error" ? " Approval is blocked." : ""}
            </span>
            {onFix !== null && fix !== undefined ? (
              <Button
                className="btn-small"
                aria-label={`Fix: ${check.message}`}
                onClick={() => onFix(fix)}
              >
                Fix
              </Button>
            ) : null}
            {mayIgnore ? <IgnoreButton check={check} ignore={ignore} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
