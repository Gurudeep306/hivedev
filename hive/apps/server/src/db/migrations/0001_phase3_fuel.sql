CREATE TABLE `fuel_alerts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`meter` text NOT NULL,
	`threshold` integer NOT NULL,
	`period` text NOT NULL,
	`at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`read_at` integer,
	FOREIGN KEY (`entry_id`) REFERENCES `keyring_entries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alert_once` ON `fuel_alerts` (`entry_id`,`meter`,`threshold`,`period`);--> statement-breakpoint
CREATE INDEX `alert_user` ON `fuel_alerts` (`user_id`,`at`);--> statement-breakpoint
CREATE TABLE `fuel_readings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`entry_id` text NOT NULL,
	`user_id` text NOT NULL,
	`at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`meter` text NOT NULL,
	`label` text NOT NULL,
	`used` real NOT NULL,
	`limit` real,
	`unit` text NOT NULL,
	`resets_at` integer,
	`exact` integer NOT NULL,
	`source` text NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `keyring_entries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `fuel_entry_meter` ON `fuel_readings` (`entry_id`,`meter`,`at`);--> statement-breakpoint
CREATE INDEX `fuel_user` ON `fuel_readings` (`user_id`,`at`);--> statement-breakpoint
CREATE TABLE `keyring_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`label` text NOT NULL,
	`vault_item_id` text,
	`base_url` text,
	`plan` text,
	`position` integer DEFAULT 0 NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`monthly_cap_usd` real,
	`daily_request_cap` integer,
	`allow_paid_models` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'unknown' NOT NULL,
	`status_detail` text,
	`checked_at` integer,
	`expires_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`vault_item_id`) REFERENCES `vault_items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `keyring_user` ON `keyring_entries` (`user_id`,`position`);--> statement-breakpoint
CREATE TABLE `ledger` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`user_id` text NOT NULL,
	`entry_id` text,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`purpose` text NOT NULL,
	`project_id` text,
	`run_id` text,
	`tokens_in` integer DEFAULT 0 NOT NULL,
	`tokens_out` integer DEFAULT 0 NOT NULL,
	`tokens_cached` integer DEFAULT 0 NOT NULL,
	`cost_usd` real,
	`cost_estimated` integer DEFAULT false NOT NULL,
	`status` text NOT NULL,
	`http_status` integer,
	`latency_ms` integer,
	`note` text
);
--> statement-breakpoint
CREATE INDEX `ledger_user_at` ON `ledger` (`user_id`,`at`);--> statement-breakpoint
CREATE INDEX `ledger_entry_at` ON `ledger` (`entry_id`,`at`);--> statement-breakpoint
ALTER TABLE `users` ADD `time_zone` text;