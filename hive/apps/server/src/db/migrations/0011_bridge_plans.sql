CREATE TABLE `bridge_plans` (
	`bridge_id` text NOT NULL,
	`account_id` text NOT NULL,
	`cli` text NOT NULL,
	`label` text NOT NULL,
	`version` text,
	`installed` integer DEFAULT false NOT NULL,
	`signed_in` text DEFAULT 'unknown' NOT NULL,
	`detail` text,
	`checked_at` integer NOT NULL,
	PRIMARY KEY(`bridge_id`, `account_id`),
	FOREIGN KEY (`bridge_id`) REFERENCES `bridges`(`id`) ON UPDATE no action ON DELETE cascade
);
