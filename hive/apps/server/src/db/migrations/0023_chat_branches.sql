CREATE TABLE `chat_branches` (
	`id` text PRIMARY KEY NOT NULL,
	`chat_id` text NOT NULL,
	`anchor` text NOT NULL,
	`messages` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `chat_branches_chat` ON `chat_branches` (`chat_id`,`anchor`);