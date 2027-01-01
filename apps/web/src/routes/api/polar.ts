import { createFileRoute } from "@tanstack/react-router";
import { receivePolarEvent } from "~/server/billing/receive";
import { publicRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/polar")({
  server: {
    handlers: {
      POST: publicRoute(
        "Polar tells that a subscription or an order changed, and proves it with a signature",
        ({ request }) => receivePolarEvent(request, platform.db, platform.env.billing),
        "billing",
      ),
    },
  },
});
