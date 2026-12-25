import { boolean, date, foreignKey, index, int, json, mysqlEnum, mysqlTable, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { designSystemValues, slideLayoutValues, slideRoleValues } from "../shared/creatorCarousel";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const productArchiveExpiryJobs = mysqlTable("product_archive_expiry_jobs", {
  id: int("id").autoincrement().primaryKey(),
  jobKey: varchar("jobKey", { length: 64 }).notNull().unique(),
  scheduleCronTaskUid: varchar("scheduleCronTaskUid", { length: 65 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [index("product_archive_expiry_task_idx").on(table.scheduleCronTaskUid)]);

export const businessCategoryValues = ["fashion", "accessories", "beauty", "personal_care", "other"] as const;
export const lifecycleStatusValues = ["planned", "generated", "reviewed", "downloaded", "posted", "archived"] as const;
export const activityTypeValues = ["generated", "reviewed", "downloaded", "posted", "feedback", "archived"] as const;
export const feedbackOutcomeValues = ["not_set", "conversations", "orders", "engagement", "profile_visits", "nothing_yet", "saved_for_later"] as const;
export const cardTypeValues = ["cover", "guide", "checklist", "comparison", "faq", "product", "closing"] as const;
export const generationSourceValues = ["ai", "starter"] as const;
export const contextStatusValues = ["not_started", "dismissed", "completed"] as const;

export const businessProfiles = mysqlTable("business_profiles", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  businessName: varchar("businessName", { length: 160 }).notNull(),
  businessType: varchar("businessType", { length: 160 }).notNull(),
  businessCategory: mysqlEnum("businessCategory", businessCategoryValues).notNull().default("other"),
  targetAudience: text("targetAudience").notNull(),
  customerMarket: varchar("customerMarket", { length: 160 }).notNull().default("Nigeria"),
  contentPillars: text("contentPillars").notNull(),
  postingGoal: text("postingGoal").notNull(),
  weeklyPostGoal: int("weeklyPostGoal").notNull().default(5),
  brandVoice: varchar("brandVoice", { length: 160 }).notNull().default("Warm, clear, and credible"),
  brandLogoKey: varchar("brandLogoKey", { length: 512 }),
  brandLogoUrl: text("brandLogoUrl"),
  brandPrimaryColor: varchar("brandPrimaryColor", { length: 20 }).notNull().default("#263327"),
  brandAccentColor: varchar("brandAccentColor", { length: 20 }).notNull().default("#EAF2CA"),
  defaultCta: varchar("defaultCta", { length: 120 }).notNull().default("Send us a message to order."),
  instagramHandle: varchar("instagramHandle", { length: 80 }),
  closingSignature: varchar("closingSignature", { length: 140 }),
  businessContext: text("businessContext"),
  businessContextStatus: mysqlEnum("businessContextStatus", contextStatusValues).notNull().default("not_started"),
  productInviteStatus: mysqlEnum("productInviteStatus", contextStatusValues).notNull().default("not_started"),
  isOnboarded: boolean("isOnboarded").notNull().default(false),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [uniqueIndex("business_profile_user_idx").on(table.userId)]);

// Workspace identity is additive. Legacy Business content keeps its existing profile FK.
export const workspaceKindValues = ["business", "creator"] as const;

export const workspaces = mysqlTable("workspaces", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: mysqlEnum("kind", workspaceKindValues).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [uniqueIndex("workspace_user_kind_idx").on(table.userId, table.kind)]);

// A link deletion never deletes the Business profile or its historical content.
// Server context resolution also checks ownership on BOTH sides and Business kind.
export const businessWorkspaceProfiles = mysqlTable("business_workspace_profiles", {
  workspaceId: int("workspaceId").primaryKey().references(() => workspaces.id, { onDelete: "cascade" }),
  businessProfileId: int("businessProfileId").notNull(),
}, (table) => [
  uniqueIndex("workspace_business_profile_idx").on(table.businessProfileId),
  foreignKey({ name: "workspace_business_profile_fk", columns: [table.businessProfileId], foreignColumns: [businessProfiles.id] }).onDelete("cascade"),
]);

export type WorkspaceKind = typeof workspaceKindValues[number];
export type Workspace = typeof workspaces.$inferSelect;
export type InsertWorkspace = typeof workspaces.$inferInsert;

export const creatorOnboardingStatusValues = ["in_progress", "completed"] as const;
export const creatorPlanStatusValues = ["generating", "ready", "retry_needed"] as const;
export const creatorShowUpModeValues = ["on_camera", "voiceover_faceless", "hands_on", "screen_based", "text_led", "undecided"] as const;
export const creatorFormatValues = ["short_video_kit", "carousel_kit"] as const;
export type CreatorShowUpMode = typeof creatorShowUpModeValues[number];
export type CreatorFormat = typeof creatorFormatValues[number];

export const creatorProfiles = mysqlTable("creator_profiles", {
  workspaceId: int("workspaceId").primaryKey(),
  onboardingStatus: mysqlEnum("onboardingStatus", creatorOnboardingStatusValues).notNull().default("in_progress"),
  onboardingStep: int("onboardingStep").notNull().default(0),
  revision: int("revision").notNull().default(0),
  niche: varchar("niche", { length: 240 }),
  intendedAudience: text("intendedAudience"),
  creatorGoal: varchar("creatorGoal", { length: 500 }),
  showUpModes: text("showUpModes"),
  preferredFormats: text("preferredFormats"),
  creationDays: text("creationDays"),
  weeklyContentGoal: int("weeklyContentGoal"),
  weeklyPublishingGoal: int("weeklyPublishingGoal"),
  platformPreferences: text("platformPreferences"),
  languagePreference: varchar("languagePreference", { length: 100 }),
  styleNotes: text("styleNotes"),
  initialWeekStart: varchar("initialWeekStart", { length: 10 }),
  completedAt: timestamp("completedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [
  foreignKey({ name: "creator_profile_workspace_fk", columns: [table.workspaceId], foreignColumns: [workspaces.id] }).onDelete("cascade"),
]);

export const creatorPlanWeeks = mysqlTable("creator_plan_weeks", {
  id: int("id").autoincrement().primaryKey(),
  workspaceId: int("workspaceId").notNull(),
  weekStart: varchar("weekStart", { length: 10 }).notNull(),
  status: mysqlEnum("status", creatorPlanStatusValues).notNull().default("generating"),
  expectedItemCount: int("expectedItemCount").notNull(),
  errorCode: varchar("errorCode", { length: 80 }),
  generationToken: varchar("generationToken", { length: 36 }),
  leaseExpiresAt: timestamp("leaseExpiresAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [
  uniqueIndex("creator_plan_week_unique_idx").on(table.workspaceId, table.weekStart),
  index("creator_plan_week_status_idx").on(table.workspaceId, table.status),
  foreignKey({ name: "creator_plan_workspace_fk", columns: [table.workspaceId], foreignColumns: [workspaces.id] }).onDelete("cascade"),
]);

export const creatorCalendarIdeas = mysqlTable("creator_calendar_ideas", {
  id: int("id").autoincrement().primaryKey(),
  planWeekId: int("planWeekId").notNull(),
  workspaceId: int("workspaceId").notNull(),
  slotNumber: int("slotNumber").notNull(),
  creationDate: varchar("creationDate", { length: 10 }).notNull(),
  title: varchar("title", { length: 300 }).notNull(),
  objective: varchar("objective", { length: 100 }),
  format: mysqlEnum("format", creatorFormatValues).notNull(),
  brief: text("brief").notNull(),
  status: mysqlEnum("status", ["planned", "completed", "dismissed"]).notNull().default("planned"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [
  uniqueIndex("creator_calendar_plan_slot_idx").on(table.planWeekId, table.slotNumber),
  index("creator_calendar_workspace_date_idx").on(table.workspaceId, table.creationDate),
  foreignKey({ name: "creator_idea_plan_fk", columns: [table.planWeekId], foreignColumns: [creatorPlanWeeks.id] }).onDelete("cascade"),
  foreignKey({ name: "creator_idea_workspace_fk", columns: [table.workspaceId], foreignColumns: [workspaces.id] }).onDelete("cascade"),
]);

export const creatorIdeaBankSourceValues = [
  "manual",
  "alternative",
  "developed",
] as const;
export const creatorIdeaBankEntryTypeValues = [
  "structured",
  "raw_thought",
  "developed",
] as const;
export const creatorIdeaBankStatusValues = ["active", "archived"] as const;

export const creatorIdeaBank = mysqlTable(
  "creator_idea_bank",
  {
    id: int("id").autoincrement().primaryKey(),
    workspaceId: int("workspaceId").notNull(),
    source: mysqlEnum("source", creatorIdeaBankSourceValues).notNull(),
    entryType: mysqlEnum("entryType", creatorIdeaBankEntryTypeValues)
      .notNull()
      .default("structured"),
    sourceKey: varchar("sourceKey", { length: 80 }).notNull(),
    creationHash: varchar("creationHash", { length: 64 }).notNull(),
    rawThought: text("rawThought"),
    title: varchar("title", { length: 300 }),
    objective: varchar("objective", { length: 100 }),
    format: mysqlEnum("format", creatorFormatValues),
    brief: text("brief"),
    sourceIdeaId: int("sourceIdeaId"),
    sourceIdeaRevision: int("sourceIdeaRevision"),
    sourceThoughtSnapshot: text("sourceThoughtSnapshot"),
    status: mysqlEnum("status", creatorIdeaBankStatusValues)
      .notNull()
      .default("active"),
    revision: int("revision").notNull().default(0),
    contentRevision: int("contentRevision").notNull().default(0),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("creator_idea_bank_source_idx").on(
      table.workspaceId,
      table.sourceKey
    ),
    uniqueIndex("creator_idea_bank_workspace_pair_idx").on(
      table.id,
      table.workspaceId
    ),
    index("creator_idea_bank_owner_status_idx").on(
      table.workspaceId,
      table.status,
      table.id
    ),
    index("creator_idea_bank_owner_type_status_idx").on(
      table.workspaceId,
      table.entryType,
      table.status,
      table.id
    ),
    index("creator_idea_bank_source_idea_idx").on(
      table.sourceIdeaId,
      table.workspaceId
    ),
    foreignKey({
      name: "creator_idea_bank_workspace_fk",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "creator_idea_bank_source_idea_fk",
      columns: [table.sourceIdeaId, table.workspaceId],
      foreignColumns: [table.id, table.workspaceId],
    }),
  ]
);

export const creatorAudienceSignalCategoryValues = [
  "question",
  "comment",
  "poll",
  "conversation",
  "other",
] as const;
export const creatorAudienceSignalStatusValues = ["active", "archived"] as const;

export const creatorAudienceSignals = mysqlTable(
  "creator_audience_signals",
  {
    id: int("id").autoincrement().primaryKey(),
    workspaceId: int("workspaceId").notNull(),
    summary: varchar("summary", { length: 600 }).notNull(),
    category: mysqlEnum("category", creatorAudienceSignalCategoryValues).notNull(),
    observationDate: date("observationDate", { mode: "string" }),
    status: mysqlEnum("status", creatorAudienceSignalStatusValues)
      .notNull()
      .default("active"),
    revision: int("revision").notNull().default(0),
    requestKey: varchar("requestKey", { length: 36 }).notNull(),
    creationHash: varchar("creationHash", { length: 64 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("creator_audience_signal_request_idx").on(
      table.workspaceId,
      table.requestKey
    ),
    index("creator_audience_signal_owner_status_idx").on(
      table.workspaceId,
      table.status,
      table.id
    ),
    foreignKey({
      name: "creator_audience_signal_workspace_fk",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
  ]
);

export const creatorKits = mysqlTable("creator_kits", {
  id: int("id").autoincrement().primaryKey(),
  workspaceId: int("workspaceId").notNull(),
  userId: int("userId").notNull(),
  source: mysqlEnum("source", ["calendar", "alternative", "idea_bank"]).notNull(),
  sourceKey: varchar("sourceKey", { length: 80 }).notNull(),
  calendarIdeaId: int("calendarIdeaId"),
  ideaBankId: int("ideaBankId"),
  ideaBankRevision: int("ideaBankRevision"),
  title: varchar("title", { length: 300 }).notNull(),
  objective: varchar("objective", { length: 100 }).notNull(),
  format: mysqlEnum("format", ["short_video_kit", "carousel_kit"]).notNull(),
  brief: text("brief").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [
  uniqueIndex("creator_kit_source_idx").on(table.workspaceId, table.sourceKey),
  uniqueIndex("creator_kit_workspace_pair_idx").on(table.id, table.workspaceId),
  index("creator_kit_owner_idx").on(table.workspaceId, table.userId, table.id),
  index("creator_kit_idea_bank_idx").on(table.ideaBankId, table.workspaceId),
  foreignKey({ name: "creator_kit_workspace_fk", columns: [table.workspaceId], foreignColumns: [workspaces.id] }).onDelete("cascade"),
  foreignKey({ name: "creator_kit_user_fk", columns: [table.userId], foreignColumns: [users.id] }).onDelete("cascade"),
  foreignKey({ name: "creator_kit_idea_fk", columns: [table.calendarIdeaId], foreignColumns: [creatorCalendarIdeas.id] }).onDelete("set null"),
  foreignKey({ name: "creator_kit_idea_bank_fk", columns: [table.ideaBankId, table.workspaceId], foreignColumns: [creatorIdeaBank.id, creatorIdeaBank.workspaceId] }),
]);

export const creatorKitVersions = mysqlTable("creator_kit_versions", {
  id: int("id").autoincrement().primaryKey(),
  kitId: int("kitId").notNull(),
  workspaceId: int("workspaceId").notNull(),
  versionNumber: int("versionNumber").notNull(),
  requestKey: varchar("requestKey", { length: 80 }).notNull(),
  status: mysqlEnum("status", creatorPlanStatusValues).notNull().default("generating"),
  profileSnapshot: text("profileSnapshot").notNull(),
  hook: text("hook"),
  script: text("script"),
  filmingGuidance: text("filmingGuidance"),
  caption: text("caption"),
  designSystem: mysqlEnum("designSystem", designSystemValues),
  rendererVersion: varchar("rendererVersion", { length: 20 }),
  errorCode: varchar("errorCode", { length: 80 }),
  generationToken: varchar("generationToken", { length: 36 }),
  leaseExpiresAt: timestamp("leaseExpiresAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [
  uniqueIndex("creator_kit_version_idx").on(table.kitId, table.versionNumber),
  uniqueIndex("creator_kit_request_idx").on(table.workspaceId, table.requestKey),
  uniqueIndex("creator_version_owner_tuple_idx").on(table.id, table.kitId, table.workspaceId),
  index("creator_kit_version_owner_idx").on(table.workspaceId, table.kitId, table.status),
  foreignKey({ name: "creator_version_kit_workspace_fk", columns: [table.kitId, table.workspaceId], foreignColumns: [creatorKits.id, creatorKits.workspaceId] }).onDelete("cascade"),
]);

export const creatorKitSlides = mysqlTable("creator_kit_slides", {
  id: int("id").autoincrement().primaryKey(),
  versionId: int("versionId").notNull(),
  kitId: int("kitId").notNull(),
  workspaceId: int("workspaceId").notNull(),
  slideNumber: int("slideNumber").notNull(),
  role: mysqlEnum("role", slideRoleValues).notNull(),
  layout: mysqlEnum("layout", slideLayoutValues).notNull(),
  eyebrow: varchar("eyebrow", { length: 40 }).notNull(),
  headline: varchar("headline", { length: 100 }).notNull(),
  body: varchar("body", { length: 240 }).notNull(),
  items: json("items").$type<string[]>().notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("creator_slide_order_idx").on(table.versionId, table.slideNumber),
  index("creator_slide_owner_idx").on(table.workspaceId, table.kitId, table.versionId, table.slideNumber),
  foreignKey({ name: "creator_slide_version_owner_fk", columns: [table.versionId, table.kitId, table.workspaceId], foreignColumns: [creatorKitVersions.id, creatorKitVersions.kitId, creatorKitVersions.workspaceId] }).onDelete("cascade"),
]);

export type CreatorKit = typeof creatorKits.$inferSelect;
export type CreatorKitVersion = typeof creatorKitVersions.$inferSelect;

export const creatorPublicationPlatformValues = [
  "instagram",
  "tiktok",
  "youtube",
  "facebook",
  "linkedin",
  "x",
  "other",
] as const;

export const creatorPublications = mysqlTable(
  "creator_publications",
  {
    id: int("id").autoincrement().primaryKey(),
    workspaceId: int("workspaceId").notNull(),
    userId: int("userId").notNull(),
    kitId: int("kitId").notNull(),
    versionId: int("versionId").notNull(),
    platform: mysqlEnum("platform", creatorPublicationPlatformValues).notNull(),
    publicationDate: date("publicationDate", { mode: "string" }).notNull(),
    postUrl: varchar("postUrl", { length: 2048 }),
    accountLabel: varchar("accountLabel", { length: 100 }),
    requestKey: varchar("requestKey", { length: 36 }).notNull(),
    creationHash: varchar("creationHash", { length: 64 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("creator_publication_request_idx").on(
      table.workspaceId,
      table.requestKey
    ),
    index("creator_publication_owner_idx").on(table.workspaceId, table.id),
    index("creator_publication_version_idx").on(
      table.workspaceId,
      table.kitId,
      table.versionId
    ),
    foreignKey({
      name: "creator_publication_workspace_fk",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "creator_publication_user_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "creator_publication_version_owner_fk",
      columns: [table.versionId, table.kitId, table.workspaceId],
      foreignColumns: [
        creatorKitVersions.id,
        creatorKitVersions.kitId,
        creatorKitVersions.workspaceId,
      ],
    }).onDelete("cascade"),
  ]
);

export type CreatorPublication = typeof creatorPublications.$inferSelect;

export const contentFormatValues = ["caption", "carousel", "tip", "promo", "story"] as const;
export const contentStatusValues = ["planned", "completed"] as const;
export const contentEntryTypeValues = ["calendar", "product_education"] as const;
export const visualDeliverableTypeValues = ["single_post", "carousel", "story"] as const;
export const visualDeliverableStatusValues = ["draft", "generating", "ready", "failed"] as const;
export const visualGenerationModeValues = ["standard", "stylish"] as const;
export const visualSlideSourceValues = ["product", "ai_product", "generated", "template"] as const;
export const productMediaRoleValues = ["primary", "gallery"] as const;
export const productArchiveStatusValues = ["active", "archived"] as const;
export const socialPlatformValues = ["instagram", "facebook"] as const;
export const socialConnectionStatusValues = ["pending", "connected", "needs_reconnect", "disconnected"] as const;
export const socialPublishStatusValues = ["awaiting_confirmation", "scheduled", "publishing", "published", "failed", "cancelled"] as const;

export const contentItems = mysqlTable("content_items", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  profileId: int("profileId").notNull().references(() => businessProfiles.id, { onDelete: "cascade" }),
  productId: int("productId").references(() => products.id, { onDelete: "set null" }),
  sourceContentItemId: int("sourceContentItemId"),
  entryType: mysqlEnum("entryType", contentEntryTypeValues).notNull().default("calendar"),
  plannedFor: varchar("plannedFor", { length: 10 }).notNull(),
  title: varchar("title", { length: 300 }).notNull(),
  objective: varchar("objective", { length: 120 }).notNull(),
  format: mysqlEnum("format", contentFormatValues).notNull(),
  brief: text("brief").notNull(),
  caption: text("caption"),
  hashtags: text("hashtags"),
  publishCaptionReviewedAt: timestamp("publishCaptionReviewedAt"),
  carouselSlides: text("carouselSlides"),
  requiresProduct: boolean("requiresProduct").notNull().default(false),
  preparationNote: varchar("preparationNote", { length: 280 }),
  status: mysqlEnum("status", contentStatusValues).notNull().default("planned"),
  lifecycleStatus: mysqlEnum("lifecycleStatus", lifecycleStatusValues).notNull().default("planned"),
  generatedAt: timestamp("generatedAt"),
  reviewedAt: timestamp("reviewedAt"),
  downloadedAt: timestamp("downloadedAt"),
  postedAt: timestamp("postedAt"),
  feedbackOutcome: mysqlEnum("feedbackOutcome", feedbackOutcomeValues).notNull().default("not_set"),
  feedbackNote: text("feedbackNote"),
  generationSource: mysqlEnum("generationSource", generationSourceValues).notNull().default("ai"),
  completedAt: timestamp("completedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [index("content_item_user_date_idx").on(table.userId, table.plannedFor), index("content_item_profile_idx").on(table.profileId), index("content_item_entry_type_idx").on(table.userId, table.entryType)]);

export const contentActivityEvents = mysqlTable("content_activity_events", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  contentItemId: int("contentItemId").notNull().references(() => contentItems.id, { onDelete: "cascade" }),
  deliverableId: int("deliverableId"),
  eventType: mysqlEnum("eventType", activityTypeValues).notNull(),
  metadata: text("metadata"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => [index("content_activity_item_idx").on(table.contentItemId, table.createdAt), index("content_activity_user_idx").on(table.userId, table.createdAt)]);

export const products = mysqlTable("products", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 180 }).notNull(),
  price: varchar("price", { length: 80 }),
  currency: varchar("currency", { length: 12 }).notNull().default("NGN"),
  details: text("details"),
  productCategory: varchar("productCategory", { length: 100 }),
  bestFor: varchar("bestFor", { length: 320 }),
  choiceReasons: text("choiceReasons"),
  buyerNote: varchar("buyerNote", { length: 500 }),
  categoryDetails: text("categoryDetails"),
  imageKey: varchar("imageKey", { length: 512 }).notNull(),
  imageUrl: text("imageUrl").notNull(),
  archiveStatus: mysqlEnum("archiveStatus", productArchiveStatusValues).notNull().default("active"),
  archivedAt: timestamp("archivedAt"),
  archiveExpiresAt: timestamp("archiveExpiresAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [index("product_user_idx").on(table.userId), index("product_archive_expiry_idx").on(table.archiveStatus, table.archiveExpiresAt)]);

export const productMedia = mysqlTable("product_media", {
  id: int("id").autoincrement().primaryKey(),
  productId: int("productId").notNull().references(() => products.id, { onDelete: "cascade" }),
  role: mysqlEnum("role", productMediaRoleValues).notNull().default("gallery"),
  sortOrder: int("sortOrder").notNull().default(0),
  storageKey: varchar("storageKey", { length: 512 }).notNull(),
  url: text("url").notNull(),
  mimeType: varchar("mimeType", { length: 100 }).notNull().default("image/jpeg"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [index("product_media_product_idx").on(table.productId, table.sortOrder)]);

export const visualDeliverables = mysqlTable("visual_deliverables", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  contentItemId: int("contentItemId").references(() => contentItems.id, { onDelete: "set null" }),
  productId: int("productId").references(() => products.id, { onDelete: "set null" }),
  type: mysqlEnum("type", visualDeliverableTypeValues).notNull(),
  title: varchar("title", { length: 300 }).notNull(),
  aspectRatio: varchar("aspectRatio", { length: 20 }).notNull().default("1:1"),
  generationMode: mysqlEnum("generationMode", visualGenerationModeValues).notNull().default("standard"),
  status: mysqlEnum("status", visualDeliverableStatusValues).notNull().default("draft"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [index("visual_user_idx").on(table.userId), index("visual_content_idx").on(table.contentItemId)]);

export const visualSlides = mysqlTable("visual_slides", {
  id: int("id").autoincrement().primaryKey(),
  deliverableId: int("deliverableId").notNull().references(() => visualDeliverables.id, { onDelete: "cascade" }),
  slideNumber: int("slideNumber").notNull(),
  heading: varchar("heading", { length: 240 }).notNull(),
  body: text("body"),
  eyebrow: varchar("eyebrow", { length: 100 }),
  footer: varchar("footer", { length: 180 }),
  cardType: mysqlEnum("cardType", cardTypeValues).notNull().default("guide"),
  sourceMode: mysqlEnum("sourceMode", visualSlideSourceValues).notNull().default("template"),
  assetKey: varchar("assetKey", { length: 512 }),
  assetUrl: text("assetUrl"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [uniqueIndex("visual_slide_order_idx").on(table.deliverableId, table.slideNumber)]);

export const socialAccounts = mysqlTable("social_accounts", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  platform: mysqlEnum("platform", socialPlatformValues).notNull(),
  externalAccountId: varchar("externalAccountId", { length: 160 }).notNull(),
  accountName: varchar("accountName", { length: 200 }).notNull(),
  username: varchar("username", { length: 160 }),
  linkedPageId: varchar("linkedPageId", { length: 160 }),
  encryptedAccessToken: text("encryptedAccessToken"),
  tokenExpiresAt: timestamp("tokenExpiresAt"),
  grantedScopes: text("grantedScopes"),
  connectionStatus: mysqlEnum("connectionStatus", socialConnectionStatusValues).notNull().default("pending"),
  lastErrorCode: varchar("lastErrorCode", { length: 120 }),
  lastErrorMessage: varchar("lastErrorMessage", { length: 500 }),
  connectedAt: timestamp("connectedAt"),
  disconnectedAt: timestamp("disconnectedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [
  uniqueIndex("social_account_external_idx").on(table.platform, table.externalAccountId),
  index("social_account_user_status_idx").on(table.userId, table.connectionStatus),
]);

export const socialOAuthSessions = mysqlTable("social_oauth_sessions", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  platform: mysqlEnum("platform", socialPlatformValues).notNull(),
  state: varchar("state", { length: 128 }).notNull().unique(),
  redirectUri: text("redirectUri").notNull(),
  requestedScopes: text("requestedScopes").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  consumedAt: timestamp("consumedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => [
  index("social_oauth_state_expiry_idx").on(table.state, table.expiresAt),
  index("social_oauth_user_idx").on(table.userId, table.createdAt),
]);

export const socialPublishAttempts = mysqlTable("social_publish_attempts", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  socialAccountId: int("socialAccountId").references(() => socialAccounts.id, { onDelete: "set null" }),
  contentItemId: int("contentItemId").references(() => contentItems.id, { onDelete: "set null" }),
  deliverableId: int("deliverableId").references(() => visualDeliverables.id, { onDelete: "set null" }),
  visualSlideId: int("visualSlideId").references(() => visualSlides.id, { onDelete: "set null" }),
  platform: mysqlEnum("platform", socialPlatformValues).notNull(),
  status: mysqlEnum("status", socialPublishStatusValues).notNull().default("awaiting_confirmation"),
  captionSnapshot: text("captionSnapshot").notNull(),
  assetKey: varchar("assetKey", { length: 512 }).notNull(),
  assetUrl: text("assetUrl").notNull(),
  isAiGenerated: boolean("isAiGenerated").notNull().default(false),
  scheduledFor: timestamp("scheduledFor"),
  scheduledTimeZone: varchar("scheduledTimeZone", { length: 100 }),
  scheduleCronTaskUid: varchar("scheduleCronTaskUid", { length: 65 }),
  idempotencyKey: varchar("idempotencyKey", { length: 96 }).notNull(),
  providerContainerId: varchar("providerContainerId", { length: 180 }),
  providerPostId: varchar("providerPostId", { length: 180 }),
  providerPermalink: text("providerPermalink"),
  failureCode: varchar("failureCode", { length: 120 }),
  failureMessage: varchar("failureMessage", { length: 700 }),
  requestedAt: timestamp("requestedAt"),
  publishedAt: timestamp("publishedAt"),
  cancelledAt: timestamp("cancelledAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [
  uniqueIndex("social_publish_idempotency_idx").on(table.idempotencyKey),
  index("social_publish_user_status_idx").on(table.userId, table.status, table.createdAt),
  index("social_publish_schedule_task_idx").on(table.scheduleCronTaskUid),
  index("social_publish_content_idx").on(table.contentItemId, table.deliverableId),
]);

export const productSellingPackages = mysqlTable("product_selling_packages", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  deliverableId: int("deliverableId").notNull().references(() => visualDeliverables.id, { onDelete: "cascade" }),
  productId: int("productId").references(() => products.id, { onDelete: "set null" }),
  caption: text("caption").notNull(),
  buyerReply: text("buyerReply").notNull(),
  nextAngleTitle: varchar("nextAngleTitle", { length: 240 }).notNull(),
  nextAngleDescription: text("nextAngleDescription").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => [uniqueIndex("selling_package_deliverable_idx").on(table.deliverableId), index("selling_package_user_idx").on(table.userId)]);

export type BusinessProfile = typeof businessProfiles.$inferSelect;
export type InsertBusinessProfile = typeof businessProfiles.$inferInsert;
export type CreatorProfile = typeof creatorProfiles.$inferSelect;
export type InsertCreatorProfile = typeof creatorProfiles.$inferInsert;
export type CreatorPlanWeek = typeof creatorPlanWeeks.$inferSelect;
export type InsertCreatorPlanWeek = typeof creatorPlanWeeks.$inferInsert;
export type CreatorCalendarIdea = typeof creatorCalendarIdeas.$inferSelect;
export type InsertCreatorCalendarIdea = typeof creatorCalendarIdeas.$inferInsert;
export type ContentItem = typeof contentItems.$inferSelect;
export type InsertContentItem = typeof contentItems.$inferInsert;
export type ContentActivityEvent = typeof contentActivityEvents.$inferSelect;
export type InsertContentActivityEvent = typeof contentActivityEvents.$inferInsert;
export type Product = typeof products.$inferSelect;
export type InsertProduct = typeof products.$inferInsert;
export type ProductMedia = typeof productMedia.$inferSelect;
export type InsertProductMedia = typeof productMedia.$inferInsert;
export type VisualDeliverable = typeof visualDeliverables.$inferSelect;
export type InsertVisualDeliverable = typeof visualDeliverables.$inferInsert;
export type VisualSlide = typeof visualSlides.$inferSelect;
export type InsertVisualSlide = typeof visualSlides.$inferInsert;
export type SocialAccount = typeof socialAccounts.$inferSelect;
export type InsertSocialAccount = typeof socialAccounts.$inferInsert;
export type SocialOAuthSession = typeof socialOAuthSessions.$inferSelect;
export type InsertSocialOAuthSession = typeof socialOAuthSessions.$inferInsert;
export type SocialPublishAttempt = typeof socialPublishAttempts.$inferSelect;
export type InsertSocialPublishAttempt = typeof socialPublishAttempts.$inferInsert;
export type ProductSellingPackage = typeof productSellingPackages.$inferSelect;
export type InsertProductSellingPackage = typeof productSellingPackages.$inferInsert;
