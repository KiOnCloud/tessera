import { createServerFn } from "@tanstack/react-start";
import { NAMESPACE_MAX_LENGTH } from "@tessera/core/namespaces";
import { guardedProject } from "../guard";
import {
  fields,
  flag,
  idList,
  languageList,
  oneOf,
  optionalText,
  type ProjectInput,
  slugOf,
  tagFilter,
  text,
  wholeNumber,
} from "../input";
import { platform } from "../platform";
import {
  createPublication,
  deletePublication,
  goBackTo,
  listPublications,
  listVersions,
  MOST_FILES,
  moveToNewAddress,
  PUBLISHED_FORMATS,
  publishNow,
  updatePublication,
} from "../repo/publications";
import { siteOrigin } from "../request";

const NAME_LENGTH = 80;
const TAGS_LENGTH = 4000;

const idOf = (input: ProjectInput) => ({
  ...slugOf(input),
  id: text(fields(input).id, "field.publication", 60),
});

function settingsOf(input: ProjectInput) {
  const given = fields(input);
  tagFilter(given.tags);
  return {
    settings: {
      name: text(given.name, "field.name", NAME_LENGTH),
      format: oneOf(given.format, PUBLISHED_FORMATS, "field.fileFormat"),
      languages: given.languages === null ? null : languageList(given.languages, "field.languages"),
      namespaces:
        given.namespaces === null
          ? null
          : idList(given.namespaces, "field.namespaces", MOST_FILES).map((one) =>
              text(one, "field.namespace", NAMESPACE_MAX_LENGTH),
            ),
      tags: optionalText(given.tags, "field.tags", TAGS_LENGTH),
      onlyApproved: flag(given.onlyApproved, "field.onlyApproved"),
      automatic: flag(given.automatic, "field.automatic"),
    },
  };
}

export const listPublicationsFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guardedProject("publication.list", ({ project }) =>
      listPublications(platform.db, project, siteOrigin()),
    ),
  );

export const listVersionsFn = createServerFn({ method: "GET" })
  .validator(idOf)
  .handler(
    guardedProject("publication.list", ({ data, project }) =>
      listVersions(platform.db, project, data.id),
    ),
  );

export const publishFn = createServerFn({ method: "POST" })
  .validator(idOf)
  .handler(
    guardedProject("publication.publish", ({ data, project, user }) =>
      publishNow(platform, project, data.id, { actorId: user.id, now: new Date() }),
    ),
  );

export const goBackToFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...idOf(input),
    version: wholeNumber(fields(input).version, "field.version"),
  }))
  .handler(
    guardedProject("publication.publish", ({ data, project, user }) =>
      goBackTo(platform.db, project, data.id, data.version, {
        actorId: user.id,
        now: new Date(),
      }),
    ),
  );

export const createPublicationFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({ ...slugOf(input), ...settingsOf(input) }))
  .handler(
    guardedProject("publication.update", async ({ data, project, user }) => {
      await createPublication(platform, project, data.settings, {
        actorId: user.id,
        now: new Date(),
      });
    }),
  );

export const updatePublicationFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({ ...idOf(input), ...settingsOf(input) }))
  .handler(
    guardedProject("publication.update", ({ data, project }) =>
      updatePublication(platform.db, project, data.id, data.settings, new Date()),
    ),
  );

export const moveToNewAddressFn = createServerFn({ method: "POST" })
  .validator(idOf)
  .handler(
    guardedProject("publication.update", ({ data, project }) =>
      moveToNewAddress(platform.db, project, data.id),
    ),
  );

export const deletePublicationFn = createServerFn({ method: "POST" })
  .validator(idOf)
  .handler(
    guardedProject("publication.update", ({ data, project }) =>
      deletePublication(platform.db, project, data.id, new Date()),
    ),
  );
