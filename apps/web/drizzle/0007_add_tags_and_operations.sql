CREATE TABLE `key_tag` (
	`key_id` text NOT NULL,
	`tag` text NOT NULL,
	`project_id` text NOT NULL,
	PRIMARY KEY(`key_id`, `tag`),
	FOREIGN KEY (`key_id`) REFERENCES `string_key`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `key_tag_key_folded_tag_idx` ON `key_tag` (`key_id`,lower("tag"));--> statement-breakpoint
CREATE INDEX `key_tag_project_tag_idx` ON `key_tag` (`project_id`,`tag`);--> statement-breakpoint
CREATE TABLE `operation` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`action` text NOT NULL,
	`actor_id` text,
	`created_at` integer NOT NULL,
	`undone_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `operation_project_created_idx` ON `operation` (`project_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `operation_item` (
	`operation_id` text NOT NULL,
	`key_id` text NOT NULL,
	`lang` text NOT NULL,
	`change` text NOT NULL,
	`undone_at` integer,
	PRIMARY KEY(`operation_id`, `key_id`, `lang`),
	FOREIGN KEY (`operation_id`) REFERENCES `operation`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`key_id`) REFERENCES `string_key`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `operation_item_key_idx` ON `operation_item` (`key_id`);