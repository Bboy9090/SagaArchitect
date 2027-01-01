ALTER TABLE "factions" ALTER COLUMN "allies" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "factions" ALTER COLUMN "allies" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "factions" ALTER COLUMN "enemies" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "factions" ALTER COLUMN "enemies" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "generated_stories" ALTER COLUMN "featured_characters" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "generated_stories" ALTER COLUMN "featured_characters" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "generated_stories" ALTER COLUMN "featured_factions" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "generated_stories" ALTER COLUMN "featured_factions" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "generated_stories" ALTER COLUMN "featured_locations" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "generated_stories" ALTER COLUMN "featured_locations" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "lore_rules" ALTER COLUMN "applies_to" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "lore_rules" ALTER COLUMN "applies_to" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "story_arcs" ALTER COLUMN "involved_characters" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "story_arcs" ALTER COLUMN "involved_characters" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "story_arcs" ALTER COLUMN "involved_factions" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "story_arcs" ALTER COLUMN "involved_factions" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "timeline_events" ALTER COLUMN "affected_characters" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "timeline_events" ALTER COLUMN "affected_characters" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "timeline_events" ALTER COLUMN "affected_factions" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "timeline_events" ALTER COLUMN "affected_factions" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "timeline_events" ALTER COLUMN "affected_locations" SET DATA TYPE text[];--> statement-breakpoint
ALTER TABLE "timeline_events" ALTER COLUMN "affected_locations" SET DEFAULT ARRAY[]::text[];