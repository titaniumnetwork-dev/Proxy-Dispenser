CREATE TABLE `link_checks` (
	`link` text PRIMARY KEY NOT NULL,
	`blocked` text DEFAULT (json_array()) NOT NULL,
	`unblocked` text DEFAULT (json_array()) NOT NULL,
	`unknown` text DEFAULT (json_array()) NOT NULL,
	`categories` text DEFAULT (json_object()) NOT NULL,
	`checked_at` integer,
	`attempted_at` integer NOT NULL
);
