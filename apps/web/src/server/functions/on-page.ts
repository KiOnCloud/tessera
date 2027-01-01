import { createServerFn } from "@tanstack/react-start";
import { KEY_NAME_LENGTH, TEXT_LENGTH } from "@tessera/core/api";
import { mayTranslate, requireLanguage } from "../authz";
import { guardedAddress } from "../guard";
import { fields, InputError, language, namespaceOf, plainText, text } from "../input";
import { platform } from "../platform";
import {
  type Addressed,
  isShownAfter,
  MOST_PRESSED,
  type Pressed,
  readPressed,
  requireWebsite,
} from "../repo/on-page";
import type { Project } from "../repo/projects";
import { approveTranslation, getString, saveTranslation, updateSource } from "../repo/strings";
import { addWebsite, isListedWebsite } from "../repo/websites";
import { websiteOf } from "../website-input";

export type OnPage = { project: Project; access: Addressed["access"] } & (
  | { isListed: false }
  | ({ isListed: true } & Pressed)
);

const atAddress = (input: unknown) => {
  const { address, website } = fields(input);
  return { address: text(address, "field.address", 2000), website: websiteOf(website) };
};

const pressedNames = (value: unknown) => {
  if (!Array.isArray(value) || value.length === 0 || value.length > MOST_PRESSED) {
    throw new InputError("input.required", { field: { key: "field.key" } });
  }
  return value.map((item) => {
    const { namespace, name } = fields(item);
    return {
      namespace: namespaceOf(namespace),
      name: text(name, "field.keyName", KEY_NAME_LENGTH),
    };
  });
};

const editIn = (input: unknown) => {
  const { keyId, lang, text: given } = fields(input);
  return {
    ...atAddress(input),
    keyId: text(keyId, "field.key", 60),
    lang: language(lang, "field.language"),
    text: plainText(given, "field.translation", TEXT_LENGTH),
  };
};

export const readPressedFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    ...atAddress(input),
    names: pressedNames(fields(input).names),
  }))
  .handler(
    guardedAddress("string.list", async ({ data, project, access }): Promise<OnPage> => {
      if (!(await isListedWebsite(platform.db, project, data.website))) {
        return { isListed: false, project, access };
      }
      const pressed = await readPressed(platform.db, project, data.names);
      return { isListed: true, project, access, ...pressed };
    }),
  );

export const letWebsiteInFn = createServerFn({ method: "POST" })
  .validator(atAddress)
  .handler(
    guardedAddress("website.update", async ({ data, project, user }) =>
      addWebsite(platform.db, project, data.website, { actorId: user.id, now: new Date() }),
    ),
  );

export const saveOnPageFn = createServerFn({ method: "POST" })
  .validator(editIn)
  .handler(
    guardedAddress(
      "translation.save",
      async ({ data, user, project, access, publication }): Promise<boolean> => {
        await requireWebsite(platform.db, project, data.website);
        requireLanguage(access, data.lang);
        await saveTranslation(platform.db, project, data, user.id, new Date());
        return isShownAfter(platform.db, project, publication, data);
      },
    ),
  );

export const approveOnPageFn = createServerFn({ method: "POST" })
  .validator(editIn)
  .handler(
    guardedAddress(
      "translation.approve",
      async ({ data, user, project, access, publication }): Promise<boolean> => {
        await requireWebsite(platform.db, project, data.website);
        const allowed = mayTranslate(access, data.lang, "review");
        await approveTranslation(platform.db, project, data, { allowed }, user.id, new Date());
        return isShownAfter(platform.db, project, publication, data);
      },
    ),
  );

export const editSourceOnPageFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const edit = editIn(input);
    return { ...edit, text: text(edit.text, "field.sourceText", TEXT_LENGTH) };
  })
  .handler(
    guardedAddress("key.update", async ({ data, user, project, publication }): Promise<boolean> => {
      await requireWebsite(platform.db, project, data.website);
      const { context, maxLength } = await getString(platform.db, project, data.keyId);
      const change = { keyId: data.keyId, sourceText: data.text, context, maxLength };
      await updateSource(platform.db, project, change, user.id, new Date());
      return isShownAfter(platform.db, project, publication, {
        ...data,
        lang: project.sourceLang,
      });
    }),
  );
