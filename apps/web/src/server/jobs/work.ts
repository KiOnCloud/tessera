import { sendCommentEmails } from "../comment-emails";
import { sendGuideEmails, sendSummary } from "../guide-emails";
import { forgetAttempts } from "../repo/attempts";
import { DRAFT_JOB, queueDraftsEverywhere } from "../repo/auto-draft";
import { forgetConnections } from "../repo/connections";
import {
  deleteProjectPart,
  deleteWorkspacePart,
  forgetOldOperations,
  purgeOldTrash,
} from "../repo/deletion";
import { forgetLoginCodes } from "../repo/login-codes";
import { forgetNotifications } from "../repo/notifications";
import { FORGET_JOB, PUBLISH_JOB } from "../repo/publications";
import { DESCRIBE_JOB, queueDescribingEverywhere, sweepScreenshots } from "../repo/screenshots";
import { DELIVERY_JOB } from "../repo/webhook-events";
import { forgetDeliveries } from "../repo/webhooks";
import { countWordsInTurn, lookAfterPlans } from "./billing";
import { describeScreenshots } from "./describe-screenshots";
import { draftMissing } from "./draft-missing";
import { forgetPublication, publish, publishOverdue, sweepOldVersions } from "./publish";
import type { GuideSettings, JobHandler, Work } from "./run";
import { sendWebhook } from "./send-webhook";

const handlers = {
  "project.delete": ({ projectId = "" }, { db, storage }) =>
    deleteProjectPart(db, storage, projectId),
  "workspace.delete": ({ workspaceId = "" }, { db, storage, clock }) =>
    deleteWorkspacePart(db, storage, workspaceId, clock()),
  "trash.purge": (_, { db, clock }) => purgeOldTrash(db, clock()),
  "operation.forget": (_, { db, clock }) => forgetOldOperations(db, clock()),
  "sign-in.forget": async (_, { db, clock }) => {
    await forgetLoginCodes(db, clock());
    await forgetAttempts(db, clock());
    return "done";
  },
  "comment.email": sendCommentEmails,
  "guide.send": sendGuideEmails,
  "summary.send": sendSummary,
  [DELIVERY_JOB]: sendWebhook,
  [DRAFT_JOB]: draftMissing,
  [DESCRIBE_JOB]: describeScreenshots,
  [PUBLISH_JOB]: publish,
  [FORGET_JOB]: forgetPublication,
  "publication.look": publishOverdue,
  "publication.sweep": sweepOldVersions,
  "billing.look": lookAfterPlans,
  "billing.count": countWordsInTurn,
  "draft.look": async (_, { db, ai, clock }) => {
    if (ai.apiKey !== undefined) await queueDraftsEverywhere(db, clock());
    return "done";
  },
  "screenshot.look": async (_, { db, ai, clock }) => {
    if (ai.apiKey !== undefined) await queueDescribingEverywhere(db, clock());
    return "done";
  },
  "screenshot.sweep": (_, { db, storage, clock }) => sweepScreenshots(db, storage, clock()),
  "webhook.forget": async (_, { db, clock }) => {
    await forgetDeliveries(db, clock());
    return "done";
  },
  "connection.forget": async (_, { db, clock }) => {
    await forgetConnections(db, clock());
    return "done";
  },
  "notification.forget": async (_, { db, clock }) => {
    await forgetNotifications(db, clock());
    return "done";
  },
} satisfies Record<string, JobHandler>;

export const work: Work = {
  handlers,
  repeating: {
    "trash.purge": 60,
    "operation.forget": 60,
    "sign-in.forget": 60,
    "notification.forget": 60,
    "connection.forget": 60,
    "webhook.forget": 60,
    "draft.look": 10,
    "screenshot.look": 10,
    "screenshot.sweep": 60,
    "publication.look": 1,
    "publication.sweep": 60,
  },
  slow: [DRAFT_JOB, DESCRIBE_JOB],
};

export const workFor = (guides: GuideSettings | null, sellsPlans = false): Work => ({
  ...work,
  repeating: {
    ...work.repeating,
    ...(guides === null ? {} : { "guide.send": 60 }),
    ...(guides?.summaryTo === undefined ? {} : { "summary.send": 60 }),
    ...(sellsPlans ? { "billing.look": 60, "billing.count": 1 } : {}),
  },
});
