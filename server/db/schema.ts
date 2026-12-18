import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";

// ==========================================
// PostgreSQL Enums (Preserving Application Domains)
// ==========================================
export const userRoleEnum = pgEnum("user_role", [
  "OWNER",
  "ADMIN",
  "WRITER",
  "COLLABORATOR",
  "READER"
]);

export const projectTypeEnum = pgEnum("project_type", [
  "STORY",
  "SCRIPT",
  "SERIES"
]);

export const projectStatusEnum = pgEnum("project_status", [
  "DRAFT",
  "IN_PROGRESS",
  "REVIEW",
  "COMPLETED"
]);

export const collaboratorRoleEnum = pgEnum("collaborator_role", [
  "EDITOR",
  "COMMENTER",
  "VIEWER"
]);

export const collaboratorStatusEnum = pgEnum("collaborator_status", [
  "ACTIVE",
  "PENDING"
]);

export const invitationStatusEnum = pgEnum("invitation_status", [
  "PENDING",
  "ACCEPTED",
  "DECLINED"
]);

export const commentSectionTypeEnum = pgEnum("comment_section_type", [
  "STORY",
  "SCRIPT",
  "GENERAL"
]);

export const sharePermissionEnum = pgEnum("share_permission", [
  "VIEW",
  "COMMENT"
]);

// ==========================================
// 1. USERS
// ==========================================
export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    username: text("username").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull().default(""),
    role: userRoleEnum("role").notNull().default("WRITER"),
    bio: text("bio"),
    profileImage: text("profile_image"),
    theme: text("theme").notNull().default("dark"),
    themePreset: text("theme_preset").notNull().default("cyber-amber"),
    colorAccent: text("color_accent").notNull().default("#f59e0b"),
    aiPersona: text("ai_persona").notNull().default("screenplay_editor"),
    googleAuth: boolean("google_auth").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("users_username_lower_uidx").on(sql`lower(${table.username})`),
    uniqueIndex("users_email_lower_uidx").on(sql`lower(${table.email})`),
    index("users_role_idx").on(table.role),
    index("users_created_at_idx").on(table.createdAt)
  ]
);

// ==========================================
// 2. PASSWORD RESET TOKENS (Hashed Only)
// ==========================================
export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    index("password_reset_tokens_user_id_idx").on(table.userId),
    index("password_reset_tokens_expires_at_idx").on(table.expiresAt)
  ]
);

// ==========================================
// 3. PROJECTS
// ==========================================
export const projects = pgTable(
  "projects",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description"),
    logline: text("logline"),
    genre: text("genre"),
    type: projectTypeEnum("type").notNull().default("STORY"),
    status: projectStatusEnum("status").notNull().default("DRAFT"),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    authorUsername: text("author_username").notNull(),
    authorEmail: text("author_email"),
    isPublic: boolean("is_public").notNull().default(true),
    coverImage: text("cover_image"),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    index("projects_author_id_idx").on(table.authorId),
    index("projects_author_username_idx").on(table.authorUsername),
    index("projects_public_updated_idx").on(table.isPublic, table.updatedAt),
    index("projects_type_idx").on(table.type)
  ]
);

// ==========================================
// 4. PROJECT CONTENTS (1:1 with Projects)
// ==========================================
export const projectContents = pgTable(
  "project_contents",
  {
    projectId: integer("project_id")
      .primaryKey()
      .references(() => projects.id, { onDelete: "cascade" }),
    storyContent: text("story_content").notNull().default(""),
    scriptContent: text("script_content").notNull().default(""),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    lastEditedByUserId: integer("last_edited_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    lastEditedBy: text("last_edited_by"),
    version: integer("version").notNull().default(1)
  },
  (table) => [
    index("project_contents_last_edited_by_user_id_idx").on(table.lastEditedByUserId),
    check("project_contents_version_positive_chk", sql`${table.version} > 0`)
  ]
);

// ==========================================
// 5. PROJECT VERSIONS (Revision History)
// ==========================================
export const projectVersions = pgTable(
  "project_versions",
  {
    id: serial("id").primaryKey(),
    externalId: text("external_id").unique(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    versionNumber: integer("version_number").notNull(),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    authorUsername: text("author_username").notNull(),
    storyContent: text("story_content").notNull().default(""),
    scriptContent: text("script_content").notNull().default(""),
    summary: text("summary").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("project_versions_project_version_uidx").on(table.projectId, table.versionNumber),
    index("project_versions_project_created_idx").on(table.projectId, table.createdAt),
    check("project_versions_version_positive_chk", sql`${table.versionNumber} > 0`)
  ]
);

// ==========================================
// 6. PROJECT RELATIONS (Story <-> Script Links)
// ==========================================
export const projectRelations = pgTable(
  "project_relations",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    relatedProjectId: integer("related_project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    relationType: text("relation_type").notNull().default("ADAPTATION"),
    linkedAt: timestamp("linked_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("project_relations_unique_link_uidx").on(
      table.projectId,
      table.relatedProjectId,
      table.relationType
    ),
    index("project_relations_project_id_idx").on(table.projectId),
    index("project_relations_related_project_id_idx").on(table.relatedProjectId),
    check("project_relations_no_self_link_chk", sql`${table.projectId} <> ${table.relatedProjectId}`)
  ]
);

// ==========================================
// 7. PROJECT SHARE TOKENS (Hashed Only)
// ==========================================
export const projectShareTokens = pgTable(
  "project_share_tokens",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    createdByUserId: integer("created_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    tokenHash: text("token_hash").notNull().unique(),
    permission: sharePermissionEnum("permission").notNull().default("VIEW"),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    index("project_share_tokens_project_id_idx").on(table.projectId),
    index("project_share_tokens_expires_at_idx").on(table.expiresAt)
  ]
);

// ==========================================
// 8. COLLABORATORS
// ==========================================
export const collaborators = pgTable(
  "collaborators",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    username: text("username").notNull(),
    email: text("email"),
    role: collaboratorRoleEnum("role").notNull().default("EDITOR"),
    status: collaboratorStatusEnum("status").notNull().default("ACTIVE"),
    addedAt: timestamp("added_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("collaborators_project_user_uidx").on(table.projectId, table.userId),
    uniqueIndex("collaborators_project_username_null_user_uidx")
      .on(table.projectId, sql`lower(${table.username})`)
      .where(sql`${table.userId} IS NULL`),
    index("collaborators_project_id_idx").on(table.projectId),
    index("collaborators_user_id_idx").on(table.userId),
    index("collaborators_username_idx").on(table.username)
  ]
);

// ==========================================
// 9. INVITATIONS
// ==========================================
export const invitations = pgTable(
  "invitations",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    projectTitle: text("project_title").notNull(),
    inviterId: integer("inviter_id").references(() => users.id, { onDelete: "set null" }),
    inviterUsername: text("inviter_username").notNull(),
    targetUserId: integer("target_user_id").references(() => users.id, { onDelete: "set null" }),
    targetUsernameOrEmail: text("target_username_or_email").notNull(),
    role: collaboratorRoleEnum("role").notNull().default("EDITOR"),
    status: invitationStatusEnum("status").notNull().default("PENDING"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    index("invitations_project_id_idx").on(table.projectId),
    index("invitations_target_user_id_idx").on(table.targetUserId),
    index("invitations_target_lookup_idx").on(table.targetUsernameOrEmail, table.status),
    index("invitations_status_idx").on(table.status)
  ]
);

// ==========================================
// 10. PROJECT COMMENTS
// ==========================================
export const projectComments = pgTable(
  "project_comments",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    authorUsername: text("author_username").notNull(),
    authorEmail: text("author_email"),
    authorAvatar: text("author_avatar"),
    content: text("content").notNull(),
    sectionType: commentSectionTypeEnum("section_type").notNull().default("GENERAL"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    index("project_comments_project_created_idx").on(table.projectId, table.createdAt),
    index("project_comments_author_id_idx").on(table.authorId)
  ]
);

// ==========================================
// 11. REVIEWS
// ==========================================
export const reviews = pgTable(
  "reviews",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    author: text("author").notNull(),
    authorUsername: text("author_username"),
    authorEmail: text("author_email"),
    authorImage: text("author_image"),
    reviewTitle: text("review_title"),
    movieTitle: text("movie_title").notNull(),
    mediaTitle: text("media_title"),
    mediaPoster: text("media_poster"),
    poster: text("poster"),
    rating: integer("rating").notNull(),
    content: text("content").notNull(),
    genre: text("genre").notNull().default("General"),
    likes: integer("likes").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    index("reviews_author_id_idx").on(table.authorId),
    index("reviews_author_username_idx").on(table.authorUsername),
    index("reviews_movie_title_idx").on(table.movieTitle),
    index("reviews_created_at_idx").on(table.createdAt),
    check("reviews_rating_range_chk", sql`${table.rating} >= 1 AND ${table.rating} <= 10`),
    check("reviews_likes_non_negative_chk", sql`${table.likes} >= 0`)
  ]
);

// ==========================================
// 12. REVIEW LIKES (Duplicate Prevention)
// ==========================================
export const reviewLikes = pgTable(
  "review_likes",
  {
    id: serial("id").primaryKey(),
    reviewId: integer("review_id")
      .notNull()
      .references(() => reviews.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("review_likes_review_user_uidx").on(table.reviewId, table.userId),
    index("review_likes_review_id_idx").on(table.reviewId),
    index("review_likes_user_id_idx").on(table.userId)
  ]
);

// ==========================================
// 13. FAN POSTS (Fan Future Pitches)
// ==========================================
export const fanPosts = pgTable(
  "fan_posts",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    author: text("author").notNull(),
    authorUsername: text("author_username"),
    authorEmail: text("author_email"),
    authorImage: text("author_image"),
    franchise: text("franchise").notNull().default("Original"),
    category: text("category").notNull().default("Sequel Pitch"),
    synopsis: text("synopsis").notNull(),
    cast: text("cast").notNull().default(""),
    upvotes: integer("upvotes").notNull().default(0),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    index("fan_posts_author_id_idx").on(table.authorId),
    index("fan_posts_franchise_idx").on(table.franchise),
    index("fan_posts_created_at_idx").on(table.createdAt),
    check("fan_posts_upvotes_non_negative_chk", sql`${table.upvotes} >= 0`)
  ]
);

// ==========================================
// 14. FAN POST VOTES (Duplicate Prevention)
// ==========================================
export const fanPostVotes = pgTable(
  "fan_post_votes",
  {
    id: serial("id").primaryKey(),
    postId: integer("post_id")
      .notNull()
      .references(() => fanPosts.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("fan_post_votes_post_user_uidx").on(table.postId, table.userId),
    index("fan_post_votes_post_id_idx").on(table.postId),
    index("fan_post_votes_user_id_idx").on(table.userId)
  ]
);

// ==========================================
// 15. FAN CONCEPTS
// ==========================================
export const fanConcepts = pgTable(
  "fan_concepts",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    author: text("author").notNull(),
    authorUsername: text("author_username"),
    authorEmail: text("author_email"),
    authorImage: text("author_image"),
    universe: text("universe").notNull().default("Original"),
    type: text("type").notNull().default("Character Concept"),
    description: text("description").notNull(),
    upvotes: integer("upvotes").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    index("fan_concepts_author_id_idx").on(table.authorId),
    index("fan_concepts_universe_idx").on(table.universe),
    index("fan_concepts_created_at_idx").on(table.createdAt),
    check("fan_concepts_upvotes_non_negative_chk", sql`${table.upvotes} >= 0`)
  ]
);

// ==========================================
// 16. FAN CONCEPT VOTES (Duplicate Prevention)
// ==========================================
export const fanConceptVotes = pgTable(
  "fan_concept_votes",
  {
    id: serial("id").primaryKey(),
    conceptId: integer("concept_id")
      .notNull()
      .references(() => fanConcepts.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("fan_concept_votes_concept_user_uidx").on(table.conceptId, table.userId),
    index("fan_concept_votes_concept_id_idx").on(table.conceptId),
    index("fan_concept_votes_user_id_idx").on(table.userId)
  ]
);

// ==========================================
// Drizzle Relational Definitions
// ==========================================
export const usersRelations = relations(users, ({ many }) => ({
  passwordResetTokens: many(passwordResetTokens),
  projects: many(projects),
  collaborations: many(collaborators),
  sentInvitations: many(invitations, { relationName: "inviter" }),
  receivedInvitations: many(invitations, { relationName: "invitee" }),
  comments: many(projectComments),
  reviews: many(reviews),
  reviewLikes: many(reviewLikes),
  fanPosts: many(fanPosts),
  fanPostVotes: many(fanPostVotes),
  fanConcepts: many(fanConcepts),
  fanConceptVotes: many(fanConceptVotes)
}));

export const passwordResetTokensRelations = relations(passwordResetTokens, ({ one }) => ({
  user: one(users, {
    fields: [passwordResetTokens.userId],
    references: [users.id]
  })
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  author: one(users, {
    fields: [projects.authorId],
    references: [users.id]
  }),
  content: one(projectContents, {
    fields: [projects.id],
    references: [projectContents.projectId]
  }),
  versions: many(projectVersions),
  outgoingRelations: many(projectRelations, { relationName: "sourceProject" }),
  incomingRelations: many(projectRelations, { relationName: "targetProject" }),
  shareTokens: many(projectShareTokens),
  collaborators: many(collaborators),
  invitations: many(invitations),
  comments: many(projectComments)
}));

export const projectContentsRelations = relations(projectContents, ({ one }) => ({
  project: one(projects, {
    fields: [projectContents.projectId],
    references: [projects.id]
  }),
  lastEditedByUser: one(users, {
    fields: [projectContents.lastEditedByUserId],
    references: [users.id]
  })
}));

export const projectVersionsRelations = relations(projectVersions, ({ one }) => ({
  project: one(projects, {
    fields: [projectVersions.projectId],
    references: [projects.id]
  }),
  author: one(users, {
    fields: [projectVersions.authorId],
    references: [users.id]
  })
}));

export const projectRelationsTableRelations = relations(projectRelations, ({ one }) => ({
  project: one(projects, {
    fields: [projectRelations.projectId],
    references: [projects.id],
    relationName: "sourceProject"
  }),
  relatedProject: one(projects, {
    fields: [projectRelations.relatedProjectId],
    references: [projects.id],
    relationName: "targetProject"
  })
}));

export const projectShareTokensRelations = relations(projectShareTokens, ({ one }) => ({
  project: one(projects, {
    fields: [projectShareTokens.projectId],
    references: [projects.id]
  }),
  createdByUser: one(users, {
    fields: [projectShareTokens.createdByUserId],
    references: [users.id]
  })
}));

export const collaboratorsRelations = relations(collaborators, ({ one }) => ({
  project: one(projects, {
    fields: [collaborators.projectId],
    references: [projects.id]
  }),
  user: one(users, {
    fields: [collaborators.userId],
    references: [users.id]
  })
}));

export const invitationsRelations = relations(invitations, ({ one }) => ({
  project: one(projects, {
    fields: [invitations.projectId],
    references: [projects.id]
  }),
  inviter: one(users, {
    fields: [invitations.inviterId],
    references: [users.id],
    relationName: "inviter"
  }),
  targetUser: one(users, {
    fields: [invitations.targetUserId],
    references: [users.id],
    relationName: "invitee"
  })
}));

export const projectCommentsRelations = relations(projectComments, ({ one }) => ({
  project: one(projects, {
    fields: [projectComments.projectId],
    references: [projects.id]
  }),
  author: one(users, {
    fields: [projectComments.authorId],
    references: [users.id]
  })
}));

export const reviewsRelations = relations(reviews, ({ one, many }) => ({
  authorUser: one(users, {
    fields: [reviews.authorId],
    references: [users.id]
  }),
  likesList: many(reviewLikes)
}));

export const reviewLikesRelations = relations(reviewLikes, ({ one }) => ({
  review: one(reviews, {
    fields: [reviewLikes.reviewId],
    references: [reviews.id]
  }),
  user: one(users, {
    fields: [reviewLikes.userId],
    references: [users.id]
  })
}));

export const fanPostsRelations = relations(fanPosts, ({ one, many }) => ({
  authorUser: one(users, {
    fields: [fanPosts.authorId],
    references: [users.id]
  }),
  votes: many(fanPostVotes)
}));

export const fanPostVotesRelations = relations(fanPostVotes, ({ one }) => ({
  post: one(fanPosts, {
    fields: [fanPostVotes.postId],
    references: [fanPosts.id]
  }),
  user: one(users, {
    fields: [fanPostVotes.userId],
    references: [users.id]
  })
}));

export const fanConceptsRelations = relations(fanConcepts, ({ one, many }) => ({
  authorUser: one(users, {
    fields: [fanConcepts.authorId],
    references: [users.id]
  }),
  votes: many(fanConceptVotes)
}));

export const fanConceptVotesRelations = relations(fanConceptVotes, ({ one }) => ({
  concept: one(fanConcepts, {
    fields: [fanConceptVotes.conceptId],
    references: [fanConcepts.id]
  }),
  user: one(users, {
    fields: [fanConceptVotes.userId],
    references: [users.id]
  })
}));

// ==========================================
// Public Projection & Exported Schema Types
// (Excludes passwordHash from public response types)
// ==========================================
export type UserRecord = typeof users.$inferSelect;
export type NewUserRecord = typeof users.$inferInsert;
export type PublicUser = Omit<UserRecord, "passwordHash">;

export const publicUserColumns = {
  id: users.id,
  username: users.username,
  email: users.email,
  role: users.role,
  bio: users.bio,
  profileImage: users.profileImage,
  theme: users.theme,
  themePreset: users.themePreset,
  colorAccent: users.colorAccent,
  aiPersona: users.aiPersona,
  googleAuth: users.googleAuth,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt
} as const;

export type PasswordResetTokenRecord = typeof passwordResetTokens.$inferSelect;
export type NewPasswordResetTokenRecord = typeof passwordResetTokens.$inferInsert;

export type ProjectRecord = typeof projects.$inferSelect;
export type NewProjectRecord = typeof projects.$inferInsert;

export type ProjectContentRecord = typeof projectContents.$inferSelect;
export type NewProjectContentRecord = typeof projectContents.$inferInsert;

export type ProjectVersionRecord = typeof projectVersions.$inferSelect;
export type NewProjectVersionRecord = typeof projectVersions.$inferInsert;

export type ProjectRelationRecord = typeof projectRelations.$inferSelect;
export type NewProjectRelationRecord = typeof projectRelations.$inferInsert;

export type ProjectShareTokenRecord = typeof projectShareTokens.$inferSelect;
export type NewProjectShareTokenRecord = typeof projectShareTokens.$inferInsert;

export type CollaboratorRecord = typeof collaborators.$inferSelect;
export type NewCollaboratorRecord = typeof collaborators.$inferInsert;

export type InvitationRecord = typeof invitations.$inferSelect;
export type NewInvitationRecord = typeof invitations.$inferInsert;

export type ProjectCommentRecord = typeof projectComments.$inferSelect;
export type NewProjectCommentRecord = typeof projectComments.$inferInsert;

export type ReviewRecord = typeof reviews.$inferSelect;
export type NewReviewRecord = typeof reviews.$inferInsert;

export type ReviewLikeRecord = typeof reviewLikes.$inferSelect;
export type NewReviewLikeRecord = typeof reviewLikes.$inferInsert;

export type FanPostRecord = typeof fanPosts.$inferSelect;
export type NewFanPostRecord = typeof fanPosts.$inferInsert;

export type FanPostVoteRecord = typeof fanPostVotes.$inferSelect;
export type NewFanPostVoteRecord = typeof fanPostVotes.$inferInsert;

export type FanConceptRecord = typeof fanConcepts.$inferSelect;
export type NewFanConceptRecord = typeof fanConcepts.$inferInsert;

export type FanConceptVoteRecord = typeof fanConceptVotes.$inferSelect;
export type NewFanConceptVoteRecord = typeof fanConceptVotes.$inferInsert;
