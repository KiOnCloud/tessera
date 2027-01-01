CREATE TABLE `guide_step` (
	`user_id` text NOT NULL,
	`step` text NOT NULL,
	`reached_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `step`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `summary_email` (
	`day` text PRIMARY KEY NOT NULL,
	`totals` text
);
--> statement-breakpoint
ALTER TABLE `notification_setting` ADD `email_guide` integer DEFAULT true NOT NULL;