CREATE TABLE `creator_kit_versions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`kitId` int NOT NULL,
	`workspaceId` int NOT NULL,
	`versionNumber` int NOT NULL,
	`requestKey` varchar(80) NOT NULL,
	`status` enum('generating','ready','retry_needed') NOT NULL DEFAULT 'generating',
	`profileSnapshot` text NOT NULL,
	`hook` text,
	`script` text,
	`filmingGuidance` text,
	`caption` text,
	`errorCode` varchar(80),
	`generationToken` varchar(36),
	`leaseExpiresAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `creator_kit_versions_id` PRIMARY KEY(`id`),
	CONSTRAINT `creator_kit_version_idx` UNIQUE(`kitId`,`versionNumber`),
	CONSTRAINT `creator_kit_request_idx` UNIQUE(`workspaceId`,`requestKey`)
);
--> statement-breakpoint
CREATE TABLE `creator_kits` (
	`id` int AUTO_INCREMENT NOT NULL,
	`workspaceId` int NOT NULL,
	`userId` int NOT NULL,
	`source` enum('calendar','alternative') NOT NULL,
	`sourceKey` varchar(80) NOT NULL,
	`calendarIdeaId` int,
	`title` varchar(300) NOT NULL,
	`objective` varchar(100) NOT NULL,
	`format` enum('short_video_kit') NOT NULL,
	`brief` text NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `creator_kits_id` PRIMARY KEY(`id`),
	CONSTRAINT `creator_kit_source_idx` UNIQUE(`workspaceId`,`sourceKey`),
	CONSTRAINT `creator_kit_workspace_pair_idx` UNIQUE(`id`,`workspaceId`)
);
--> statement-breakpoint
ALTER TABLE `creator_kit_versions` ADD CONSTRAINT `creator_version_kit_workspace_fk` FOREIGN KEY (`kitId`,`workspaceId`) REFERENCES `creator_kits`(`id`,`workspaceId`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `creator_kits` ADD CONSTRAINT `creator_kit_workspace_fk` FOREIGN KEY (`workspaceId`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `creator_kits` ADD CONSTRAINT `creator_kit_user_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `creator_kits` ADD CONSTRAINT `creator_kit_idea_fk` FOREIGN KEY (`calendarIdeaId`) REFERENCES `creator_calendar_ideas`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `creator_kit_version_owner_idx` ON `creator_kit_versions` (`workspaceId`,`kitId`,`status`);--> statement-breakpoint
CREATE INDEX `creator_kit_owner_idx` ON `creator_kits` (`workspaceId`,`userId`,`id`);
