CREATE TABLE `billing_event` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`received_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `billing_event_received_at_idx` ON `billing_event` (`received_at`);--> statement-breakpoint
CREATE TABLE `credit_grant` (
	`order_id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`credits` integer NOT NULL,
	`refunded` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `credit_grant_workspace_idx` ON `credit_grant` (`workspace_id`);--> statement-breakpoint
CREATE TABLE `word_count` (
	`key_id` text NOT NULL,
	`lang` text NOT NULL,
	`words` integer NOT NULL,
	`counted` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`key_id`, `lang`),
	FOREIGN KEY (`key_id`) REFERENCES `string_key`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `workspace_plan` (
	`workspace_id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`word_limit` integer,
	`credit_limit` integer,
	`seat_limit` integer,
	`words` integer DEFAULT 0 NOT NULL,
	`counted_at` integer,
	`count_cursor` text,
	`credits_left` integer DEFAULT 0 NOT NULL,
	`refused` integer DEFAULT 0 NOT NULL,
	`subscription_id` text,
	`subscription_status` text,
	`product_id` text,
	`next_product_id` text,
	`buyer_id` text,
	`period_ends_at` integer,
	`ends_with_period` integer DEFAULT false NOT NULL,
	`read_at` integer,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "within_plan" CHECK("workspace_plan"."refused" = 0)
);
