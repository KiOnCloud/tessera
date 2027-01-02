import { NOTIFICATION_KINDS } from "@tessera/core/comments";
import type { FormatId } from "@tessera/core/formats/types";
import type { FileLoss } from "@tessera/core/formats/write-languages";
import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import { PICTURE_TYPES } from "@tessera/core/picture";
import type { CheckId, CheckSettings, Mistake } from "@tessera/core/qa/index";
import { ORIGINS, type Origin } from "@tessera/core/status";
import type { WebhookEventType } from "@tessera/core/webhooks";
import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { AI_VENDORS } from "../ai-vendors";
import { type Access, type KeyScope, PERMISSIONS } from "../authz";
import type { Totals } from "../repo/guide-emails";

export type CountCursor = { projectId: string; namespace: string; name: string };
export const WITHIN_PLAN = "within_plan";

const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });

export const appMeta = sqliteTable("app_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
});

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  locale: text("locale"),
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    activeOrganizationId: text("active_workspace_id"),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const loginCode = sqliteTable(
  "login_code",
  {
    requestHash: text("request_hash").primaryKey(),
    email: text("email").notNull(),
    codeHash: text("code_hash").notNull(),
    name: text("name"),
    network: text("network"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: timestamp("created_at").notNull(),
    sentAt: timestamp("sent_at"),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
  },
  (table) => [
    index("login_code_email_idx").on(table.email, table.createdAt),
    index("login_code_network_idx").on(table.network, table.createdAt),
    index("login_code_created_at_idx").on(table.createdAt),
  ],
);

export const attempt = sqliteTable(
  "attempt",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull(),
    endsAt: timestamp("ends_at").notNull(),
  },
  (table) => [index("attempt_ends_at_idx").on(table.endsAt)],
);

export const workspace = sqliteTable("workspace", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  createdAt: timestamp("created_at").notNull(),
  metadata: text("metadata"),
  aiVendorsAllowed: integer("ai_vendors_allowed", { mode: "boolean" }).notNull().default(false),
});

export const member = sqliteTable(
  "member",
  {
    id: text("id").primaryKey(),
    organizationId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("translator"),
    createdAt: timestamp("created_at").notNull(),
    onlyChosenProjects: integer("only_chosen_projects", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (table) => [
    index("member_workspace_id_idx").on(table.organizationId),
    index("member_user_id_idx").on(table.userId),
  ],
);

export const invitation = sqliteTable(
  "invitation",
  {
    id: text("id").primaryKey(),
    organizationId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("invitation_workspace_id_idx").on(table.organizationId),
    index("invitation_email_idx").on(table.email),
  ],
);

export const memberLanguage = sqliteTable(
  "member_language",
  {
    memberId: text("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
  },
  (table) => [primaryKey({ columns: [table.memberId, table.lang] })],
);

export const inviteLink = sqliteTable("invite_link", {
  invitationId: text("invitation_id")
    .primaryKey()
    .references(() => invitation.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  languages: text("languages", { mode: "json" }).$type<string[]>().notNull(),
  projects: text("projects", { mode: "json" }).$type<Record<string, Access>>(),
});

export const project = sqliteTable(
  "project",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    sourceLang: text("source_lang").notNull(),
    fileFormat: text("file_format").notNull(),
    createdAt: timestamp("created_at").notNull(),
    layoutBeforeNamespaces: text("layout"),
    about: text("about"),
    memoryFill: integer("memory_fill", { mode: "boolean" }).notNull().default(true),
    sharesMemory: integer("shares_memory", { mode: "boolean" }).notNull().default(false),
    checks: text("checks", { mode: "json" }).$type<CheckSettings>().notNull().default({}),
    deletedAt: timestamp("deleted_at"),
    autoDraft: integer("auto_draft", { mode: "boolean" }).notNull().default(false),
    showsScreensToAi: integer("shows_screens_to_ai", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [uniqueIndex("project_workspace_slug_idx").on(table.workspaceId, table.slug)],
);

export const projectLanguage = sqliteTable(
  "project_language",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
    position: integer("position").notNull(),
    note: text("note"),
    checks: text("checks", { mode: "json" }).$type<CheckSettings>().notNull().default({}),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.lang] })],
);

export const projectAccess = sqliteTable(
  "project_access",
  {
    memberId: text("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    permission: text("permission", { enum: PERMISSIONS }).notNull(),
    languages: text("languages", { mode: "json" }).$type<string[]>(),
  },
  (table) => [
    primaryKey({ columns: [table.memberId, table.projectId] }),
    index("project_access_project_idx").on(table.projectId),
  ],
);

export const memoryEntry = sqliteTable(
  "memory_entry",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
    sourceHash: text("source_hash").notNull(),
    sourceText: text("source_text").notNull(),
    text: text("text").notNull(),
    fileName: text("file_name").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.lang, table.sourceHash] })],
);

export const stringKey = sqliteTable(
  "string_key",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sourceText: text("source_text").notNull(),
    context: text("context"),
    maxLength: integer("max_length"),
    sourceHash: text("source_hash").notNull(),
    deletedAt: timestamp("deleted_at"),
    position: integer("position"),
    meta: text("meta"),
    namespace: text("namespace").notNull().default(DEFAULT_NAMESPACE),
  },
  (table) => [
    uniqueIndex("string_key_project_namespace_name_idx").on(
      table.projectId,
      table.namespace,
      table.name,
    ),
    index("string_key_project_order_idx").on(table.projectId, table.name),
    index("string_key_source_hash_idx").on(table.sourceHash),
    index("string_key_trash_idx").on(table.deletedAt).where(sql`${table.deletedAt} is not null`),
  ],
);

export const fileLayout = sqliteTable(
  "file_layout",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    namespace: text("namespace").notNull(),
    format: text("format").notNull(),
    layout: text("layout").notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.namespace] })],
);

export const keyTag = sqliteTable(
  "key_tag",
  {
    keyId: text("key_id")
      .notNull()
      .references(() => stringKey.id, { onDelete: "cascade" }),
    tag: text("tag").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.keyId, table.tag] }),
    uniqueIndex("key_tag_key_folded_tag_idx").on(table.keyId, sql`lower(${table.tag})`),
    index("key_tag_project_tag_idx").on(table.projectId, table.tag),
  ],
);

export type StoredTile = {
  text: string;
  status: "review" | "approved";
  origin: Origin;
  stale: boolean;
  updatedBy: string | null;
  updatedAt: number;
};

export type OperationChange =
  | { kind: "tile"; before: StoredTile | null; after: StoredTile | null }
  | { kind: "deleted"; at: number }
  | { kind: "tags"; added: string[]; removed: string[] }
  | { kind: "moved"; from: string; to: string; position: number | null };

export const operation = sqliteTable(
  "operation",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    actorId: text("actor_id"),
    createdAt: timestamp("created_at").notNull(),
    undoneAt: timestamp("undone_at"),
  },
  (table) => [index("operation_project_created_idx").on(table.projectId, table.createdAt)],
);

export const operationItem = sqliteTable(
  "operation_item",
  {
    operationId: text("operation_id")
      .notNull()
      .references(() => operation.id, { onDelete: "cascade" }),
    keyId: text("key_id")
      .notNull()
      .references(() => stringKey.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
    change: text("change", { mode: "json" }).$type<OperationChange>().notNull(),
    undoneAt: timestamp("undone_at"),
  },
  (table) => [
    primaryKey({ columns: [table.operationId, table.keyId, table.lang] }),
    index("operation_item_key_idx").on(table.keyId),
  ],
);

export const translation = sqliteTable(
  "translation",
  {
    keyId: text("key_id")
      .notNull()
      .references(() => stringKey.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
    text: text("text").notNull(),
    status: text("status", { enum: ["review", "approved"] }).notNull(),
    origin: text("origin", { enum: ORIGINS }).notNull(),
    stale: integer("stale", { mode: "boolean" }).notNull().default(false),
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at").notNull(),
    previousSourceText: text("previous_source_text"),
  },
  (table) => [primaryKey({ columns: [table.keyId, table.lang] })],
);

export const ignoredFinding = sqliteTable(
  "ignored_finding",
  {
    keyId: text("key_id")
      .notNull()
      .references(() => stringKey.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
    check: text("check_id").$type<CheckId>().notNull(),
    detail: text("detail").notNull(),
    ignoredBy: text("ignored_by").references(() => user.id, { onDelete: "set null" }),
    ignoredAt: timestamp("ignored_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.keyId, table.lang, table.check, table.detail] })],
);

export const reading = sqliteTable(
  "reading",
  {
    keyId: text("key_id")
      .notNull()
      .references(() => stringKey.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
    text: text("text").notNull(),
    mistakes: text("mistakes", { mode: "json" }).$type<Mistake[]>().notNull(),
    readAt: timestamp("read_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.keyId, table.lang] })],
);

export const rejectedDraft = sqliteTable(
  "rejected_draft",
  {
    keyId: text("key_id")
      .notNull()
      .references(() => stringKey.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
    sourceHash: text("source_hash").notNull(),
    rejectedAt: timestamp("rejected_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.keyId, table.lang] })],
);

export const screenshot = sqliteTable(
  "screenshot",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    keyId: text("key_id").references(() => stringKey.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    contentType: text("content_type", { enum: PICTURE_TYPES }).notNull(),
    size: integer("size").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull(),
    description: text("description"),
    describedFor: text("described_for"),
    attempts: integer("attempts").notNull().default(0),
  },
  (table) => [
    index("screenshot_key_idx").on(table.keyId, table.createdAt),
    index("screenshot_project_idx").on(table.projectId),
  ],
);

export const translationEvent = sqliteTable(
  "translation_event",
  {
    id: text("id").primaryKey(),
    keyId: text("key_id")
      .notNull()
      .references(() => stringKey.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
    text: text("text").notNull(),
    status: text("status", { enum: ["review", "approved"] }).notNull(),
    origin: text("origin", { enum: ORIGINS }).notNull(),
    actorId: text("actor_id"),
    createdAt: timestamp("created_at").notNull(),
    stale: integer("stale", { mode: "boolean" }).notNull().default(false),
    model: text("model"),
  },
  (table) => [index("translation_event_key_lang_idx").on(table.keyId, table.lang)],
);

export const comment = sqliteTable(
  "comment",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    keyId: text("key_id")
      .notNull()
      .references(() => stringKey.id, { onDelete: "cascade" }),
    lang: text("lang"),
    threadId: text("thread_id").references((): AnySQLiteColumn => comment.id, {
      onDelete: "cascade",
    }),
    text: text("text").notNull(),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    authorKey: text("author_key"),
    createdAt: timestamp("created_at").notNull(),
    editedAt: timestamp("edited_at"),
    closedAt: timestamp("closed_at"),
    closedById: text("closed_by_id").references(() => user.id, { onDelete: "set null" }),
    closedByKey: text("closed_by_key"),
  },
  (table) => [
    index("comment_key_idx").on(table.keyId, table.createdAt),
    index("comment_project_idx").on(table.projectId, table.createdAt),
    index("comment_thread_idx").on(table.threadId, table.createdAt),
  ],
);

export const notification = sqliteTable(
  "notification",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    commentId: text("comment_id")
      .notNull()
      .references(() => comment.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: NOTIFICATION_KINDS }).notNull(),
    createdAt: timestamp("created_at").notNull(),
    readAt: timestamp("read_at"),
    emailAt: timestamp("email_at"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.commentId] }),
    index("notification_user_idx").on(table.userId, table.createdAt),
    index("notification_comment_idx").on(table.commentId),
    index("notification_created_idx").on(table.createdAt),
  ],
);

export const notificationSetting = sqliteTable("notification_setting", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  emailMentions: integer("email_mentions", { mode: "boolean" }).notNull().default(true),
  emailAnswers: integer("email_answers", { mode: "boolean" }).notNull().default(true),
  emailGuide: integer("email_guide", { mode: "boolean" }).notNull().default(true),
});

export const guideStep = sqliteTable(
  "guide_step",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    step: text("step", { enum: ["start-sent", "texts-seen", "language-sent"] }).notNull(),
    reachedAt: timestamp("reached_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.step] })],
);

export const summaryEmail = sqliteTable("summary_email", {
  day: text("day").primaryKey(),
  totals: text("totals", { mode: "json" }).$type<Totals>(),
});

export const notificationMute = sqliteTable(
  "notification_mute",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.projectId] }),
    index("notification_mute_project_idx").on(table.projectId),
  ],
);

export const aiUsage = sqliteTable(
  "ai_usage",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    cells: integer("cells").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.month] })],
);

export const aiModelUsage = sqliteTable(
  "ai_model_usage",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    vendor: text("vendor", { enum: AI_VENDORS }).notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.month, table.vendor, table.model] })],
);

export const apiKey = sqliteTable(
  "api_key",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull().unique(),
    createdAt: timestamp("created_at").notNull(),
    lastUsedAt: timestamp("last_used_at"),
    revokedAt: timestamp("revoked_at"),
    scopes: text("scopes", { mode: "json" })
      .$type<KeyScope[]>()
      .notNull()
      .default(["read", "write"]),
    createdBy: text("created_by"),
  },
  (table) => [
    index("api_key_project_id_idx").on(table.projectId),
    index("api_key_prefix_idx").on(table.prefix),
  ],
);

export const apiKeyUsage = sqliteTable(
  "api_key_usage",
  {
    keyId: text("key_id")
      .notNull()
      .references(() => apiKey.id, { onDelete: "cascade" }),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.keyId, table.windowStart] })],
);

export const glossaryTerm = sqliteTable(
  "glossary_term",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    term: text("term").notNull(),
    kind: text("kind", { enum: ["keep", "translate"] }).notNull(),
    caseSensitive: integer("case_sensitive", { mode: "boolean" }).notNull().default(false),
    note: text("note"),
  },
  (table) => [uniqueIndex("glossary_term_project_term_idx").on(table.projectId, table.term)],
);

export const glossaryTranslation = sqliteTable(
  "glossary_translation",
  {
    termId: text("term_id")
      .notNull()
      .references(() => glossaryTerm.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
    text: text("text").notNull(),
  },
  (table) => [primaryKey({ columns: [table.termId, table.lang] })],
);

export const job = sqliteTable(
  "job",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    payload: text("payload", { mode: "json" }).$type<Record<string, string>>().notNull(),
    runAt: timestamp("run_at").notNull(),
    attempts: integer("attempts").notNull().default(0),
    leaseUntil: timestamp("lease_until"),
    failedAt: timestamp("failed_at"),
    createdAt: timestamp("created_at").notNull(),
  },
  (table) => [index("job_due_idx").on(table.failedAt, table.runAt)],
);

export const DELIVERY_PROBLEMS = [
  "refused",
  "timeout",
  "unreachable",
  "private-address",
  "lost-secret",
  "switched-off",
] as const;
export type DeliveryProblem = (typeof DELIVERY_PROBLEMS)[number];

export const webhook = sqliteTable(
  "webhook",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    events: text("events", { mode: "json" }).$type<WebhookEventType[]>().notNull(),
    sealedSecret: text("sealed_secret").notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    failures: integer("failures").notNull().default(0),
    heldUntil: timestamp("held_until"),
    createdAt: timestamp("created_at").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [index("webhook_project_idx").on(table.projectId)],
);

export const projectSite = sqliteTable(
  "project_site",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    origin: text("origin").notNull(),
    createdAt: timestamp("created_at").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.origin] })],
);

export const webhookDelivery = sqliteTable(
  "webhook_delivery",
  {
    id: text("id").primaryKey(),
    webhookId: text("webhook_id")
      .notNull()
      .references(() => webhook.id, { onDelete: "cascade" }),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    body: text("body").notNull(),
    attempts: integer("attempts").notNull().default(0),
    responseStatus: integer("response_status"),
    problem: text("problem", { enum: DELIVERY_PROBLEMS }),
    createdAt: timestamp("created_at").notNull(),
    attemptedAt: timestamp("attempted_at"),
    deliveredAt: timestamp("delivered_at"),
    gaveUpAt: timestamp("gave_up_at"),
  },
  (table) => [
    index("webhook_delivery_webhook_idx").on(table.webhookId, table.createdAt),
    index("webhook_delivery_event_idx").on(table.eventId),
    index("webhook_delivery_created_idx").on(table.createdAt),
  ],
);

export type PublishedFile = {
  path: string;
  lang: string;
  namespace: string;
  hash: string;
  size: number;
};

export const publication = sqliteTable(
  "publication",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    address: text("address").notNull().unique(),
    name: text("name").notNull(),
    format: text("format").$type<FormatId>().notNull(),
    languages: text("languages", { mode: "json" }).$type<string[]>(),
    namespaces: text("namespaces", { mode: "json" }).$type<string[]>(),
    tags: text("tags"),
    onlyApproved: integer("only_approved", { mode: "boolean" }).notNull().default(true),
    automatic: integer("automatic", { mode: "boolean" }).notNull().default(true),
    changes: integer("changes").notNull().default(1),
    changesPublished: integer("changes_published").notNull().default(0),
    latestVersion: integer("latest_version").notNull().default(0),
    liveVersion: integer("live_version").notNull().default(0),
    heldUntil: timestamp("held_until"),
    checkedAt: timestamp("checked_at"),
    problem: text("problem"),
    leftOut: integer("left_out").notNull().default(0),
    leftOutSample: text("left_out_sample", { mode: "json" })
      .$type<FileLoss[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [
    index("publication_project_idx").on(table.projectId, table.createdAt),
    index("publication_checked_idx").on(table.checkedAt),
  ],
);

export const publicationVersion = sqliteTable(
  "publication_version",
  {
    publicationId: text("publication_id")
      .notNull()
      .references(() => publication.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    format: text("format").$type<FormatId>().notNull(),
    files: text("files", { mode: "json" }).$type<PublishedFile[]>().notNull(),
    texts: integer("texts").notNull(),
    bytes: integer("bytes").notNull(),
    changedFiles: text("changed_files", { mode: "json" }).$type<string[]>().notNull(),
    createdAt: timestamp("created_at").notNull(),
    by: text("published_by", { enum: ["person", "api", "automatic"] }).notNull(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [primaryKey({ columns: [table.publicationId, table.number] })],
);

export const publicationFile = sqliteTable(
  "publication_file",
  {
    publicationId: text("publication_id")
      .notNull()
      .references(() => publication.id, { onDelete: "cascade" }),
    hash: text("hash").notNull(),
    sentAt: timestamp("sent_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.publicationId, table.hash] })],
);

export const connectedClient = sqliteTable(
  "connected_client",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["registered", "document"] }).notNull(),
    name: text("name").notNull(),
    redirectUris: text("redirect_uris", { mode: "json" }).$type<string[]>().notNull(),
    secretHash: text("secret_hash"),
    checkedAt: timestamp("checked_at").notNull(),
    lastUsedAt: timestamp("last_used_at").notNull(),
  },
  (table) => [index("connected_client_last_used_at_idx").on(table.lastUsedAt)],
);

export const connectionRequest = sqliteTable(
  "connection_request",
  {
    idHash: text("id_hash").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => connectedClient.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    scopes: text("scopes", { mode: "json" }).$type<KeyScope[]>().notNull(),
    state: text("state"),
    codeChallenge: text("code_challenge").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (table) => [index("connection_request_expires_at_idx").on(table.expiresAt)],
);

export const connection = sqliteTable(
  "connection",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    clientId: text("client_id").references(() => connectedClient.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    scopes: text("scopes", { mode: "json" }).$type<KeyScope[]>().notNull(),
    createdAt: timestamp("created_at").notNull(),
    lastUsedAt: timestamp("last_used_at"),
  },
  (table) => [
    index("connection_user_idx").on(table.userId),
    index("connection_client_idx").on(table.clientId),
  ],
);

export const CONNECTION_TOKEN_KINDS = ["code", "access", "refresh", "command"] as const;
export type ConnectionTokenKind = (typeof CONNECTION_TOKEN_KINDS)[number];

export const connectionToken = sqliteTable(
  "connection_token",
  {
    hash: text("hash").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connection.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: CONNECTION_TOKEN_KINDS }).notNull(),
    redirectUri: text("redirect_uri"),
    codeChallenge: text("code_challenge"),
    expiresAt: timestamp("expires_at").notNull(),
    spentAt: timestamp("spent_at"),
    spentBy: text("spent_by"),
  },
  (table) => [
    index("connection_token_connection_idx").on(table.connectionId),
    index("connection_token_expires_at_idx").on(table.expiresAt),
  ],
);

export const deviceLogin = sqliteTable(
  "device_login",
  {
    deviceHash: text("device_hash").primaryKey(),
    userCode: text("user_code").notNull().unique(),
    name: text("name").notNull(),
    scopes: text("scopes", { mode: "json" }).$type<KeyScope[]>().notNull(),
    status: text("status", { enum: ["pending", "approved", "denied"] })
      .notNull()
      .default("pending"),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (table) => [index("device_login_expires_at_idx").on(table.expiresAt)],
);

export const workspacePlan = sqliteTable(
  "workspace_plan",
  {
    workspaceId: text("workspace_id")
      .primaryKey()
      .references(() => workspace.id, { onDelete: "cascade" }),
    planId: text("plan_id").notNull(),
    wordLimit: integer("word_limit"),
    creditLimit: integer("credit_limit"),
    seatLimit: integer("seat_limit"),
    words: integer("words").notNull().default(0),
    countedAt: timestamp("counted_at"),
    countCursor: text("count_cursor", { mode: "json" }).$type<CountCursor>(),
    creditsLeft: integer("credits_left").notNull().default(0),
    refused: integer("refused").notNull().default(0),
    subscriptionId: text("subscription_id"),
    subscriptionStatus: text("subscription_status"),
    productId: text("product_id"),
    nextProductId: text("next_product_id"),
    buyerId: text("buyer_id"),
    periodEndsAt: timestamp("period_ends_at"),
    endsWithPeriod: integer("ends_with_period", { mode: "boolean" }).notNull().default(false),
    readAt: timestamp("read_at"),
  },
  (table) => [check(WITHIN_PLAN, sql`${table.refused} = 0`)],
);

export const wordCount = sqliteTable(
  "word_count",
  {
    keyId: text("key_id")
      .notNull()
      .references(() => stringKey.id, { onDelete: "cascade" }),
    lang: text("lang").notNull(),
    words: integer("words").notNull(),
    counted: integer("counted").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.keyId, table.lang] })],
);

export const creditGrant = sqliteTable(
  "credit_grant",
  {
    orderId: text("order_id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    credits: integer("credits").notNull(),
    refunded: integer("refunded").notNull().default(0),
    createdAt: timestamp("created_at").notNull(),
  },
  (table) => [index("credit_grant_workspace_idx").on(table.workspaceId)],
);

export const billingEvent = sqliteTable(
  "billing_event",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    receivedAt: timestamp("received_at").notNull(),
  },
  (table) => [index("billing_event_received_at_idx").on(table.receivedAt)],
);
