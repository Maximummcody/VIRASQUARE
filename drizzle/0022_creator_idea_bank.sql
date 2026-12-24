CREATE TABLE `creator_idea_bank` (
  `id` int AUTO_INCREMENT NOT NULL,
  `workspaceId` int NOT NULL,
  `source` enum('manual','alternative') NOT NULL,
  `sourceKey` varchar(80) NOT NULL,
  `creationHash` varchar(64) NOT NULL,
  `title` varchar(300) NOT NULL,
  `objective` varchar(100) NOT NULL,
  `format` enum('short_video_kit','carousel_kit') NOT NULL,
  `brief` text NOT NULL,
  `status` enum('active','archived') NOT NULL DEFAULT 'active',
  `revision` int NOT NULL DEFAULT 0,
  `contentRevision` int NOT NULL DEFAULT 0,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `creator_idea_bank_id` PRIMARY KEY (`id`),
  CONSTRAINT `creator_idea_bank_source_idx` UNIQUE (`workspaceId`, `sourceKey`),
  CONSTRAINT `creator_idea_bank_workspace_pair_idx` UNIQUE (`id`, `workspaceId`)
);
--> statement-breakpoint
CREATE INDEX `creator_idea_bank_owner_status_idx` ON `creator_idea_bank` (`workspaceId`, `status`, `id`);
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` ADD CONSTRAINT `creator_idea_bank_workspace_fk` FOREIGN KEY (`workspaceId`) REFERENCES `workspaces` (`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `creator_kits` MODIFY COLUMN `source` enum('calendar','alternative','idea_bank') NOT NULL;
--> statement-breakpoint
ALTER TABLE `creator_kits` ADD `ideaBankId` int;
--> statement-breakpoint
ALTER TABLE `creator_kits` ADD `ideaBankRevision` int;
--> statement-breakpoint
CREATE INDEX `creator_kit_idea_bank_idx` ON `creator_kits` (`ideaBankId`, `workspaceId`);
--> statement-breakpoint
ALTER TABLE `creator_kits` ADD CONSTRAINT `creator_kit_idea_bank_fk` FOREIGN KEY (`ideaBankId`, `workspaceId`) REFERENCES `creator_idea_bank` (`id`, `workspaceId`) ON DELETE no action ON UPDATE no action;
