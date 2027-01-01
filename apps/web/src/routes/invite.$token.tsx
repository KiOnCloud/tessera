import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { AiDataNote } from "~/components/app/ai-data-note";
import { AuthCard } from "~/components/app/auth-card";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { getInvite, signOut, signUp } from "~/server/functions/account";
import { acceptInviteFn } from "~/server/functions/workspaces";

export const Route = createFileRoute("/invite/$token")({
  loader: ({ params }) => getInvite({ data: { token: params.token } }),
  component: InvitePage,
});

function InvitePage() {
  const { token } = Route.useParams();
  const { invite, signedInEmail, aiDraft } = Route.useLoaderData();
  const navigate = useNavigate();
  const router = useRouter();

  const accept = useSubmit(async () => {
    await acceptInviteFn({ data: { token } });
    await navigate({ to: "/" });
  });
  const register = useSubmit(async (form: FormData, email: string) => {
    await signUp({
      data: {
        name: String(form.get("name")),
        email,
        password: String(form.get("password")),
        inviteToken: token,
      },
    });
    await acceptInviteFn({ data: { token } });
    await navigate({ to: "/" });
  });
  const switchAccount = useSubmit(async () => {
    await signOut();
    await router.invalidate();
  });

  if (invite === null) {
    return (
      <AuthCard title="This invite link is not valid">
        <p className="auth-note">Ask the workspace owner to send you a new link.</p>
      </AuthCard>
    );
  }
  if (invite.state === "expired" || invite.state === "canceled") {
    return (
      <AuthCard title="This invitation is no longer open">
        <p className="auth-note">
          Ask the owner of {invite.workspaceName} to invite {invite.email} again.
        </p>
      </AuthCard>
    );
  }

  const summary = (
    <p className="auth-note">
      You are invited to <strong>{invite.workspaceName}</strong> as {invite.role}
      {invite.languages.length > 0 ? ` for ${invite.languages.join(", ")}` : ""}. The invitation is
      for {invite.email}.
    </p>
  );
  const aiNote = aiDraft ? (
    <>
      <p className="auth-note">This workspace can ask Claude for first drafts of translations.</p>
      <AiDataNote className="auth-note" />
    </>
  ) : null;

  if (signedInEmail !== null && signedInEmail.toLowerCase() === invite.email.toLowerCase()) {
    return (
      <AuthCard title={`Join ${invite.workspaceName}`}>
        {summary}
        {aiNote}
        <FormError message={accept.error} />
        <Button
          variant="primary"
          className="btn-large"
          disabled={accept.pending}
          onClick={() => void accept.run()}
        >
          {invite.state === "accepted" ? "Open workspace" : "Accept invitation"}
        </Button>
      </AuthCard>
    );
  }
  if (signedInEmail !== null) {
    return (
      <AuthCard title={`Join ${invite.workspaceName}`}>
        {summary}
        <p className="auth-note">You are signed in as {signedInEmail}.</p>
        <FormError message={switchAccount.error} />
        <Button disabled={switchAccount.pending} onClick={() => void switchAccount.run()}>
          Sign out to use this invitation
        </Button>
      </AuthCard>
    );
  }
  if (invite.state === "accepted") {
    return (
      <AuthCard title="This invitation was already accepted">
        <p className="auth-links">
          <Link to="/sign-in">Sign in</Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={`Join ${invite.workspaceName}`}>
      {summary}
      {aiNote}
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void register.run(new FormData(event.currentTarget), invite.email);
        }}
      >
        <Field label="Email" name="email" type="email" value={invite.email} readOnly />
        <Field label="Name" name="name" autoComplete="name" required maxLength={80} />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          hint="At least 10 characters."
        />
        <FormError message={register.error} />
        <Button type="submit" variant="primary" className="btn-large" disabled={register.pending}>
          {register.pending ? "Joining…" : "Create account and join"}
        </Button>
      </form>
      <p className="auth-links">
        <Link to="/sign-in" search={{ next: `/invite/${token}` }}>
          I already have an account
        </Link>
      </p>
    </AuthCard>
  );
}
