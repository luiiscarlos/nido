-- The colour of a label, as `#rrggbb`. NULL without one, and until the next sync brings it.
ALTER TABLE mailboxes ADD COLUMN color TEXT;
