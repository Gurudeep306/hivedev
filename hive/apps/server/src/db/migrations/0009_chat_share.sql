ALTER TABLE `chats` ADD `folder` text;--> statement-breakpoint
ALTER TABLE `chats` ADD `share_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `chats_share_token_unique` ON `chats` (`share_token`);