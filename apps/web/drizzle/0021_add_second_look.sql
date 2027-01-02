CREATE TABLE `ai_model_usage` (
	`workspace_id` text NOT NULL,
	`month` text NOT NULL,
	`vendor` text NOT NULL,
	`model` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`workspace_id`, `month`, `vendor`, `model`),
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `translation_event` ADD `model` text;--> statement-breakpoint
ALTER TABLE `workspace` ADD `ai_vendors_allowed` integer DEFAULT false NOT NULL;