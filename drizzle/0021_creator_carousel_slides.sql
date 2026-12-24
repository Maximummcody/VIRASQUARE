ALTER TABLE `creator_kits` MODIFY COLUMN `format` enum('short_video_kit','carousel_kit') NOT NULL;
--> statement-breakpoint
ALTER TABLE `creator_kit_versions` ADD `designSystem` enum('editorial_explainer','action_path','checklist','comparison','myth_fact','story_arc');
--> statement-breakpoint
ALTER TABLE `creator_kit_versions` ADD `rendererVersion` varchar(20);
--> statement-breakpoint
CREATE UNIQUE INDEX `creator_version_owner_tuple_idx` ON `creator_kit_versions` (`id`,`kitId`,`workspaceId`);
--> statement-breakpoint
CREATE TABLE `creator_kit_slides` (
  `id` int AUTO_INCREMENT NOT NULL,
  `versionId` int NOT NULL,
  `kitId` int NOT NULL,
  `workspaceId` int NOT NULL,
  `slideNumber` int NOT NULL,
  `role` enum('cover','teach','practice','close') NOT NULL,
  `layout` enum('cover','statement','checklist','steps','split','close') NOT NULL,
  `eyebrow` varchar(40) NOT NULL,
  `headline` varchar(100) NOT NULL,
  `body` varchar(240) NOT NULL,
  `items` json NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `creator_kit_slides_id` PRIMARY KEY (`id`),
  CONSTRAINT `creator_slide_order_idx` UNIQUE (`versionId`,`slideNumber`)
);
--> statement-breakpoint
ALTER TABLE `creator_kit_slides` ADD CONSTRAINT `creator_slide_version_owner_fk` FOREIGN KEY (`versionId`,`kitId`,`workspaceId`) REFERENCES `creator_kit_versions` (`id`,`kitId`,`workspaceId`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX `creator_slide_owner_idx` ON `creator_kit_slides` (`workspaceId`,`kitId`,`versionId`,`slideNumber`);
