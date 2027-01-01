CREATE TABLE `screenshot` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key_id` text,
	`name` text NOT NULL,
	`content_type` text NOT NULL,
	`size` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`added_by` text,
	`created_at` integer NOT NULL,
	`description` text,
	`described_for` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`key_id`) REFERENCES `string_key`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`added_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `screenshot_key_idx` ON `screenshot` (`key_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `screenshot_project_idx` ON `screenshot` (`project_id`);--> statement-breakpoint
ALTER TABLE `project` ADD `shows_screens_to_ai` integer DEFAULT false NOT NULL;