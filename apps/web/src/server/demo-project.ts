import type { Db } from "./platform";
import { createProject, type Project } from "./repo/projects";
import { approveTranslation, createKey, saveTranslation, updateSource } from "./repo/strings";

type DemoTile =
  | { state: "approved"; text: string }
  | { state: "review"; text: string; origin: "human" | "ai" }
  | { state: "stale"; text: string; writtenFor: string };

type DemoKey = {
  name: string;
  sourceText: string;
  context: string;
  maxLength?: number;
  tiles: Record<string, DemoTile>;
};

const approved = (text: string): DemoTile => ({ state: "approved", text });
const aiDraft = (text: string): DemoTile => ({ state: "review", text, origin: "ai" });
const humanDraft = (text: string): DemoTile => ({ state: "review", text, origin: "human" });

export const DEMO_PROJECT = {
  name: "Kopi mobile",
  sourceLang: "en",
  fileFormat: "json-flat",
  languages: ["vi", "ja", "de", "es"],
} as const;

export const DEMO_KEYS: readonly DemoKey[] = [
  {
    name: "order.ready_note",
    sourceText: "Your order is ready for pickup at {store}.",
    context: "Push notification body",
    tiles: {
      vi: aiDraft("Đơn của bạn đã sẵn sàng để nhận tại quầy ở {store}."),
      de: approved("Deine Bestellung liegt in {store} zur Abholung bereit."),
    },
  },
  {
    name: "checkout.pay",
    sourceText: "Pay {amount}",
    context: "Primary button on checkout · max 24 characters",
    maxLength: 24,
    tiles: {
      vi: approved("Thanh toán {amount}"),
      ja: approved("{amount}を支払う"),
      de: approved("{amount} bezahlen"),
      es: aiDraft("Pagar {amount}"),
    },
  },
  {
    name: "home.greeting",
    sourceText: "Good morning, {name}",
    context: "Home header before 11:00",
    tiles: {
      vi: approved("Chào buổi sáng, {name}"),
      ja: { state: "stale", text: "こんにちは、{name}さん", writtenFor: "Hello, {name}" },
      de: approved("Guten Morgen, {name}"),
      es: approved("Buenos días, {name}"),
    },
  },
  {
    name: "club.join_title",
    sourceText: "Join Kopi Club and get every tenth cup free",
    context: "Loyalty banner title",
    tiles: {
      vi: humanDraft("Tham gia Kopi Club và nhận miễn phí ly thứ mười"),
      de: aiDraft("Tritt dem Kopi Club bei und erhalte jede zehnte Tasse gratis"),
    },
  },
  {
    name: "cart.empty",
    sourceText: "Your cart is empty",
    context: "Empty state on the cart screen",
    tiles: {
      vi: approved("Giỏ hàng của bạn đang trống"),
      ja: approved("カートは空です"),
    },
  },
  {
    name: "order.cancel_confirm",
    sourceText: "Cancel this order? You won’t be charged.",
    context: "Confirm dialog body",
    tiles: {
      de: approved("Bestellung stornieren? Dir wird nichts berechnet."),
    },
  },
];

const approval = { allowed: true, blockingErrors: [] };

export async function seedDemoProject(
  db: Db,
  workspaceId: string,
  actorId: string | null,
  now: Date,
): Promise<Project> {
  const project = await createProject(db, { workspaceId, ...DEMO_PROJECT }, now);

  for (const demo of DEMO_KEYS) {
    const stale = Object.entries(demo.tiles).flatMap(([lang, tile]) =>
      tile.state === "stale" ? [{ lang, tile }] : [],
    );
    const firstSource = stale[0]?.tile.writtenFor ?? demo.sourceText;
    const key = await createKey(
      db,
      project,
      {
        name: demo.name,
        sourceText: firstSource,
        context: demo.context,
        maxLength: demo.maxLength ?? null,
      },
      actorId,
      now,
    );
    for (const { lang, tile } of stale) {
      await approveTranslation(
        db,
        project,
        { keyId: key.id, lang, text: tile.text },
        approval,
        actorId,
        now,
      );
    }
    if (firstSource !== demo.sourceText) {
      await updateSource(
        db,
        workspaceId,
        { keyId: key.id, sourceText: demo.sourceText },
        actorId,
        now,
      );
    }
    for (const [lang, tile] of Object.entries(demo.tiles)) {
      const at = { keyId: key.id, lang };
      if (tile.state === "approved") {
        await approveTranslation(db, project, { ...at, text: tile.text }, approval, actorId, now);
      }
      if (tile.state === "review") {
        await saveTranslation(
          db,
          project,
          { ...at, text: tile.text, origin: tile.origin },
          actorId,
          now,
        );
      }
    }
  }
  return project;
}
