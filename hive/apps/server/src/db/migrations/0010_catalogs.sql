CREATE TABLE `catalogs` (
	`id` text PRIMARY KEY NOT NULL,
	`data` text,
	`count` integer DEFAULT 0 NOT NULL,
	`added` text,
	`fetched_at` integer,
	`checked_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`error` text
);
--> statement-breakpoint
CREATE TABLE `extensions` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`title` text NOT NULL,
	`version` text NOT NULL,
	`spec` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`vault_item_id` text,
	`added_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `extensions_name_unique` ON `extensions` (`name`);