CREATE TABLE `attempt` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`ends_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `attempt_ends_at_idx` ON `attempt` (`ends_at`);--> statement-breakpoint
CREATE TABLE `login_code` (
	`request_hash` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`code_hash` text NOT NULL,
	`name` text,
	`network` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`sent_at` integer,
	`expires_at` integer NOT NULL,
	`used_at` integer
);
--> statement-breakpoint
CREATE INDEX `login_code_email_idx` ON `login_code` (`email`,`created_at`);--> statement-breakpoint
CREATE INDEX `login_code_network_idx` ON `login_code` (`network`,`created_at`);--> statement-breakpoint
CREATE INDEX `login_code_created_at_idx` ON `login_code` (`created_at`);