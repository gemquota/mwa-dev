ALTER TABLE cloths ADD COLUMN nested_w REAL;
--> statement-breakpoint
ALTER TABLE cloths ADD COLUMN nested_h REAL;
--> statement-breakpoint
UPDATE cloths SET tile_w = 2 WHERE tile_w < 2;
--> statement-breakpoint
UPDATE cloths SET tile_h = 1.5 WHERE tile_h < 1.5;
