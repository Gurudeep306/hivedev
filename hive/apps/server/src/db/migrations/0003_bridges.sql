CREATE TABLE `bridge_agents` (
	`bridge_id` text NOT NULL,
	`agent_id` text NOT NULL,
	`name` text NOT NULL,
	`version` text,
	`installed` integer DEFAULT false NOT NULL,
	`signed_in` text DEFAULT 'unknown' NOT NULL,
	`detail` text,
	`capabilities` text,
	`checked_at` integer NOT NULL,
	PRIMARY KEY(`bridge_id`, `agent_id`),
	FOREIGN KEY (`bridge_id`) REFERENCES `bridges`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `bridge_folders` (
	`bridge_id` text NOT NULL,
	`folder_id` text NOT NULL,
	`label` text NOT NULL,
	PRIMARY KEY(`bridge_id`, `folder_id`),
	FOREIGN KEY (`bridge_id`) REFERENCES `bridges`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `bridges` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`os` text NOT NULL,
	`version` text NOT NULL,
	`token_hash` text NOT NULL,
	`last_seen_at` integer,
	`revoked_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bridges_token_hash_unique` ON `bridges` (`token_hash`);--> statement-breakpoint
CREATE INDEX `bridge_user` ON `bridges` (`user_id`);--> statement-breakpoint
CREATE TABLE `exam_results` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`bridge_id` text,
	`agent_id` text NOT NULL,
	`version` text,
	`score` real NOT NULL,
	`passed` integer NOT NULL,
	`tasks` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bridge_id`) REFERENCES `bridges`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `exam_agent` ON `exam_results` (`user_id`,`agent_id`);