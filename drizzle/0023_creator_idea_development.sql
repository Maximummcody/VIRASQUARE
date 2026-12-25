ALTER TABLE `creator_idea_bank` MODIFY COLUMN `source` enum('manual','alternative','developed') NOT NULL;
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` ADD `entryType` enum('structured','raw_thought','developed') NOT NULL DEFAULT 'structured';
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` ADD `rawThought` text;
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` MODIFY COLUMN `title` varchar(300);
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` MODIFY COLUMN `objective` varchar(100);
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` MODIFY COLUMN `format` enum('short_video_kit','carousel_kit');
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` MODIFY COLUMN `brief` text;
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` ADD `sourceIdeaId` int;
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` ADD `sourceIdeaRevision` int;
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` ADD `sourceThoughtSnapshot` text;
--> statement-breakpoint
CREATE INDEX `creator_idea_bank_owner_type_status_idx` ON `creator_idea_bank` (`workspaceId`, `entryType`, `status`, `id`);
--> statement-breakpoint
CREATE INDEX `creator_idea_bank_source_idea_idx` ON `creator_idea_bank` (`sourceIdeaId`, `workspaceId`);
--> statement-breakpoint
ALTER TABLE `creator_idea_bank` ADD CONSTRAINT `creator_idea_bank_source_idea_fk` FOREIGN KEY (`sourceIdeaId`, `workspaceId`) REFERENCES `creator_idea_bank` (`id`, `workspaceId`) ON DELETE no action ON UPDATE no action;
