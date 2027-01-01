import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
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
      <Dialog title="Invitation created" onClose={onClose}>
        <InviteLink link={created.link} emailed={created.emailed} />
        <div className="dialog-actions">
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Invite a member" onClose={onClose}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field label="Email" name="email" type="email" required />
        <SelectField
          label="Role"
          name="role"
          defaultValue="translator"
          options={[
            { value: "translator", label: "Translator" },
            { value: "developer", label: "Developer" },
          ]}
        />
        {chosen === null ? (
          <Field
            label="Languages"
            name="languages"
            placeholder="vi, ja"
            hint="Language codes a translator may edit, separated by commas."
          />
        ) : null}
        <ProjectAccessFields projects={projects} value={chosen} onChange={setChosen} />
        <FormError message={error} />
        <div className="dialog-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Creating…" : "Create invitation"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function InviteLink({ link, emailed }: { link: string; emailed: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(link);
    setCopied(true);
  };
  return (
    <div className="invite-link">
      <p>
        {emailed
          ? "An email with this link is on its way. You can also send the link yourself."
          : "This server does not send email. Send this link to the person yourself."}{" "}
        It works once, expires in 7 days, and is shown only now.
      </p>
      <output aria-label="Invite link">{link}</output>
      <Button onClick={copy}>{copied ? "Copied" : "Copy link"}</Button>
    </div>
  );
}
