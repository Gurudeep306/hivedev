ALTER TABLE `bridge_plans` ADD `limits` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `bridge_plans` ADD `limits_at` integer;