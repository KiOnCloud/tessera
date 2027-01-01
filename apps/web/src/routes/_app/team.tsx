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
import { useText } from "~/hooks/use-text";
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
  const t = useText();
  if (projects === null) return null;
  return (
    <span className="muted">{t("team.onlyProjects", { count: Object.keys(projects).length })}</span>
  );
}

function TeamPage() {
  const t = useText();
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
        <h1>{t("nav.team")}</h1>
        {team.canManage ? (
          <Button variant="primary" onClick={() => setDialog({ kind: "invite" })}>
            {t("team.invite")}
          </Button>
        ) : null}
      </div>
      <FormError message={remove.error ?? cancel.error ?? renew.error} />

      <section className="card" aria-labelledby="members-heading">
        <h2 id="members-heading">{t("team.members")}</h2>
        <table className="rows rows-stack">
          <thead>
            <tr>
              <th scope="col">{t("team.member")}</th>
              <th scope="col">{t("common.role")}</th>
              <th scope="col">{t("common.languages")}</th>
              {team.canManage ? <th scope="col">{t("common.actions")}</th> : null}
            </tr>
          </thead>
          <tbody>
            {team.members.map((member) => (
              <tr key={member.memberId}>
                <th scope="row">
                  <span className="row-title">{member.name}</span>
                  <span className="muted">{member.email}</span>
                </th>
                <td data-label={t("common.role")}>
                  <span className="role">{t(`roleName.${member.role}`)}</span>
                  <ChosenNote projects={member.projects} />
                </td>
                <td data-label={t("common.languages")}>
                  <LanguageChips languages={member.languages} />
                </td>
                {team.canManage ? (
                  <td>
                    <div className="row-actions">
                      <Button
                        aria-label={t("common.editNamed", { name: member.name })}
                        onClick={() => setDialog({ kind: "edit", member })}
                      >
                        {t("common.edit")}
                      </Button>
                      {member.memberId === team.currentMemberId ? null : (
                        <Button
                          variant="danger"
                          aria-label={t("team.removeNamed", { name: member.name })}
                          disabled={remove.pending}
                          onClick={() => void remove.run(member.memberId)}
                        >
                          {t("common.remove")}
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
          <h2 id="invitations-heading">{t("team.pendingInvitations")}</h2>
          {team.invitations.length === 0 ? (
            <p className="muted">{t("team.noInvitations")}</p>
          ) : (
            <table className="rows rows-stack">
              <thead>
                <tr>
                  <th scope="col">{t("common.email")}</th>
                  <th scope="col">{t("common.role")}</th>
                  <th scope="col">{t("common.languages")}</th>
                  <th scope="col">{t("common.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {team.invitations.map((invitation) => (
                  <tr key={invitation.invitationId}>
                    <th scope="row">
                      <span className="row-title">{invitation.email}</span>
                      <span className="muted">
                        {t("team.expires", {
                          date: invitation.expiresAt.toISOString().slice(0, 10),
                        })}
                      </span>
                    </th>
                    <td data-label={t("common.role")}>
                      <span className="role">{t(`roleName.${invitation.role}`)}</span>
                      <ChosenNote projects={invitation.projects} />
                    </td>
                    <td data-label={t("common.languages")}>
                      <LanguageChips languages={invitation.languages} />
                    </td>
                    <td>
                      <div className="row-actions">
                        <Button
                          aria-label={t("team.newLinkFor", { email: invitation.email })}
                          disabled={renew.pending}
                          onClick={() => void renew.run(invitation.invitationId)}
                        >
                          {t("team.newLink")}
                        </Button>
                        <Button
                          variant="danger"
                          aria-label={t("team.cancelInvitation", { email: invitation.email })}
                          disabled={cancel.pending}
                          onClick={() => void cancel.run(invitation.invitationId)}
                        >
                          {t("common.cancel")}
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
          title={t("team.delete.title")}
          explanation={t("team.delete.about")}
          proof={{
            label: t("workspace.name"),
            hint: t("common.typeToConfirm", { name: workspace.name }),
          }}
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
        <Dialog title={t("team.newInviteLink")} onClose={close}>
          <InviteLink link={dialog.link} emailed={false} />
          <div className="dialog-actions">
            <Button variant="primary" onClick={close}>
              {t("common.done")}
            </Button>
          </div>
        </Dialog>
      ) : null}
    </main>
  );
}
