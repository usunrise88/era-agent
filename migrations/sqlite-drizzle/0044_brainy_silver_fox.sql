PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_agent_knowledge_base` (
	`agent_id` text NOT NULL,
	`knowledge_base_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`agent_id`, `knowledge_base_id`),
	FOREIGN KEY (`agent_id`) REFERENCES `agent`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_agent_knowledge_base`("agent_id", "knowledge_base_id", "created_at", "updated_at") SELECT "agent_id", "knowledge_base_id", "created_at", "updated_at" FROM `agent_knowledge_base`;--> statement-breakpoint
DROP TABLE `agent_knowledge_base`;--> statement-breakpoint
ALTER TABLE `__new_agent_knowledge_base` RENAME TO `agent_knowledge_base`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_assistant_knowledge_base` (
	`assistant_id` text NOT NULL,
	`knowledge_base_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`assistant_id`, `knowledge_base_id`),
	FOREIGN KEY (`assistant_id`) REFERENCES `assistant`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_assistant_knowledge_base`("assistant_id", "knowledge_base_id", "created_at", "updated_at") SELECT "assistant_id", "knowledge_base_id", "created_at", "updated_at" FROM `assistant_knowledge_base`;--> statement-breakpoint
DROP TABLE `assistant_knowledge_base`;--> statement-breakpoint
ALTER TABLE `__new_assistant_knowledge_base` RENAME TO `assistant_knowledge_base`;