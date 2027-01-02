import { createServerFn } from "@tanstack/react-start";
import { readStopEmailsToken } from "../comment-emails";
import { guarded, guardedProject, publicFn } from "../guard";
import { resolveIdentity } from "../identity";
import { fields, flag, oneOf, type ProjectInput, slugOf, text, wholeNumber } from "../input";
import { platform } from "../platform";
import { Refusal } from "../refusal";
import { readWantsGuide, saveWantsGuide } from "../repo/guide-emails";
import {
  countUnread,
  countWaitingTexts,
  type EmailSettings,
  findCommentAddress,
  listMuted,
  listNotifications,
  muteProject,
  readEmailSettings,
  readEverything,
  readThread,
  saveEmailSettings,
} from "../repo/notifications";
import { findPerson } from "../repo/people";
import { listOpenProjects } from "../repo/projects";
import { auth, team } from "../request";
import { switchWorkspace } from "../team";

const guidesPeople = () => platform.env.features.includes("guide-emails");

export const countUnreadFn = createServerFn({ method: "GET" }).handler(
  guarded("notification.list", async ({ user }) => countUnread(platform.db, user.id)),
);

export const getBellFn = createServerFn({ method: "GET" }).handler(
  guarded("notification.list", async ({ headers, user }) => {
    const identity = await resolveIdentity({ auth, db: platform.db }, headers);
    const open =
      identity?.membership == null ? [] : await listOpenProjects(platform.db, identity.membership);
    const at = Date.now();
    const [notifications, waiting] = await Promise.all([
      listNotifications(platform.db, user.id),
      countWaitingTexts(platform.db, open),
    ]);
    return { at, notifications, waiting };
  }),
);

export const readEverythingFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ upTo: wholeNumber(fields(input).upTo, "field.time") }))
  .handler(
    guarded("notification.update", async ({ data, user }) => {
      await readEverything(platform.db, user.id, new Date(data.upTo), new Date());
    }),
  );

export const openCommentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    commentId: text(fields(input).commentId, "field.comment", 60),
  }))
  .handler(
    guarded("notification.update", async ({ data, headers, user }) => {
      const found = await findCommentAddress(platform.db, user.id, data.commentId);
      if (found === null) throw new Refusal(404, "refusal.commentGone");
      const identity = await resolveIdentity({ auth, db: platform.db }, headers);
      if (identity?.membership?.workspaceId !== found.workspaceId) {
        await switchWorkspace(team, headers, user, found.workspaceId);
      }
      await readThread(platform.db, user.id, found.threadId, new Date());
      const { slug, keyId, lang, threadId } = found;
      return { slug, keyId, lang, threadId };
    }),
  );

export const getHearingFn = createServerFn({ method: "GET" }).handler(
  guarded("notification.list", async ({ user }) => {
    const [emails, guide, muted, person] = await Promise.all([
      readEmailSettings(platform.db, user.id),
      guidesPeople() ? readWantsGuide(platform.db, user.id) : null,
      listMuted(platform.db, user.id),
      findPerson(platform.db, user.id),
    ]);
    return {
      emails,
      guide,
      muted,
      sendsEmail: platform.mailer !== null,
      verified: person?.emailVerified === true,
    };
  }),
);

export const saveEmailSettingsFn = createServerFn({ method: "POST" })
  .validator((input: unknown): EmailSettings => {
    const body = fields(input);
    return {
      mentions: flag(body.mentions, "field.emailMentions"),
      answers: flag(body.answers, "field.emailAnswers"),
    };
  })
  .handler(
    guarded("notification.update", async ({ data, user }) => {
      await saveEmailSettings(platform.db, user.id, data);
    }),
  );

export const saveWantsGuideFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ wants: flag(fields(input).wants, "field.emailGuide") }))
  .handler(
    guarded("notification.update", async ({ data, user }) => {
      await saveWantsGuide(platform.db, user.id, data.wants);
    }),
  );

export const muteProjectFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    muted: flag(input.muted, "field.muted"),
  }))
  .handler(
    guardedProject("project.read", async ({ data, user, project }) => {
      await muteProject(platform.db, user.id, project.id, data.muted);
    }),
  );

export const stopEmailsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      token: text(body.token, "field.link", 200),
      emails: oneOf(body.emails, ["comments", "guide"], "field.link"),
    };
  })
  .handler(
    publicFn(
      "the link in an email stops emails of its kind for one person without signing in; the link is signed",
      async ({ data }) => {
        const secret = platform.env.authSecret;
        const userId = secret === undefined ? null : await readStopEmailsToken(secret, data.token);
        if (userId === null) throw new Refusal(400, "refusal.stopLink");
        if (data.emails === "guide") await saveWantsGuide(platform.db, userId, false);
        else await saveEmailSettings(platform.db, userId, { mentions: false, answers: false });
      },
    ),
  );
