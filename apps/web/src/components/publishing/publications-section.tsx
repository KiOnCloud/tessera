import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ApiPublication } from "@tessera/core/api";
import { holdsEveryLanguage } from "@tessera/core/formats/file-names";
import { useState } from "react";
import { LossList } from "~/components/files/loss-list";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import {
  createPublicationFn,
  deletePublicationFn,
  listPublicationsFn,
  moveToNewAddressFn,
  publishFn,
  updatePublicationFn,
} from "~/server/functions/publications";
import type { Project } from "~/server/repo/projects";
import { type PublicationDraft, PublicationForm } from "./publication-form";
import { VersionList, versionsKey } from "./version-list";

const LOOK_AGAIN_MS = 3000;

type Around = { project: Project; namespaces: readonly string[]; manages: boolean };

function State({ publication }: { publication: ApiPublication }) {
  const t = useText();
  const { moment } = useFormats();
  const { liveVersion, latestVersion, publishedAt, problem, waiting, automatic } = publication;
  const isPinned = liveVersion !== latestVersion;
  return (
    <>
      {publishedAt === null ? null : (
        <p className="muted">
          {t("publishing.live", { number: liveVersion, when: moment(new Date(publishedAt)) })}
          {" · "}
          {t("publishing.textCount", { count: publication.texts })}
        </p>
      )}
      {isPinned ? (
        <p role="status">{t("publishing.pinned", { number: liveVersion })}</p>
      ) : problem === null ? (
        <p role="status" className="muted">
          {waiting
            ? t(automatic ? "publishing.goingOut" : "publishing.waiting")
            : t("publishing.upToDate")}
        </p>
      ) : (
        <p role="status" className="webhook-failing">
          {problem === "empty"
            ? t("publishing.empty")
            : t("publishing.failed", { reason: problem })}
        </p>
      )}
    </>
  );
}

function PublicationItem({
  publication,
  project,
  namespaces,
  manages,
}: Around & { publication: ApiPublication }) {
  const t = useText();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<"nothing" | "edit" | "versions" | "address" | "delete">(
    "nothing",
  );
  const [copied, setCopied] = useState(false);
  const { slug } = project;
  const { id, url, files, leftOut } = publication;
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["publications", slug] });
    await queryClient.invalidateQueries({ queryKey: versionsKey(slug, id) });
  };
  const at = { data: { slug, id } };
  const act = useSubmit(async (run: () => Promise<unknown>) => {
    try {
      await run();
    } finally {
      await refresh();
    }
    setOpen("nothing");
  });
  const copy = useSubmit(async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
  });
  const toggle = (panel: "edit" | "versions") => setOpen(open === panel ? "nothing" : panel);

  return (
    <li className="webhook" aria-label={publication.name}>
      <h3>{publication.name}</h3>
      <p className="webhook-url">
        <code>{url}</code>
      </p>
      <State publication={publication} />
      {files.length === 0 ? null : (
        <details className="preview-list">
          <summary>{t("publishing.fileCount", { count: files.length })}</summary>
          <ul>
            {files.map((file) => (
              <li key={file.path}>
                <a href={file.url} target="_blank" rel="noreferrer">
                  {file.path}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      <LossList title={t("publishing.leftOut", { count: leftOut.total })} losses={leftOut} />
      <div className="key-reveal-actions">
        <Button
          variant="primary"
          disabled={act.pending}
          onClick={() => void act.run(() => publishFn(at))}
        >
          {t("publishing.publishNow")}
        </Button>
        <Button onClick={() => void copy.run()}>
          {copied ? t("common.copied") : t("publishing.copyAddress")}
        </Button>
        <Button aria-expanded={open === "versions"} onClick={() => toggle("versions")}>
          {t("publishing.versions")}
        </Button>
        {manages ? (
          <>
            <Button aria-expanded={open === "edit"} onClick={() => toggle("edit")}>
              {t("common.edit")}
            </Button>
            <Button onClick={() => setOpen("address")}>{t("publishing.newAddress")}</Button>
            <Button variant="danger" onClick={() => setOpen("delete")}>
              {t("common.delete")}
            </Button>
          </>
        ) : null}
      </div>
      <FormError message={act.error ?? copy.error} />
      {open === "address" || open === "delete" ? (
        <div className="key-reveal">
          <p>{t(open === "address" ? "publishing.newAddressAbout" : "publishing.deleteAbout")}</p>
          <div className="key-reveal-actions">
            <Button
              variant="danger"
              disabled={act.pending}
              onClick={() =>
                void act.run(() =>
                  open === "address" ? moveToNewAddressFn(at) : deletePublicationFn(at),
                )
              }
            >
              {t(open === "address" ? "publishing.changeAddress" : "publishing.deleteForGood")}
            </Button>
            <Button onClick={() => setOpen("nothing")}>{t("common.cancel")}</Button>
          </div>
        </div>
      ) : null}
      {open === "edit" ? (
        <PublicationForm
          start={publication}
          languages={[project.sourceLang, ...project.languages]}
          namespaces={namespaces}
          submit={t("common.save")}
          submitting={t("common.saving")}
          cancel={<Button onClick={() => setOpen("nothing")}>{t("common.cancel")}</Button>}
          onSubmit={async (draft) => {
            await updatePublicationFn({ data: { slug, id, ...draft } });
            await refresh();
            setOpen("nothing");
          }}
        />
      ) : null}
      {open === "versions" ? <VersionList slug={slug} id={id} onChange={refresh} /> : null}
    </li>
  );
}

export function PublicationsSection({ project, namespaces, manages }: Around) {
  const t = useText();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const { slug } = project;
  const queryKey = ["publications", slug];
  const publications = useQuery({
    queryKey,
    queryFn: () => listPublicationsFn({ data: { slug } }),
    refetchInterval: ({ state }) =>
      state.data?.some(({ waiting, automatic }) => waiting && automatic) ? LOOK_AGAIN_MS : false,
  });
  const start: PublicationDraft = {
    name: "",
    format: holdsEveryLanguage(project.fileFormat) ? "json-flat" : project.fileFormat,
    languages: null,
    namespaces: null,
    tags: null,
    onlyApproved: true,
    automatic: true,
  };

  return (
    <section className="card" aria-labelledby="publishing-heading">
      <h2 id="publishing-heading">{t("nav.publishing")}</h2>
      <p className="muted">{t("publishing.about")}</p>
      {publications.data?.length === 0 ? (
        <p>{t(manages ? "publishing.none" : "publishing.noneYet")}</p>
      ) : (
        <ul className="webhooks">
          {publications.data?.map((publication) => (
            <PublicationItem
              key={publication.id}
              publication={publication}
              project={project}
              namespaces={namespaces}
              manages={manages}
            />
          ))}
        </ul>
      )}
      <FormError message={publications.error?.message ?? null} />
      {!manages ? null : adding ? (
        <PublicationForm
          start={start}
          languages={[project.sourceLang, ...project.languages]}
          namespaces={namespaces}
          submit={t("publishing.create")}
          submitting={t("publishing.creating")}
          cancel={<Button onClick={() => setAdding(false)}>{t("common.cancel")}</Button>}
          onSubmit={async (draft) => {
            await createPublicationFn({ data: { slug, ...draft } });
            await queryClient.invalidateQueries({ queryKey });
            setAdding(false);
          }}
        />
      ) : (
        <Button onClick={() => setAdding(true)}>{t("publishing.add")}</Button>
      )}
    </section>
  );
}
