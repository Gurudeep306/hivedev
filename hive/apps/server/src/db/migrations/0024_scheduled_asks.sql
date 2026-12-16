CREATE TABLE `scheduled_asks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`chat_id` text,
	`text` text NOT NULL,
	`every` text NOT NULL,
	`minute` integer NOT NULL,
	`weekday` integer,
	`source` text DEFAULT 'auto' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`next_at` integer NOT NULL,
	`last_at` integer,
	`last_ok` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `scheduled_asks_next` ON `scheduled_asks` (`enabled`,`next_at`);--> statement-breakpoint
CREATE INDEX `scheduled_asks_user` ON `scheduled_asks` (`user_id`);