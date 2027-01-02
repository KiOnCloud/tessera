CREATE TABLE `comment` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key_id` text NOT NULL,
	`lang` text,
	`thread_id` text,
	`text` text NOT NULL,
	`author_id` text,
	`author_key` text,
	`created_at` integer NOT NULL,
	`edited_at` integer,
	`closed_at` integer,
	`closed_by_id` text,
	`closed_by_key` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`key_id`) REFERENCES `string_key`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`thread_id`) REFERENCES `comment`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`closed_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `comment_key_idx` ON `comment` (`key_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `comment_project_idx` ON `comment` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `comment_thread_idx` ON `comment` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `notification` (
	`user_id` text NOT NULL,
	`comment_id` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` integer NOT NULL,
	`read_at` integer,
	`email_at` integer,
	PRIMARY KEY(`user_id`, `comment_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`comment_id`) REFERENCES `comment`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notification_user_idx` ON `notification` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notification_comment_idx` ON `notification` (`comment_id`);--> statement-breakpoint
CREATE INDEX `notification_created_idx` ON `notification` (`created_at`);--> statement-breakpoint
CREATE TABLE `notification_mute` (
	`user_id` text NOT NULL,
	`project_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `project_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notification_mute_project_idx` ON `notification_mute` (`project_id`);--> statement-breakpoint
CREATE TABLE `notification_setting` (
	`user_id` text PRIMARY KEY NOT NULL,
	`email_mentions` integer DEFAULT true NOT NULL,
	`email_answers` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
