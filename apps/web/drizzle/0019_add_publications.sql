CREATE TABLE `publication` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`address` text NOT NULL,
	`name` text NOT NULL,
	`format` text NOT NULL,
	`languages` text,
	`namespaces` text,
	`tags` text,
	`only_approved` integer DEFAULT true NOT NULL,
	`automatic` integer DEFAULT true NOT NULL,
	`changes` integer DEFAULT 1 NOT NULL,
	`changes_published` integer DEFAULT 0 NOT NULL,
	`latest_version` integer DEFAULT 0 NOT NULL,
	`live_version` integer DEFAULT 0 NOT NULL,
	`held_until` integer,
	`checked_at` integer,
	`problem` text,
	`left_out` integer DEFAULT 0 NOT NULL,
	`left_out_sample` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `publication_address_unique` ON `publication` (`address`);--> statement-breakpoint
CREATE INDEX `publication_project_idx` ON `publication` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `publication_checked_idx` ON `publication` (`checked_at`);--> statement-breakpoint
CREATE TABLE `publication_file` (
	`publication_id` text NOT NULL,
	`hash` text NOT NULL,
	`sent_at` integer NOT NULL,
	PRIMARY KEY(`publication_id`, `hash`),
	FOREIGN KEY (`publication_id`) REFERENCES `publication`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `publication_version` (
	`publication_id` text NOT NULL,
	`number` integer NOT NULL,
	`format` text NOT NULL,
	`files` text NOT NULL,
	`texts` integer NOT NULL,
	`bytes` integer NOT NULL,
	`changed_files` text NOT NULL,
	`created_at` integer NOT NULL,
	`published_by` text NOT NULL,
	`actor_id` text,
	PRIMARY KEY(`publication_id`, `number`),
	FOREIGN KEY (`publication_id`) REFERENCES `publication`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
ALTER TABLE `translation_event` ADD `stale` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `translation_event` SET `stale` = 1 WHERE `status` = 'review' AND EXISTS (
	SELECT 1 FROM `translation` WHERE `translation`.`key_id` = `translation_event`.`key_id`
		AND `translation`.`lang` = `translation_event`.`lang`
		AND `translation`.`text` = `translation_event`.`text`
		AND `translation`.`stale` = 1
);
