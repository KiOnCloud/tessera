import type { Check } from "@tessera/core/qa/index";
import { CheckIcon, WarningIcon } from "./icons";

export function CheckList({ checks }: { checks: readonly Check[] }) {
  return (
    <ul className="check-list" aria-label="Checks">
      {checks.map((check) => (
        <li key={check.id} data-ok={check.ok} data-level={check.level}>
          {check.ok ? <CheckIcon /> : <WarningIcon />}
          <span>
            {check.message}
            {!check.ok && check.level === "error" ? " Approval is blocked." : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}
