UPDATE space_registry SET name = 'Mwa' WHERE slug = 'muse' AND name = 'Muse';
--> statement-breakpoint
UPDATE space_registry SET description = 'Mwa — a Muse workspace hub recreating chat, spaces, feed, ideas, goals, connectors, library and chat management with nested folder organisation.' WHERE slug = 'muse' AND description_source != 'user' AND description LIKE 'A Muse workspace hub%';
--> statement-breakpoint
UPDATE nodes SET title = 'Mwa' WHERE kind = 'space' AND title = 'Muse' AND (external_key = 'muse' OR external_key LIKE '%:muse' OR meta LIKE '%"slug":"muse"%');
--> statement-breakpoint
UPDATE nodes SET body = 'Mwa — a Muse workspace hub recreating chat, spaces, feed, ideas, goals, connectors, library and chat management with nested folder organisation.' WHERE kind = 'space' AND (external_key = 'muse' OR external_key LIKE '%:muse' OR meta LIKE '%"slug":"muse"%') AND body LIKE 'A Muse workspace hub%';
