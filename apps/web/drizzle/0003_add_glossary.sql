CREATE TABLE `glossary_term` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`term` text NOT NULL,
	`kind` text NOT NULL,
	`case_sensitive` integer DEFAULT false NOT NULL,
	`note` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `glossary_term_project_term_idx` ON `glossary_term` (`project_id`,`term`);--> statement-breakpoint
CREATE TABLE `glossary_translation` (
	`term_id` text NOT NULL,
	`lang` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`term_id`, `lang`),
	FOREIGN KEY (`term_id`) REFERENCES `glossary_term`(`id`) ON UPDATE no action ON DELETE cascade
);
