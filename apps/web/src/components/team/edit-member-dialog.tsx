import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { updateMemberFn } from "~/server/functions/team";
import type { TeamMember } from "~/server/repo/members";
import { splitLanguages } from "./language-chips";

type EditMemberDialogProps = {
  member: TeamMember;
  onClose: () => void;
  onSaved: () => Promise<void>;
};

export function EditMemberDialog({ member, onClose, onSaved }: EditMemberDialogProps) {
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    await updateMemberFn({
      data: {
        memberId: member.memberId,
        role: String(form.get("role")),
        languages: splitLanguages(form.get("languages")),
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
          defaultValue={member.role}
          options={[
            { value: "owner", label: "Owner" },
            { value: "developer", label: "Developer" },
            { value: "translator", label: "Translator" },
          ]}
        />
        <Field
          label="Languages"
          name="languages"
          defaultValue={member.languages.join(", ")}
          placeholder="vi, ja"
          hint="Language codes a translator may edit, separated by commas."
        />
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
