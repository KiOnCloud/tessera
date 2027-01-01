import {
  deleteProjectPart,
  deleteWorkspacePart,
  forgetOldOperations,
  purgeOldTrash,
} from "../repo/deletion";
import type { JobHandler, Work } from "./run";

const handlers = {
  "project.delete": ({ projectId = "" }, { db, storage }) =>
    deleteProjectPart(db, storage, projectId),
  "workspace.delete": ({ workspaceId = "" }, { db, storage, clock }) =>
    deleteWorkspacePart(db, storage, workspaceId, clock()),
  "trash.purge": (_, { db, clock }) => purgeOldTrash(db, clock()),
  "operation.forget": (_, { db, clock }) => forgetOldOperations(db, clock()),
} satisfies Record<string, JobHandler>;

export const work: Work = {
  handlers,
  repeating: { "trash.purge": 60, "operation.forget": 60 },
};
