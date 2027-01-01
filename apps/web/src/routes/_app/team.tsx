import { createFileRoute, getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { EditMemberDialog } from "~/components/team/edit-member-dialog";
import { InviteDialog, InviteLink } from "~/components/team/invite-dialog";
import { LanguageChips } from "~/components/team/language-chips";
import { Button } from "~/components/ui/button";
import { DeleteSection } from "~/components/ui/delete-section";
import { Dialog } from "~/components/ui/dialog";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import {
  cancelInvitationFn,
  getTeam,
  removeMemberFn,
  renewInviteLinkFn,
} from "~/server/functions/team";
import { deleteWorkspaceFn } from "~/server/functions/workspaces";
import type { ChosenProjects, TeamMember } from "~/server/repo/members";

export const Route = createFileRoute("/_app/team")({
  loader: () => getTeam(),
  component: TeamPage,
});

const appRoute = getRouteApi("/_app");

type OpenDialog =
  { kind: "invite" } | { kind: "edit"; member: TeamMember } | { kind: "link"; link: string } | null;

function ChosenNote({ projects }: { projects: ChosenProjects }) {
  if (projects === null) return null;
  const count = Object.keys(projects).length;
  return <span className="muted">{count === 1 ? "1 project only" : `${count} projects only`}</span>;
}

function TeamPage() {
  const team = Route.useLoaderData();
  const { app } = appRoute.useRouteContext();
  const router = useRouter();
  const navigate = useNavigate();
  const workspace = app.workspaces.find(({ id }) => id === app.active?.workspaceId);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const refresh = () => router.invalidate();
  const close = () => setDialog(null);

  const remove = useSubmit(async (memberId: string) => {
    await removeMemberFn({ data: { memberId } });
    await refresh();
  });
  const cancel = useSubmit(async (invitationId: string) => {
    await cancelInvitationFn({ data: { invitationId } });
    await refresh();
  });
  const renew = useSubmit(async (invitationId: string) => {
    const { link } = await renewInviteLinkFn({ data: { invitationId } });
    setDialog({ kind: "link", link });
  });

  return (
    <main className="page">
      <div className="page-heading">
        <h1>Team</h1>
        {team.canManage ? (
          <Button variant="primary" onClick={() => setDialog({ kind: "invite" })}>
            Invite member
          </Button>
        ) : null}
      </div>
      <FormError message={remove.error ?? cancel.error ?? renew.error} />

      <section className="card" aria-labelledby="members-heading">
        <h2 id="members-heading">Members</h2>
        <table className="rows rows-stack">
          <thead>
            <tr>
              <th scope="col">Member</th>
              <th scope="col">Role</th>
              <th scope="col">Languages</th>
              {team.canManage ? <th scope="col">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {team.members.map((member) => (
              <tr key={member.memberId}>
                <th scope="row">
                  <span className="row-title">{member.name}</span>
                  <span className="muted">{member.email}</span>
                </th>
                <td className="role" data-label="Role">
                  {member.role}
                  <ChosenNote projects={member.projects} />
                </td>
                <td data-label="Languages">
                  <LanguageChips languages={member.languages} />
                </td>
                {team.canManage ? (
                  <td>
                    <div className="row-actions">
                      <Button
                        aria-label={`Edit ${member.name}`}
                        onClick={() => setDialog({ kind: "edit", member })}
                      >
                        Edit
                      </Button>
                      {member.memberId === team.currentMemberId ? null : (
                        <Button
                          variant="danger"
                          aria-label={`Remove ${member.name}`}
                          disabled={remove.pending}
                          onClick={() => void remove.run(member.memberId)}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {team.canManage ? (
        <section className="card" aria-labelledby="invitations-heading">
          <h2 id="invitations-heading">Pending invitations</h2>
          {team.invitations.length === 0 ? (
            <p className="muted">Nobody is waiting on an invitation.</p>
          ) : (
            <table className="rows rows-stack">
              <thead>
                <tr>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Languages</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {team.invitations.map((invitation) => (
                  <tr key={invitation.invitationId}>
                    <th scope="row">
                      <span className="row-title">{invitation.email}</span>
                      <span className="muted">
                        Expires {invitation.expiresAt.toISOString().slice(0, 10)}
                      </span>
                    </th>
                    <td className="role" data-label="Role">
                      {invitation.role}
                      <ChosenNote projects={invitation.projects} />
                    </td>
                    <td data-label="Languages">
                      <LanguageChips languages={invitation.languages} />
                    </td>
                    <td>
                      <div className="row-actions">
                        <Button
                          aria-label={`New link for ${invitation.email}`}
                          disabled={renew.pending}
                          onClick={() => void renew.run(invitation.invitationId)}
                        >
                          New link
                        </Button>
                        <Button
                          variant="danger"
                          aria-label={`Cancel invitation for ${invitation.email}`}
                          disabled={cancel.pending}
                          onClick={() => void cancel.run(invitation.invitationId)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ) : null}

      {app.active?.role === "owner" && workspace !== undefined ? (
        <DeleteSection
          title="Delete workspace"
          explanation="Every project in this workspace is deleted, and all its members lose access at once."
          proof={{ label: "Workspace name", hint: `Type ${workspace.name} to confirm.` }}
          onDelete={async (name) => {
            await deleteWorkspaceFn({ data: { name } });
            await navigate({ to: "/" });
            await router.invalidate();
          }}
        />
      ) : null}

      {dialog?.kind === "invite" ? (
        <InviteDialog projects={team.projects} onClose={close} onInvited={refresh} />
      ) : null}
      {dialog?.kind === "edit" ? (
        <EditMemberDialog
          member={dialog.member}
          projects={team.projects}
          onClose={close}
          onSaved={refresh}
        />
      ) : null}
      {dialog?.kind === "link" ? (
        <Dialog title="New invite link" onClose={close}>
          <InviteLink link={dialog.link} emailed={false} />
          <div className="dialog-actions">
            <Button variant="primary" onClick={close}>
              Done
            </Button>
          </div>
        </Dialog>
      ) : null}
    </main>
  );
}
