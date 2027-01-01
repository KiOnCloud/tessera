CREATE TABLE `file_layout` (
	`project_id` text NOT NULL,
	`namespace` text NOT NULL,
	`format` text NOT NULL,
	`layout` text NOT NULL,
	PRIMARY KEY(`project_id`, `namespace`),
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
DROP INDEX `string_key_project_name_idx`;--> statement-breakpoint
ALTER TABLE `string_key` ADD `namespace` text DEFAULT 'default' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `string_key_project_namespace_name_idx` ON `string_key` (`project_id`,`namespace`,`name`);--> statement-breakpoint
CREATE INDEX `string_key_project_order_idx` ON `string_key` (`project_id`,`name`);--> statement-breakpoint
INSERT INTO `file_layout` (`project_id`, `namespace`, `format`, `layout`) SELECT `id`, 'default', `file_format`, `layout` FROM `project` WHERE `layout` IS NOT NULL;
