import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { inviteMemberFn, type ProjectChoice } from "~/server/functions/team";
import type { ChosenProjects } from "~/server/repo/members";
import { splitLanguages } from "./language-chips";
import { ProjectAccessFields } from "./project-access-fields";

type InviteDialogProps = {
  projects: readonly ProjectChoice[];
  onClose: () => void;
  onInvited: () => Promise<void>;
};

export function InviteDialog({ projects, onClose, onInvited }: InviteDialogProps) {
  const [chosen, setChosen] = useState<ChosenProjects>(null);
  const t = useText();
  const [created, setCreated] = useState<{ link: string; emailed: boolean } | null>(null);
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    const result = await inviteMemberFn({
      data: {
        email: String(form.get("email")),
        role: String(form.get("role")),
        languages: splitLanguages(form.get("languages")),
        projects: chosen,
      },
    });
    setCreated(result);
    await onInvited();
  });

  if (created !== null) {
    return (
      <Dialog title={t("team.invitationCreated")} onClose={onClose}>
        <InviteLink link={created.link} emailed={created.emailed} />
        <div className="dialog-actions">
          <Button variant="primary" onClick={onClose}>
            {t("common.done")}
          </Button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title={t("team.inviteTitle")} onClose={onClose}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field label={t("common.email")} name="email" type="email" required />
        <SelectField
          label={t("common.role")}
          name="role"
          defaultValue="translator"
          options={[
            { value: "translator", label: t("role.translator") },
            { value: "developer", label: t("role.developer") },
          ]}
        />
        {chosen === null ? (
          <Field
            label={t("common.languages")}
            name="languages"
            placeholder={t("projects.languagesExample")}
            hint={t("team.languagesHint")}
          />
        ) : null}
        <ProjectAccessFields projects={projects} value={chosen} onChange={setChosen} />
        <FormError message={error} />
        <div className="dialog-actions">
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? t("common.creating") : t("team.createInvitation")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function InviteLink({ link, emailed }: { link: string; emailed: boolean }) {
  const t = useText();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(link);
    setCopied(true);
  };
  return (
    <div className="invite-link">
      <p>
        {emailed ? t("team.emailed") : t("team.notEmailed")} {t("team.linkLifetime")}
      </p>
      <output aria-label={t("team.inviteLink")}>{link}</output>
      <Button onClick={copy}>{copied ? t("common.copied") : t("team.copyLink")}</Button>
    </div>
  );
}
