CREATE TABLE `build_checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`build_id` text NOT NULL,
	`task_id` text,
	`message` text NOT NULL,
	`by` text NOT NULL,
	`by_key` text,
	`files` text NOT NULL,
	`stat` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`build_id`) REFERENCES `builds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `build_cp_build` ON `build_checkpoints` (`build_id`,`at`);--> statement-breakpoint
CREATE TABLE `build_files` (
	`build_id` text NOT NULL,
	`path` text NOT NULL,
	`content` text NOT NULL,
	`by` text NOT NULL,
	`by_key` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`build_id`, `path`),
	FOREIGN KEY (`build_id`) REFERENCES `builds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `build_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`build_id` text NOT NULL,
	`task_id` text,
	`role` text NOT NULL,
	`text` text NOT NULL,
	`meta` text,
	`at` integer NOT NULL,
	FOREIGN KEY (`build_id`) REFERENCES `builds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `build_msgs_build` ON `build_messages` (`build_id`,`at`);--> statement-breakpoint
CREATE TABLE `build_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`build_id` text NOT NULL,
	`title` text NOT NULL,
	`branch` text NOT NULL,
	`state` text NOT NULL,
	`base_id` text,
	`pr_url` text,
	`created_at` integer NOT NULL,
	`closed_at` integer,
	FOREIGN KEY (`build_id`) REFERENCES `builds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `build_tasks_build` ON `build_tasks` (`build_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `builds` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`source` text NOT NULL,
	`repo` text,
	`installation_id` integer,
	`default_branch` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `builds_user` ON `builds` (`user_id`,`updated_at`);