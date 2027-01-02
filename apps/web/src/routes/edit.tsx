import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { BrandMark } from "~/components/app/brand-mark";
import { NEVER_FRAMED, requireSignedIn } from "~/components/connect/page-rules";
import { PageEditor } from "~/components/on-page/page-editor";
import { languageToEdit, type PageRequest } from "~/components/on-page/page-request";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { usePageRequests, useSettledPress } from "~/hooks/use-page-requests";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { allows } from "~/server/authz";
import { letWebsiteInFn, readPressedFn } from "~/server/functions/on-page";

export const Route = createFileRoute("/edit")({
  headers: () => NEVER_FRAMED,
  beforeLoad: requireSignedIn,
  component: EditPage,
});

type Asked = { number: number; request: PageRequest; lang: string | null };

function LetIn({ request, onLetIn }: { request: PageRequest; onLetIn: () => Promise<unknown> }) {
  const t = useText();
  const { run, pending, error } = useSubmit(async () => {
    await letWebsiteInFn({ data: { address: request.address, website: request.website } });
    await onLetIn();
  });
  const press = useSettledPress(() => void run());
  return (
    <>
      <p>{t("onPage.letInAbout")}</p>
      <Button variant="primary" disabled={pending} onClick={press}>
        {t("onPage.letIn", { website: request.website })}
      </Button>
      <FormError message={error} />
    </>
  );
}

function Asking({
  asked: { number, request, lang },
  typed,
  onType,
  onLanguage,
  tell,
}: {
  asked: Asked;
  typed: { at: string; text: string } | null;
  onType: (typed: { at: string; text: string } | null) => void;
  onLanguage: (lang: string) => void;
  tell: ReturnType<typeof usePageRequests>["tell"];
}) {
  const t = useText();
  const { address, website, strings } = request;
  const pressed = useQuery({
    queryKey: ["on-page", number],
    queryFn: () => readPressedFn({ data: { address, website, names: strings } }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  if (pressed.isError) return <FormError message={pressed.error.message} />;
  if (pressed.data === undefined || pressed.isPlaceholderData) {
    return <p className="muted">{t("common.loading")}</p>;
  }
  const page = pressed.data;
  const editing = lang ?? languageToEdit(request.languages, page.project);
  return (
    <>
      <p className="muted">{t("onPage.from", { project: page.project.name, website })}</p>
      {page.isListed ? (
        <PageEditor
          key={number}
          request={request}
          page={page}
          lang={editing}
          typed={typed}
          onType={onType}
          onLanguage={onLanguage}
          onSaved={async ({ row, text, isShown }) => {
            if (isShown) {
              tell(website, { namespace: row.namespace, key: row.name, language: editing, text });
            }
            onType(null);
            await pressed.refetch();
          }}
        />
      ) : (
        <>
          <p role="alert">{t("onPage.notListed", { website, project: page.project.name })}</p>
          {allows(page.access, "manage") ? (
            <LetIn request={request} onLetIn={() => pressed.refetch()} />
          ) : (
            <p>{t("onPage.askManager")}</p>
          )}
        </>
      )}
    </>
  );
}

function EditPage() {
  const t = useText();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [next, setNext] = useState<Asked | null>(null);
  const [typed, setTyped] = useState<{ at: string; text: string } | null>(null);
  const show = (to: Asked) => {
    setAsked(to);
    setNext(null);
    setTyped(null);
  };
  const { isAlone, tell } = usePageRequests((request) => {
    const to = { number: (next ?? asked)?.number ?? 0, request, lang: null };
    to.number += 1;
    if (typed === null) show(to);
    else setNext(to);
  });

  return (
    <main className="on-page">
      <h1>
        <BrandMark />
        {t("onPage.title")}
      </h1>
      {asked === null ? <p>{t(isAlone ? "onPage.alone" : "onPage.waiting")}</p> : null}
      {next === null ? null : (
        <div className="key-reveal" role="alertdialog" aria-label={t("onPage.unsaved")}>
          <p>{t("onPage.unsaved")}</p>
          <div className="key-reveal-actions">
            <Button variant="danger" onClick={() => show(next)}>
              {t("onPage.drop")}
            </Button>
            <Button onClick={() => setNext(null)}>{t("onPage.keep")}</Button>
          </div>
        </div>
      )}
      {asked === null ? null : (
        <Asking
          asked={asked}
          typed={typed}
          onType={setTyped}
          onLanguage={(lang) => setAsked({ ...asked, lang })}
          tell={tell}
        />
      )}
    </main>
  );
}
