-- FTS5 cannot look a row up by an UNINDEXED column: each save scanned the whole index. Now a row of
-- the index has the rowid of its message.
-- shortcut: VACUUM may renumber `messages`, rebuild this index after it if one is ever run.
DROP TRIGGER message_search_cleanup;
ALTER TABLE message_search RENAME TO old_search;
CREATE VIRTUAL TABLE message_search USING fts5(
    subject, sender, recipients, body,
    tokenize = 'unicode61 remove_diacritics 2'
);
INSERT OR REPLACE INTO message_search (rowid, subject, sender, recipients, body)
SELECT m.rowid, s.subject, s.sender, s.recipients, s.body
FROM old_search s JOIN messages m ON m.account = s.account AND m.id = s.id;
DROP TABLE old_search;
CREATE TRIGGER message_search_cleanup AFTER DELETE ON messages BEGIN
    DELETE FROM message_search WHERE rowid = old.rowid;
END;
