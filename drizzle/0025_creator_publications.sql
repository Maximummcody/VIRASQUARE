CREATE TABLE `creator_publications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`workspaceId` int NOT NULL,
	`userId` int NOT NULL,
	`kitId` int NOT NULL,
	`versionId` int NOT NULL,
	`platform` enum('instagram','tiktok','youtube','facebook','linkedin','x','other') NOT NULL,
	`publicationDate` date NOT NULL,
	`postUrl` varchar(2048),
	`accountLabel` varchar(100),
	`requestKey` varchar(36) NOT NULL,
	`creationHash` varchar(64) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `creator_publications_id` PRIMARY KEY(`id`),
	CONSTRAINT `creator_publication_request_idx` UNIQUE(`workspaceId`,`requestKey`)
);
--> statement-breakpoint
ALTER TABLE `creator_publications` ADD CONSTRAINT `creator_publication_workspace_fk` FOREIGN KEY (`workspaceId`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `creator_publications` ADD CONSTRAINT `creator_publication_user_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `creator_publications` ADD CONSTRAINT `creator_publication_version_owner_fk` FOREIGN KEY (`versionId`,`kitId`,`workspaceId`) REFERENCES `creator_kit_versions`(`id`,`kitId`,`workspaceId`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `creator_publication_owner_idx` ON `creator_publications` (`workspaceId`,`id`);--> statement-breakpoint
CREATE INDEX `creator_publication_version_idx` ON `creator_publications` (`workspaceId`,`kitId`,`versionId`);