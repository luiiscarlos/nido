-- When a message went into the outbox, in Unix seconds. NULL in the ones kept before this.
ALTER TABLE outbox ADD COLUMN queued_at INTEGER;
