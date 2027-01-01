import { and, eq, gte, ne, sql } from "drizzle-orm";
import { isLocale, type Locale } from "~/i18n/text";
import { guideStep, notificationSetting, summaryEmail } from "../db/schema";
import type { Db } from "../platform";

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const NEW_FOR_MS = 14 * DAY_MS;
const CAME_BACK_MS = 12 * HOUR_MS;

export type GuideKind = "start" | "language";
export type Newcomer = {
  id: string;
  email: string;
  locale: Locale;
  kind: GuideKind;
  slug: string | null;
  texts: number;
};

const OWN_PROJECTS = sql`select p.id from project p
  join member mine on mine.workspace_id = p.workspace_id where mine.user_id = u.id`;
const HAS_TEXTS = sql`exists (select 1 from string_key k where k.project_id in (${OWN_PROJECTS}))`;
const HAS_TRANSLATION = sql`exists (select 1 from string_key k
  join translation_event e on e.key_id = k.id where k.project_id in (${OWN_PROJECTS}))`;
const IS_GUIDED_BY_OTHERS = sql`exists (select 1 from member mine where mine.user_id = u.id
  and (mine.role <> 'owner' or exists (select 1 from member other
    where other.workspace_id = mine.workspace_id and other.created_at < mine.created_at)))`;

const isNewAt = (at: number) => sql`u.created_at > ${at - NEW_FOR_MS}`;
const reached = (step: (typeof guideStep.$inferInsert)["step"]) =>
  sql`exists (select 1 from guide_step g where g.user_id = u.id and g.step = ${step})`;

export async function noteFirstTexts(db: Db, now: Date): Promise<void> {
  const at = now.getTime();
  await db.run(sql`insert into guide_step (user_id, step, reached_at)
    select u.id, 'texts-seen', ${at} from "user" u
    where ${isNewAt(at)} and not ${reached("texts-seen")} and ${HAS_TEXTS}
    on conflict do nothing`);
}

export async function listNewcomersToGuide(db: Db, now: Date, limit: number): Promise<Newcomer[]> {
  const at = now.getTime();
  const dayAgo = at - DAY_MS;
  const rows = await db.all<{
    id: string;
    email: string;
    locale: string | null;
    kind: GuideKind;
    slug: string | null;
    texts: number;
  }>(sql`
    with newcomer as (
      select u.id, u.email, u.locale, u.created_at, case
        when ${HAS_TEXTS} then case when exists (select 1 from guide_step g
          where g.user_id = u.id and g.step = 'texts-seen' and g.reached_at <= ${dayAgo})
          then 'language' end
        when exists (select 1 from project p where p.id in (${OWN_PROJECTS})
          and p.created_at > ${dayAgo}) then null
        when not ${reached("start-sent")} and not ${reached("texts-seen")} then 'start'
      end as kind
      from "user" u left join notification_setting s on s.user_id = u.id
      where u.email_verified = 1 and ${isNewAt(at)} and u.created_at <= ${dayAgo}
        and coalesce(s.email_guide, 1) = 1
        and not ${reached("language-sent")}
        and not exists (select 1 from guide_step g where g.user_id = u.id
          and g.step = 'start-sent' and g.reached_at > ${dayAgo})
        and not ${IS_GUIDED_BY_OTHERS} and not ${HAS_TRANSLATION}
    )
    select u.id, u.email, u.locale, u.kind,
      (select p.slug from project p where p.id in (${OWN_PROJECTS}) order by (select count(*)
        from string_key k where k.project_id = p.id and k.deleted_at is null) desc,
        p.created_at desc limit 1) as slug,
      (select count(*) from string_key k where k.project_id in (${OWN_PROJECTS})
        and k.deleted_at is null) as texts
    from newcomer u where u.kind is not null order by u.created_at, u.id limit ${limit}`);
  return rows.map(({ locale, ...row }) => ({ ...row, locale: isLocale(locale) ? locale : "en" }));
}

export async function claimGuideEmail(
  db: Db,
  { id, kind }: Pick<Newcomer, "id" | "kind">,
  now: Date,
): Promise<boolean> {
  const claimed = await db
    .insert(guideStep)
    .values({ userId: id, step: `${kind}-sent`, reachedAt: now })
    .onConflictDoNothing()
    .returning({ step: guideStep.step });
  return claimed.length > 0;
}

export async function saveWantsGuide(db: Db, userId: string, emailGuide: boolean): Promise<void> {
  await db
    .insert(notificationSetting)
    .values({ userId, emailGuide })
    .onConflictDoUpdate({ target: notificationSetting.userId, set: { emailGuide } });
}

export async function readWantsGuide(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ wants: notificationSetting.emailGuide })
    .from(notificationSetting)
    .where(eq(notificationSetting.userId, userId));
  return row?.wants ?? true;
}

export const SUMMARY_STEPS = ["people", "project", "texts", "translation", "returned"] as const;
export type Totals = Record<(typeof SUMMARY_STEPS)[number], number>;
export type Summary = {
  totals: Totals;
  before: Totals | null;
  newPeople: { email: string; texts: number }[];
  guidesSent: number;
};

const PEOPLE_NAMED = 20;

export async function claimSummary(db: Db, day: string): Promise<boolean> {
  const claimed = await db
    .insert(summaryEmail)
    .values({ day })
    .onConflictDoNothing()
    .returning({ day: summaryEmail.day });
  return claimed.length > 0;
}

export async function giveBackSummary(db: Db, day: string): Promise<void> {
  await db.delete(summaryEmail).where(eq(summaryEmail.day, day));
}

export async function makeSummary(db: Db, day: string, now: Date): Promise<Summary> {
  const since = new Date(now.getTime() - DAY_MS);
  const [[totals], [last], newPeople, [guides]] = await Promise.all([
    db.all<Totals>(sql`select count(*) as people,
        coalesce(sum(exists (${OWN_PROJECTS})), 0) as project,
        coalesce(sum(${HAS_TEXTS}), 0) as texts,
        coalesce(sum(${HAS_TRANSLATION}), 0) as translation,
        coalesce(sum(exists (select 1 from session s where s.user_id = u.id
          and s.updated_at >= u.created_at + ${CAME_BACK_MS})), 0) as returned
      from "user" u`),
    db
      .select({ totals: summaryEmail.totals })
      .from(summaryEmail)
      .where(sql`${summaryEmail.day} < ${day} and ${summaryEmail.totals} is not null`)
      .orderBy(sql`${summaryEmail.day} desc`)
      .limit(1),
    db.all<{ email: string; texts: number }>(sql`select u.email, (select count(*) from string_key k
          where k.project_id in (${OWN_PROJECTS}) and k.deleted_at is null) as texts
      from "user" u left join notification_setting s on s.user_id = u.id
      where u.created_at > ${since.getTime()} and u.email_verified = 1
        and coalesce(s.email_guide, 1) = 1 and not ${IS_GUIDED_BY_OTHERS}
      order by texts desc, u.created_at limit ${PEOPLE_NAMED}`),
    db
      .select({ sent: sql<number>`count(*)` })
      .from(guideStep)
      .where(and(ne(guideStep.step, "texts-seen"), gte(guideStep.reachedAt, since))),
  ]);
  const counted = totals ?? { people: 0, project: 0, texts: 0, translation: 0, returned: 0 };
  await db.update(summaryEmail).set({ totals: counted }).where(eq(summaryEmail.day, day));
  return {
    totals: counted,
    before: last?.totals ?? null,
    newPeople,
    guidesSent: guides?.sent ?? 0,
  };
}
