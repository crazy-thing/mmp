CREATE TABLE `release_sources` (
	`release_id` text PRIMARY KEY NOT NULL,
	`files` text NOT NULL,
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE cascade
);
