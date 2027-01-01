CREATE TABLE `job` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`run_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`lease_until` integer,
	`failed_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `job_due_idx` ON `job` (`failed_at`,`run_at`);--> statement-breakpoint
ALTER TABLE `project` ADD `deleted_at` integer;--> statement-breakpoint
ALTER TABLE `user` ADD `locale` text;--> statement-breakpoint
CREATE INDEX `string_key_trash_idx` ON `string_key` (`deleted_at`) WHERE "string_key"."deleted_at" is not null;