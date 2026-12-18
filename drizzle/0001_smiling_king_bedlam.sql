ALTER TABLE "users" DROP CONSTRAINT "users_username_unique";--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_email_unique";--> statement-breakpoint
ALTER TABLE "projects" DROP CONSTRAINT "projects_author_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "author_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collaborators_project_username_null_user_uidx" ON "collaborators" USING btree ("project_id",lower("username")) WHERE "collaborators"."user_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_lower_uidx" ON "users" USING btree (lower("username"));--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_uidx" ON "users" USING btree (lower("email"));--> statement-breakpoint
ALTER TABLE "fan_concepts" ADD CONSTRAINT "fan_concepts_upvotes_non_negative_chk" CHECK ("fan_concepts"."upvotes" >= 0);--> statement-breakpoint
ALTER TABLE "fan_posts" ADD CONSTRAINT "fan_posts_upvotes_non_negative_chk" CHECK ("fan_posts"."upvotes" >= 0);--> statement-breakpoint
ALTER TABLE "project_contents" ADD CONSTRAINT "project_contents_version_positive_chk" CHECK ("project_contents"."version" > 0);--> statement-breakpoint
ALTER TABLE "project_relations" ADD CONSTRAINT "project_relations_no_self_link_chk" CHECK ("project_relations"."project_id" <> "project_relations"."related_project_id");--> statement-breakpoint
ALTER TABLE "project_versions" ADD CONSTRAINT "project_versions_version_positive_chk" CHECK ("project_versions"."version_number" > 0);--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_range_chk" CHECK ("reviews"."rating" >= 1 AND "reviews"."rating" <= 10);--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_likes_non_negative_chk" CHECK ("reviews"."likes" >= 0);