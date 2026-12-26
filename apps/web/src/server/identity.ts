import type { Auth } from "./auth";
import type { Identity } from "./authz";
import type { Db } from "./platform";
import { findMembership } from "./repo/members";

export async function resolveIdentity(
  deps: { auth: Auth; db: Db },
  headers: Headers,
): Promise<Identity | null> {
  const session = await deps.auth.api.getSession({ headers });
  if (!session) return null;
  const user = { id: session.user.id, email: session.user.email, name: session.user.name };
  const workspaceId = session.session.activeOrganizationId;
  const membership = workspaceId ? await findMembership(deps.db, user.id, workspaceId) : null;
  return { user, membership };
}
