import { createFileRoute } from "@tanstack/react-router";
import { networkOf } from "~/server/client-network";
import { publicRoute } from "~/server/guard";
import { preflight, serveLive } from "~/server/live";
import { platform } from "~/server/platform";

const WHY = "apps read published texts here without a key; the address itself cannot be guessed";

const serve = ({ request }: { request: Request }) =>
  serveLive(request, {
    ...platform,
    network: networkOf(request.headers, platform.env.clientAddressHeader),
  });

export const Route = createFileRoute("/live/$address/$")({
  server: {
    handlers: {
      GET: publicRoute(WHY, serve),
      HEAD: publicRoute(WHY, serve),
      OPTIONS: publicRoute(WHY, async () => preflight()),
    },
  },
});
