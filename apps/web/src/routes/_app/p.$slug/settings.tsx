import { createFileRoute, getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { AgentsSection } from "~/components/settings/agents-section";
import { AiContextSection } from "~/components/settings/ai-context-section";
import { AiSection } from "~/components/settings/ai-section";
import { ApiKeysSection } from "~/components/settings/api-keys-section";
import { MemorySection } from "~/components/settings/memory-section";
import { WebhooksSection } from "~/components/settings/webhooks-section";
import { Button } from "~/components/ui/button";
import { DeleteSection } from "~/components/ui/delete-section";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { allows } from "~/server/authz";
import { getSiteOriginFn } from "~/server/functions/account";
import { getAiStatusFn } from "~/server/functions/ai";
import { getMemoryFn } from "~/server/functions/memory";
import {
  addProjectLanguageFn,
  deleteProjectFn,
  getProjectFn,
  removeProjectLanguageFn,
  renameProjectFn,
} from "~/server/functions/projects";

const appRoute = getRouteApi("/_app");
const projectRoute = getRouteApi("/_app/p/$slug");

export const Route = createFileRoute("/_app/p/$slug/settings")({
  loader: async ({ params }) => {
    const { slug } = params;
    const { access } = await getProjectFn({ data: { slug } });
    const [ai, memory, origin] = await Promise.all([
      getAiStatusFn(),
      allows(access, "manage") ? getMemoryFn({ data: { slug } }) : null,
      getSiteOriginFn(),
    ]);
    return { ai, memory, origin };
  },
  component: ProjectSettings,
});

function ProjectSettings() {
  const t = useText();
  const { project, access, canDelete } = projectRoute.useLoaderData();
  const canManage = allows(access, "manage");
  const isOwner = appRoute.useRouteContext().app.active?.role === "owner";
  const { ai, memory, origin } = Route.useLoaderData();
  const router = useRouter();
  const navigate = useNavigate();
  const slug = project.slug;

  const rename = useSubmit(async (form: HTMLFormElement) => {
    await renameProjectFn({ data: { slug, name: String(new FormData(form).get("name")) } });
    await router.invalidate();
  });
  const add = useSubmit(async (form: HTMLFormElement) => {
    await addProjectLanguageFn({ data: { slug, lang: String(new FormData(form).get("lang")) } });
    form.reset();
    await router.invalidate();
  });
  const remove = useSubmit(async (lang: string) => {
    await removeProjectLanguageFn({ data: { slug, lang } });
    await router.invalidate();
  });

  return (
    <>
      <section className="card" aria-labelledby="details-heading">
        <h2 id="details-heading">{t("settings.details")}</h2>
        {canManage ? (
          <form
            method="post"
            className="inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void rename.run(event.currentTarget);
            }}
          >
            <Field
              key={project.name}
              label={t("projects.name")}
              name="name"
              required
              maxLength={80}
              defaultValue={project.name}
            />
            <Button type="submit" disabled={rename.pending}>
              {rename.pending ? t("common.saving") : t("settings.saveName")}
            </Button>
          </form>
        ) : null}
        <FormError message={rename.error} />
        <dl className="facts">
          <dt>{t("projects.sourceLanguage")}</dt>
          <dd>
            <code>{project.sourceLang}</code>
          </dd>
          <dt>{t("projects.fileFormat")}</dt>
          <dd>{t(`fileFormat.${project.fileFormat}`)}</dd>
        </dl>
      </section>

      <section className="card" aria-labelledby="languages-heading">
        <h2 id="languages-heading">{t("projects.targetLanguages")}</h2>
        {project.languages.length === 0 ? (
          <p className="muted">{t("settings.noLanguage")}</p>
        ) : (
          <table className="rows">
            <thead>
              <tr>
                <th scope="col">{t("common.language")}</th>
                {canManage ? <th scope="col">{t("common.actions")}</th> : null}
              </tr>
            </thead>
            <tbody>
              {project.languages.map((lang) => (
                <tr key={lang}>
                  <th scope="row">
                    <code>{lang}</code>
                  </th>
                  {canManage ? (
                    <td>
                      <Button
                        variant="danger"
                        aria-label={t("team.removeNamed", { name: lang })}
                        disabled={remove.pending}
                        onClick={() => void remove.run(lang)}
                      >
                        {t("common.remove")}
                      </Button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <FormError message={remove.error} />
        {canManage ? (
          <>
            <form
              method="post"
              className="inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                void add.run(event.currentTarget);
              }}
            >
              <Field
                label={t("settings.languageCode")}
                name="lang"
                required
                placeholder={t("settings.languageExample")}
                maxLength={35}
              />
              <Button type="submit" variant="primary" disabled={add.pending}>
                {add.pending ? t("common.adding") : t("settings.addLanguage")}
              </Button>
            </form>
            <FormError message={add.error} />
            <p className="field-hint">{t("settings.removingLanguage")}</p>
          </>
        ) : null}
      </section>

      <AiSection status={ai} project={project} maySetUp={canManage} isOwner={isOwner} />
      <AgentsSection origin={origin} project={project} maySetUp={allows(access, "edit")} />
      {memory === null ? null : (
        <>
          <AiContextSection project={project} context={memory.context} />
          <MemorySection project={project} files={memory.files} />
        </>
      )}
      {canManage ? (
        <>
          <ApiKeysSection slug={slug} />
          <WebhooksSection slug={slug} />
        </>
      ) : null}
      {canDelete ? (
        <DeleteSection
          title={t("settings.delete.title")}
          explanation={t("settings.delete.about")}
          proof={{
            label: t("settings.delete.proof"),
            hint: t("common.typeToConfirm", { name: project.name }),
          }}
          onDelete={async (name) => {
            await deleteProjectFn({ data: { slug, name } });
            await navigate({ to: "/" });
            await router.invalidate();
          }}
        />
      ) : null}
    </>
  );
}
