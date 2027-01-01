import { sendCommentEmails } from "../comment-emails";
import { forgetAttempts } from "../repo/attempts";
import { forgetConnections } from "../repo/connections";
import {
  deleteProjectPart,
  deleteWorkspacePart,
  forgetOldOperations,
  purgeOldTrash,
} from "../repo/deletion";
import { forgetLoginCodes } from "../repo/login-codes";
import { forgetNotifications } from "../repo/notifications";
import { DELIVERY_JOB } from "../repo/webhook-events";
import { forgetDeliveries } from "../repo/webhooks";
import type { JobHandler, Work } from "./run";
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
  [DELIVERY_JOB]: sendWebhook,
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
  },
};
