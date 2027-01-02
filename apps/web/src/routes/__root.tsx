import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, HeadContent, Outlet, ScriptOnce, Scripts } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { LocaleProvider, useText } from "~/hooks/use-text";
import type { Locale } from "~/i18n/text";
import { getLocale } from "~/server/functions/account";
import appCss from "~/styles/app.css?url";
import motionCss from "~/styles/motion.css?url";
import stringsCss from "~/styles/strings.css?url";
import tokensCss from "~/styles/tokens.css?url";
import { APPLY_THEME } from "~/theme-script";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Tessera" },
    ],
    links: [
      { rel: "icon", href: "/icon.svg", type: "image/svg+xml" },
      { rel: "stylesheet", href: tokensCss },
      { rel: "stylesheet", href: appCss },
      { rel: "stylesheet", href: motionCss },
      { rel: "stylesheet", href: stringsCss },
    ],
  }),
  loader: () => getLocale(),
  staleTime: Number.POSITIVE_INFINITY,
  component: RootComponent,
  notFoundComponent: PageNotFound,
});

const newQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });

function RootComponent() {
  const [queryClient] = useState(newQueryClient);
  const locale = Route.useLoaderData();
  return (
    <RootDocument locale={locale}>
      <LocaleProvider locale={locale}>
        <QueryClientProvider client={queryClient}>
          <Outlet />
        </QueryClientProvider>
      </LocaleProvider>
    </RootDocument>
  );
}

function PageNotFound() {
  const t = useText();
  return <p>{t("common.notFound")}</p>;
}

function RootDocument({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <ScriptOnce>{APPLY_THEME}</ScriptOnce>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
