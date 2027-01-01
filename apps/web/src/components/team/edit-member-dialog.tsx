import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { type ProjectChoice, updateMemberFn } from "~/server/functions/team";
import type { TeamMember } from "~/server/repo/members";
import { splitLanguages } from "./language-chips";
import { ProjectAccessFields } from "./project-access-fields";

type EditMemberDialogProps = {
  member: TeamMember;
  projects: readonly ProjectChoice[];
  onClose: () => void;
  onSaved: () => Promise<void>;
};

export function EditMemberDialog({ member, projects, onClose, onSaved }: EditMemberDialogProps) {
  const [role, setRole] = useState<string>(member.role);
  const [chosen, setChosen] = useState(member.projects);
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    await updateMemberFn({
      data: {
        memberId: member.memberId,
        role,
        languages: splitLanguages(form.get("languages")),
        projects: role === "owner" ? null : chosen,
      },
    });
    await onSaved();
    onClose();
  });

  return (
    <Dialog title={`Edit ${member.name}`} onClose={onClose}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <SelectField
          label="Role"
          name="role"
          value={role}
          onChange={setRole}
          options={[
            { value: "owner", label: "Owner" },
            { value: "developer", label: "Developer" },
            { value: "translator", label: "Translator" },
          ]}
        />
        {chosen === null ? (
          <Field
            label="Languages"
            name="languages"
            defaultValue={member.languages.join(", ")}
            placeholder="vi, ja"
            hint="Language codes a translator may edit, separated by commas."
          />
        ) : null}
        {role === "owner" ? null : (
          <ProjectAccessFields projects={projects} value={chosen} onChange={setChosen} />
        )}
        <FormError message={error} />
        <div className="dialog-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
