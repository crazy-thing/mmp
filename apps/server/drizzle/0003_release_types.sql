ALTER TABLE `releases` ADD `release_type` text DEFAULT 'minor' NOT NULL;
--> statement-breakpoint
ALTER TABLE `releases` ADD `title` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `releases` ADD `description` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `releases` ADD `primary_color` text;
--> statement-breakpoint
ALTER TABLE `releases` ADD `secondary_color` text;
--> statement-breakpoint
ALTER TABLE `releases` ADD `image` text;
