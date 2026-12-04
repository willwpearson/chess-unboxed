ALTER TABLE "games" ADD COLUMN "rematch_offered_by" uuid;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "rematch_game_id" uuid;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_rematch_offered_by_users_id_fk" FOREIGN KEY ("rematch_offered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_rematch_game_id_games_id_fk" FOREIGN KEY ("rematch_game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;