import { redirect } from "@tanstack/react-router";
import { getAppContext } from "~/server/functions/account";

export const NEVER_FRAMED = {
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

export async function requireSignedIn({ location }: { location: { href: string } }) {
  const app = await getAppContext();
  if (app === null) throw redirect({ to: "/sign-in", search: { next: location.href } });
  return { app };
}
