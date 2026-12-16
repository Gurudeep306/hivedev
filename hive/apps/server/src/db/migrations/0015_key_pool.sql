CREATE TABLE `key_shares` (
	`entry_id` text NOT NULL,
	`team_id` text NOT NULL,
	`shared_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	PRIMARY KEY(`entry_id`, `team_id`),
	FOREIGN KEY (`entry_id`) REFERENCES `keyring_entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`shared_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `key_shares_team` ON `key_shares` (`team_id`);--> statement-breakpoint
ALTER TABLE `ledger` ADD `by_user_id` text;