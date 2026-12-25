CREATE TABLE `creator_audience_signals` (
  `id` int AUTO_INCREMENT NOT NULL,
  `workspaceId` int NOT NULL,
  `summary` varchar(600) NOT NULL,
  `category` enum('question','comment','poll','conversation','other') NOT NULL,
  `observationDate` date,
  `status` enum('active','archived') NOT NULL DEFAULT 'active',
  `revision` int NOT NULL DEFAULT 0,
  `requestKey` varchar(36) NOT NULL,
  `creationHash` varchar(64) NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `creator_audience_signals_id` PRIMARY KEY(`id`),
  CONSTRAINT `creator_audience_signal_workspace_fk` FOREIGN KEY (`workspaceId`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION
);
--> statement-breakpoint
CREATE UNIQUE INDEX `creator_audience_signal_request_idx` ON `creator_audience_signals` (`workspaceId`,`requestKey`);
--> statement-breakpoint
CREATE INDEX `creator_audience_signal_owner_status_idx` ON `creator_audience_signals` (`workspaceId`,`status`,`id`);
