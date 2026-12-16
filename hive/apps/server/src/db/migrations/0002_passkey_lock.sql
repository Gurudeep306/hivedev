CREATE TABLE `lock_keys` (
	`passkey_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`salt` blob NOT NULL,
	`wrapped` blob NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`passkey_id`) REFERENCES `passkeys`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lock_user` ON `lock_keys` (`user_id`);--> statement-breakpoint
ALTER TABLE `vault_items` ADD `locked` integer DEFAULT false NOT NULL;