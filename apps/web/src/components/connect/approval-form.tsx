import { useState } from "react";
import { Button } from "~/components/ui/button";
import { CheckField, FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import type { KeyScope } from "~/server/authz";
import type { Choice } from "~/server/connect/decide";

type ApprovalFormProps = {
  asked: readonly KeyScope[];
  workspaces: readonly { id: string; name: string }[];
  activeWorkspaceId: string;
  onDecide: (choice: Choice | null) => Promise<void>;
};

export function ApprovalForm({
  asked,
  workspaces,
  activeWorkspaceId,
  onDecide,
}: ApprovalFormProps) {
  const t = useText();
  const [workspaceId, setWorkspaceId] = useState(activeWorkspaceId);
  const [scopes, setScopes] = useState<readonly KeyScope[]>(asked);
  const decide = useSubmit(onDecide);

  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        void decide.run({ workspaceId, scopes });
      }}
    >
      <SelectField
        label={t("connect.workspace")}
        name="workspace"
        value={workspaceId}
        hint={t("connect.workspaceHint")}
        options={workspaces.map(({ id, name }) => ({ value: id, label: name }))}
        onChange={setWorkspaceId}
      />
      <fieldset className="plain-fieldset">
        <legend>{t("connect.may")}</legend>
        {asked.map((scope) => (
          <CheckField
            key={scope}
            label={t(`settings.keys.scope.${scope}`)}
            checked={scopes.includes(scope)}
            onChange={(checked) =>
              setScopes(checked ? [...scopes, scope] : scopes.filter((chosen) => chosen !== scope))
            }
          />
        ))}
      </fieldset>
      <p className="auth-note">{t("connect.neverMore")}</p>
      <FormError message={decide.error} />
      <Button
        type="submit"
        variant="primary"
        className="btn-large"
        disabled={decide.pending || scopes.length === 0}
      >
        {t("connect.approve")}
      </Button>
      <Button disabled={decide.pending} onClick={() => void decide.run(null)}>
        {t("connect.deny")}
      </Button>
    </form>
  );
}
