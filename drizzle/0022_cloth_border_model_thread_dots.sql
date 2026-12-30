ALTER TABLE cloths ADD COLUMN thread_dots INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
UPDATE cloths SET tile_w = 1, tile_h = 1
WHERE tile_w = 2 AND tile_h = 1.5
  AND NOT EXISTS (SELECT 1 FROM cloths AS child WHERE child.parent_id = cloths.id)
  AND NOT EXISTS (
    SELECT 1 FROM nodes
    WHERE nodes.kind = 'chat'
      AND CAST(json_extract(nodes.meta, '$.clothId') AS INTEGER) = cloths.id
      AND json_extract(nodes.meta, '$.loomTier') IS NULL
  );
