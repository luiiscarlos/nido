-- Conversation and excerpt, for the message list.
ALTER TABLE messages ADD COLUMN thread_id TEXT;
ALTER TABLE messages ADD COLUMN snippet TEXT;
-- Same expression the queries use for the conversation key, or the index would not apply.
CREATE INDEX messages_by_thread ON messages (account, COALESCE(thread_id, id));

-- Existing rows have neither. Forgetting the cursors makes the next sync download everything
-- again, which fills them in.
DELETE FROM sync_state;
