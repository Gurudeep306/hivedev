CREATE TABLE `scout_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`target_id` text NOT NULL,
	`link` text NOT NULL,
	`undone_at` integer,
	`at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scout_actions_user_at` ON `scout_actions` (`user_id`,`at`);