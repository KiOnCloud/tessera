CREATE TABLE `memory_entry` (
	`project_id` text NOT NULL,
	`lang` text NOT NULL,
	`source_hash` text NOT NULL,
	`source_text` text NOT NULL,
	`text` text NOT NULL,
	`file_name` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`project_id`, `lang`, `source_hash`),
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `project` ADD `about` text;--> statement-breakpoint
ALTER TABLE `project` ADD `memory_fill` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `project` ADD `shares_memory` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `project_language` ADD `note` text;--> statement-breakpoint
ALTER TABLE `translation` ADD `previous_source_text` text;--> statement-breakpoint
CREATE INDEX `string_key_source_hash_idx` ON `string_key` (`source_hash`);