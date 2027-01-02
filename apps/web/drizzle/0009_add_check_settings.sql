CREATE TABLE `ignored_finding` (
	`key_id` text NOT NULL,
	`lang` text NOT NULL,
	`check_id` text NOT NULL,
	`detail` text NOT NULL,
	`ignored_by` text,
	`ignored_at` integer NOT NULL,
	PRIMARY KEY(`key_id`, `lang`, `check_id`, `detail`),
	FOREIGN KEY (`key_id`) REFERENCES `string_key`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ignored_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
ALTER TABLE `project` ADD `checks` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `project_language` ADD `checks` text DEFAULT '{}' NOT NULL;