CREATE TABLE `extension_approvals` (
	`install_id` text NOT NULL,
	`user_id` text NOT NULL,
	`server` text NOT NULL,
	`hash` text NOT NULL,
	`tools` text NOT NULL,
	`approved_at` integer,
	`changed_at` integer,
	`seen_hash` text,
	PRIMARY KEY(`install_id`, `user_id`, `server`),
	FOREIGN KEY (`install_id`) REFERENCES `extension_installs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `extension_blocks` (
	`kind` text NOT NULL,
	`ref` text NOT NULL,
	`reason` text,
	`blocked_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	PRIMARY KEY(`kind`, `ref`)
);
--> statement-breakpoint
CREATE TABLE `extension_installs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`kind` text NOT NULL,
	`ref` text NOT NULL,
	`title` text NOT NULL,
	`version` text NOT NULL,
	`spec` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`auto_update` integer DEFAULT true NOT NULL,
	`update_to` text,
	`created_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ext_installs_user` ON `extension_installs` (`user_id`);--> statement-breakpoint
CREATE INDEX `ext_installs_ref` ON `extension_installs` (`kind`,`ref`);