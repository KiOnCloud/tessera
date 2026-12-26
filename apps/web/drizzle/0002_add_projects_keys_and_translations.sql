CREATE TABLE `project` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`source_lang` text NOT NULL,
	`file_format` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_workspace_slug_idx` ON `project` (`workspace_id`,`slug`);--> statement-breakpoint
CREATE TABLE `project_language` (
	`project_id` text NOT NULL,
	`lang` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`project_id`, `lang`),
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `string_key` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`source_text` text NOT NULL,
	`context` text,
	`max_length` integer,
	`source_hash` text NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `string_key_project_name_idx` ON `string_key` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `translation` (
	`key_id` text NOT NULL,
	`lang` text NOT NULL,
	`text` text NOT NULL,
	`status` text NOT NULL,
	`origin` text NOT NULL,
	`stale` integer DEFAULT false NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`key_id`, `lang`),
	FOREIGN KEY (`key_id`) REFERENCES `string_key`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `translation_event` (
	`id` text PRIMARY KEY NOT NULL,
	`key_id` text NOT NULL,
	`lang` text NOT NULL,
	`text` text NOT NULL,
	`status` text NOT NULL,
	`origin` text NOT NULL,
	`actor_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`key_id`) REFERENCES `string_key`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `translation_event_key_lang_idx` ON `translation_event` (`key_id`,`lang`);