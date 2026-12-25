-- The picture of a signature (a logo or a photo), as it goes in the message: checked before and
-- never trusted from the window. At most one per signature.
ALTER TABLE signatures ADD COLUMN image_type TEXT;
ALTER TABLE signatures ADD COLUMN image BLOB;
-- A file of a queued message can go inside it, shown by the HTML through `cid:`: the picture of a
-- signature. `NULL` is a file to download, as it has always been.
ALTER TABLE outbox_files ADD COLUMN content_id TEXT;
