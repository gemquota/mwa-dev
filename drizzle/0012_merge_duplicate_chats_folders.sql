UPDATE nodes
SET folder_id = (
  SELECT f.parent_id FROM folders f WHERE f.id = nodes.folder_id
)
WHERE folder_id IN (
  SELECT id FROM folders
  WHERE lower(name) IN ('side chats', 'all chats') AND parent_id IS NOT NULL
);
--> statement-breakpoint
UPDATE folders
SET parent_id = (
  SELECT p.parent_id FROM folders p WHERE p.id = folders.parent_id
)
WHERE parent_id IN (
    SELECT id FROM folders
    WHERE lower(name) IN ('side chats', 'all chats') AND parent_id IS NOT NULL
  )
  AND lower(name) NOT IN ('side chats', 'all chats');
--> statement-breakpoint
DELETE FROM folders
WHERE lower(name) IN ('side chats', 'all chats') AND parent_id IS NOT NULL;
--> statement-breakpoint
UPDATE folders
SET name = 'Chats'
WHERE lower(name) IN ('side chats', 'all chats') AND parent_id IS NULL;
