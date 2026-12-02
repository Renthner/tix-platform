ALTER TYPE "public"."media_asset_kind" ADD VALUE 'VENUE_MODEL' BEFORE 'TICKET_BACKGROUND';--> statement-breakpoint
ALTER TABLE "seat_maps" ADD COLUMN "view_3d" jsonb;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "seat_view_3d_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.seat_maps_view3d_bump_public_map() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.events SET public_map_generation = nextval('public.public_map_generation_seq')
    WHERE seat_map_id = NEW.id;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER events_seat_view_3d_bump_public_map
  BEFORE UPDATE OF seat_view_3d_enabled ON "events"
  FOR EACH ROW WHEN (OLD.seat_view_3d_enabled IS DISTINCT FROM NEW.seat_view_3d_enabled)
  EXECUTE FUNCTION public.events_currency_bump_public_map();
--> statement-breakpoint
CREATE TRIGGER seat_maps_view_3d_bump_public_map
  AFTER UPDATE OF view_3d ON "seat_maps"
  FOR EACH ROW WHEN (OLD.view_3d IS DISTINCT FROM NEW.view_3d)
  EXECUTE FUNCTION public.seat_maps_view3d_bump_public_map();
