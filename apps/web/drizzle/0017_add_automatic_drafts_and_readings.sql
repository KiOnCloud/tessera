CREATE TABLE `reading` (
	`key_id` text NOT NULL,
	`lang` text NOT NULL,
	`text` text NOT NULL,
	`mistakes` text NOT NULL,
	`read_at` integer NOT NULL,
	PRIMARY KEY(`key_id`, `lang`),
	FOREIGN KEY (`key_id`) REFERENCES `string_key`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `rejected_draft` (
	`key_id` text NOT NULL,
	`lang` text NOT NULL,
	`source_hash` text NOT NULL,
	`rejected_at` integer NOT NULL,
	PRIMARY KEY(`key_id`, `lang`),
	FOREIGN KEY (`key_id`) REFERENCES `string_key`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `project` ADD `auto_draft` integer DEFAULT false NOT NULL;