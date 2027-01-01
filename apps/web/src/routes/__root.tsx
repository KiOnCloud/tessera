import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, HeadContent, Outlet, ScriptOnce, Scripts } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { APPLY_THEME } from "~/hooks/use-theme";
import appCss from "~/styles/app.css?url";
import motionCss from "~/styles/motion.css?url";
import stringsCss from "~/styles/strings.css?url";
import tokensCss from "~/styles/tokens.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Tessera" },
    ],
    links: [
      { rel: "stylesheet", href: tokensCss },
      { rel: "stylesheet", href: appCss },
      { rel: "stylesheet", href: motionCss },
      { rel: "stylesheet", href: stringsCss },
    ],
  }),
  component: RootComponent,
});

const newQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });

function RootComponent() {
  const [queryClient] = useState(newQueryClient);
  return (
    <RootDocument>
      <QueryClientProvider client={queryClient}>
        <Outlet />
      </QueryClientProvider>
    </RootDocument>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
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
