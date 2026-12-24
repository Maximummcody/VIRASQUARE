CREATE TABLE `creator_calendar_ideas` (
	`id` int AUTO_INCREMENT NOT NULL,
	`planWeekId` int NOT NULL,
	`workspaceId` int NOT NULL,
	`slotNumber` int NOT NULL,
	`creationDate` varchar(10) NOT NULL,
	`title` varchar(300) NOT NULL,
	`objective` varchar(100),
	`format` enum('short_video_kit','carousel_kit') NOT NULL,
	`brief` text NOT NULL,
	`status` enum('planned','completed','dismissed') NOT NULL DEFAULT 'planned',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `creator_calendar_ideas_id` PRIMARY KEY(`id`),
	CONSTRAINT `creator_calendar_plan_slot_idx` UNIQUE(`planWeekId`,`slotNumber`)
);
--> statement-breakpoint
CREATE TABLE `creator_plan_weeks` (
	`id` int AUTO_INCREMENT NOT NULL,
	`workspaceId` int NOT NULL,
	`weekStart` varchar(10) NOT NULL,
		`status` enum('generating','ready','retry_needed') NOT NULL DEFAULT 'generating',
		`expectedItemCount` int NOT NULL,
		`errorCode` varchar(80),
		`generationToken` varchar(36),
		`leaseExpiresAt` timestamp,
		`createdAt` timestamp NOT NULL DEFAULT (now()),
		`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
		CONSTRAINT `creator_plan_weeks_id` PRIMARY KEY(`id`),
	CONSTRAINT `creator_plan_week_unique_idx` UNIQUE(`workspaceId`,`weekStart`)
);
--> statement-breakpoint
CREATE TABLE `creator_profiles` (
	`workspaceId` int NOT NULL,
	`onboardingStatus` enum('in_progress','completed') NOT NULL DEFAULT 'in_progress',
	`onboardingStep` int NOT NULL DEFAULT 0,
	`revision` int NOT NULL DEFAULT 0,
	`niche` varchar(240),
	`intendedAudience` text,
	`creatorGoal` varchar(500),
	`showUpModes` text,
	`preferredFormats` text,
	`creationDays` text,
	`weeklyContentGoal` int,
	`weeklyPublishingGoal` int,
		`platformPreferences` text,
		`languagePreference` varchar(100),
		`styleNotes` text,
		`initialWeekStart` varchar(10),
		`completedAt` timestamp,
		`createdAt` timestamp NOT NULL DEFAULT (now()),
		`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `creator_profiles_workspaceId` PRIMARY KEY(`workspaceId`)
);
--> statement-breakpoint
ALTER TABLE `creator_calendar_ideas` ADD CONSTRAINT `creator_idea_plan_fk` FOREIGN KEY (`planWeekId`) REFERENCES `creator_plan_weeks`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `creator_calendar_ideas` ADD CONSTRAINT `creator_idea_workspace_fk` FOREIGN KEY (`workspaceId`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `creator_plan_weeks` ADD CONSTRAINT `creator_plan_workspace_fk` FOREIGN KEY (`workspaceId`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `creator_profiles` ADD CONSTRAINT `creator_profile_workspace_fk` FOREIGN KEY (`workspaceId`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `creator_calendar_workspace_date_idx` ON `creator_calendar_ideas` (`workspaceId`,`creationDate`);--> statement-breakpoint
CREATE INDEX `creator_plan_week_status_idx` ON `creator_plan_weeks` (`workspaceId`,`status`);
