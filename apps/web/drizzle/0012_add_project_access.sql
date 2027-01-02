CREATE TABLE `project_access` (
	`member_id` text NOT NULL,
	`project_id` text NOT NULL,
	`permission` text NOT NULL,
	`languages` text,
	PRIMARY KEY(`member_id`, `project_id`),
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `project_access_project_idx` ON `project_access` (`project_id`);--> statement-breakpoint
ALTER TABLE `api_key` ADD `scopes` text DEFAULT '["read","write"]' NOT NULL;--> statement-breakpoint
ALTER TABLE `api_key` ADD `created_by` text;--> statement-breakpoint
ALTER TABLE `invite_link` ADD `projects` text;--> statement-breakpoint
ALTER TABLE `member` ADD `only_chosen_projects` integer DEFAULT false NOT NULL;