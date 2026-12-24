CREATE TABLE `business_workspace_profiles` (
	`workspaceId` int NOT NULL,
	`businessProfileId` int NOT NULL,
	CONSTRAINT `business_workspace_profiles_workspaceId` PRIMARY KEY(`workspaceId`),
	CONSTRAINT `workspace_business_profile_idx` UNIQUE(`businessProfileId`)
);
--> statement-breakpoint
CREATE TABLE `workspaces` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`kind` enum('business','creator') NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `workspaces_id` PRIMARY KEY(`id`),
	CONSTRAINT `workspace_user_kind_idx` UNIQUE(`userId`,`kind`)
);
--> statement-breakpoint
ALTER TABLE `business_workspace_profiles` ADD CONSTRAINT `business_workspace_profiles_workspaceId_workspaces_id_fk` FOREIGN KEY (`workspaceId`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `business_workspace_profiles` ADD CONSTRAINT `workspace_business_profile_fk` FOREIGN KEY (`businessProfileId`) REFERENCES `business_profiles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `workspaces` ADD CONSTRAINT `workspaces_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;

--> statement-breakpoint
-- One-time additive backfill. Existing Business tables and IDs remain untouched.
INSERT INTO `workspaces` (`userId`, `kind`)
SELECT `userId`, 'business' FROM `business_profiles` ORDER BY `id`;
--> statement-breakpoint
INSERT INTO `business_workspace_profiles` (`workspaceId`, `businessProfileId`)
SELECT w.`id`, p.`id`
FROM `business_profiles` p
INNER JOIN `workspaces` w ON w.`userId` = p.`userId` AND w.`kind` = 'business';
