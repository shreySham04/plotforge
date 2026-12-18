CREATE TYPE "public"."collaborator_role" AS ENUM('EDITOR', 'COMMENTER', 'VIEWER');--> statement-breakpoint
CREATE TYPE "public"."collaborator_status" AS ENUM('ACTIVE', 'PENDING');--> statement-breakpoint
CREATE TYPE "public"."comment_section_type" AS ENUM('STORY', 'SCRIPT', 'GENERAL');--> statement-breakpoint
CREATE TYPE "public"."invitation_status" AS ENUM('PENDING', 'ACCEPTED', 'DECLINED');--> statement-breakpoint
CREATE TYPE "public"."project_status" AS ENUM('DRAFT', 'IN_PROGRESS', 'REVIEW', 'COMPLETED');--> statement-breakpoint
CREATE TYPE "public"."project_type" AS ENUM('STORY', 'SCRIPT', 'SERIES');--> statement-breakpoint
CREATE TYPE "public"."share_permission" AS ENUM('VIEW', 'COMMENT');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('OWNER', 'ADMIN', 'WRITER', 'COLLABORATOR', 'READER');--> statement-breakpoint
CREATE TABLE "collaborators" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"user_id" integer,
	"username" text NOT NULL,
	"email" text,
	"role" "collaborator_role" DEFAULT 'EDITOR' NOT NULL,
	"status" "collaborator_status" DEFAULT 'ACTIVE' NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fan_concept_votes" (
	"id" serial PRIMARY KEY NOT NULL,
	"concept_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fan_concepts" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"author_id" integer,
	"author" text NOT NULL,
	"author_username" text,
	"author_email" text,
	"author_image" text,
	"universe" text DEFAULT 'Original' NOT NULL,
	"type" text DEFAULT 'Character Concept' NOT NULL,
	"description" text NOT NULL,
	"upvotes" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fan_post_votes" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fan_posts" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"author_id" integer,
	"author" text NOT NULL,
	"author_username" text,
	"author_email" text,
	"author_image" text,
	"franchise" text DEFAULT 'Original' NOT NULL,
	"category" text DEFAULT 'Sequel Pitch' NOT NULL,
	"synopsis" text NOT NULL,
	"cast" text DEFAULT '' NOT NULL,
	"upvotes" integer DEFAULT 0 NOT NULL,
	"tags" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"project_title" text NOT NULL,
	"inviter_id" integer,
	"inviter_username" text NOT NULL,
	"target_user_id" integer,
	"target_username_or_email" text NOT NULL,
	"role" "collaborator_role" DEFAULT 'EDITOR' NOT NULL,
	"status" "invitation_status" DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "password_reset_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "password_reset_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "project_comments" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"author_id" integer,
	"author_username" text NOT NULL,
	"author_email" text,
	"author_avatar" text,
	"content" text NOT NULL,
	"section_type" "comment_section_type" DEFAULT 'GENERAL' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_contents" (
	"project_id" integer PRIMARY KEY NOT NULL,
	"story_content" text DEFAULT '' NOT NULL,
	"script_content" text DEFAULT '' NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_edited_by_user_id" integer,
	"last_edited_by" text,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_relations" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"related_project_id" integer NOT NULL,
	"relation_type" text DEFAULT 'ADAPTATION' NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_share_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"created_by_user_id" integer,
	"token_hash" text NOT NULL,
	"permission" "share_permission" DEFAULT 'VIEW' NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_share_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "project_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"external_id" text,
	"project_id" integer NOT NULL,
	"version_number" integer NOT NULL,
	"author_id" integer,
	"author_username" text NOT NULL,
	"story_content" text DEFAULT '' NOT NULL,
	"script_content" text DEFAULT '' NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_versions_external_id_unique" UNIQUE("external_id")
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"logline" text,
	"genre" text,
	"type" "project_type" DEFAULT 'STORY' NOT NULL,
	"status" "project_status" DEFAULT 'DRAFT' NOT NULL,
	"author_id" integer NOT NULL,
	"author_username" text NOT NULL,
	"author_email" text,
	"is_public" boolean DEFAULT true NOT NULL,
	"cover_image" text,
	"tags" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_likes" (
	"id" serial PRIMARY KEY NOT NULL,
	"review_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"author_id" integer,
	"author" text NOT NULL,
	"author_username" text,
	"author_email" text,
	"author_image" text,
	"review_title" text,
	"movie_title" text NOT NULL,
	"media_title" text,
	"media_poster" text,
	"poster" text,
	"rating" integer NOT NULL,
	"content" text NOT NULL,
	"genre" text DEFAULT 'General' NOT NULL,
	"likes" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text DEFAULT '' NOT NULL,
	"role" "user_role" DEFAULT 'WRITER' NOT NULL,
	"bio" text,
	"profile_image" text,
	"theme" text DEFAULT 'dark' NOT NULL,
	"theme_preset" text DEFAULT 'cyber-amber' NOT NULL,
	"color_accent" text DEFAULT '#f59e0b' NOT NULL,
	"ai_persona" text DEFAULT 'screenplay_editor' NOT NULL,
	"google_auth" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "collaborators" ADD CONSTRAINT "collaborators_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collaborators" ADD CONSTRAINT "collaborators_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fan_concept_votes" ADD CONSTRAINT "fan_concept_votes_concept_id_fan_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."fan_concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fan_concept_votes" ADD CONSTRAINT "fan_concept_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fan_concepts" ADD CONSTRAINT "fan_concepts_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fan_post_votes" ADD CONSTRAINT "fan_post_votes_post_id_fan_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."fan_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fan_post_votes" ADD CONSTRAINT "fan_post_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fan_posts" ADD CONSTRAINT "fan_posts_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_inviter_id_users_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_comments" ADD CONSTRAINT "project_comments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_comments" ADD CONSTRAINT "project_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_contents" ADD CONSTRAINT "project_contents_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_contents" ADD CONSTRAINT "project_contents_last_edited_by_user_id_users_id_fk" FOREIGN KEY ("last_edited_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_relations" ADD CONSTRAINT "project_relations_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_relations" ADD CONSTRAINT "project_relations_related_project_id_projects_id_fk" FOREIGN KEY ("related_project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_share_tokens" ADD CONSTRAINT "project_share_tokens_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_share_tokens" ADD CONSTRAINT "project_share_tokens_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_versions" ADD CONSTRAINT "project_versions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_versions" ADD CONSTRAINT "project_versions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_likes" ADD CONSTRAINT "review_likes_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_likes" ADD CONSTRAINT "review_likes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collaborators_project_user_uidx" ON "collaborators" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "collaborators_project_id_idx" ON "collaborators" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "collaborators_user_id_idx" ON "collaborators" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "collaborators_username_idx" ON "collaborators" USING btree ("username");--> statement-breakpoint
CREATE UNIQUE INDEX "fan_concept_votes_concept_user_uidx" ON "fan_concept_votes" USING btree ("concept_id","user_id");--> statement-breakpoint
CREATE INDEX "fan_concept_votes_concept_id_idx" ON "fan_concept_votes" USING btree ("concept_id");--> statement-breakpoint
CREATE INDEX "fan_concept_votes_user_id_idx" ON "fan_concept_votes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "fan_concepts_author_id_idx" ON "fan_concepts" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "fan_concepts_universe_idx" ON "fan_concepts" USING btree ("universe");--> statement-breakpoint
CREATE INDEX "fan_concepts_created_at_idx" ON "fan_concepts" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "fan_post_votes_post_user_uidx" ON "fan_post_votes" USING btree ("post_id","user_id");--> statement-breakpoint
CREATE INDEX "fan_post_votes_post_id_idx" ON "fan_post_votes" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "fan_post_votes_user_id_idx" ON "fan_post_votes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "fan_posts_author_id_idx" ON "fan_posts" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "fan_posts_franchise_idx" ON "fan_posts" USING btree ("franchise");--> statement-breakpoint
CREATE INDEX "fan_posts_created_at_idx" ON "fan_posts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "invitations_project_id_idx" ON "invitations" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "invitations_target_user_id_idx" ON "invitations" USING btree ("target_user_id");--> statement-breakpoint
CREATE INDEX "invitations_target_lookup_idx" ON "invitations" USING btree ("target_username_or_email","status");--> statement-breakpoint
CREATE INDEX "invitations_status_idx" ON "invitations" USING btree ("status");--> statement-breakpoint
CREATE INDEX "password_reset_tokens_user_id_idx" ON "password_reset_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "password_reset_tokens_expires_at_idx" ON "password_reset_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "project_comments_project_created_idx" ON "project_comments" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "project_comments_author_id_idx" ON "project_comments" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "project_contents_last_edited_by_user_id_idx" ON "project_contents" USING btree ("last_edited_by_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_relations_unique_link_uidx" ON "project_relations" USING btree ("project_id","related_project_id","relation_type");--> statement-breakpoint
CREATE INDEX "project_relations_project_id_idx" ON "project_relations" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_relations_related_project_id_idx" ON "project_relations" USING btree ("related_project_id");--> statement-breakpoint
CREATE INDEX "project_share_tokens_project_id_idx" ON "project_share_tokens" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_share_tokens_expires_at_idx" ON "project_share_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_versions_project_version_uidx" ON "project_versions" USING btree ("project_id","version_number");--> statement-breakpoint
CREATE INDEX "project_versions_project_created_idx" ON "project_versions" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "projects_author_id_idx" ON "projects" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "projects_author_username_idx" ON "projects" USING btree ("author_username");--> statement-breakpoint
CREATE INDEX "projects_public_updated_idx" ON "projects" USING btree ("is_public","updated_at");--> statement-breakpoint
CREATE INDEX "projects_type_idx" ON "projects" USING btree ("type");--> statement-breakpoint
CREATE UNIQUE INDEX "review_likes_review_user_uidx" ON "review_likes" USING btree ("review_id","user_id");--> statement-breakpoint
CREATE INDEX "review_likes_review_id_idx" ON "review_likes" USING btree ("review_id");--> statement-breakpoint
CREATE INDEX "review_likes_user_id_idx" ON "review_likes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "reviews_author_id_idx" ON "reviews" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "reviews_author_username_idx" ON "reviews" USING btree ("author_username");--> statement-breakpoint
CREATE INDEX "reviews_movie_title_idx" ON "reviews" USING btree ("movie_title");--> statement-breakpoint
CREATE INDEX "reviews_created_at_idx" ON "reviews" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "users_role_idx" ON "users" USING btree ("role");--> statement-breakpoint
CREATE INDEX "users_created_at_idx" ON "users" USING btree ("created_at");