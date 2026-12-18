-- Local search over what is stored: subject, sender and recipients (names and addresses).
-- Accent-insensitive; `account` and `id` are only keys back to `messages`.
CREATE VIRTUAL TABLE message_search USING fts5(
    account UNINDEXED, id UNINDEXED, subject, sender, recipients,
    tokenize = 'unicode61 remove_diacritics 2'
);

INSERT INTO message_search (account, id, subject, sender, recipients)
SELECT account, id, coalesce(subject, ''),
    coalesce(json_extract(sender, '$[0]'), '') || ' ' || coalesce(json_extract(sender, '$[1]'), ''),
    coalesce((SELECT group_concat(coalesce(json_extract(value, '$[0]'), '') || ' ' || json_extract(value, '$[1]'), ' ')
              FROM (SELECT value FROM json_each(to_list) UNION ALL SELECT value FROM json_each(cc_list))), '')
FROM messages;

-- Also fires on cascade, so removing an account leaves nothing behind in the index.
CREATE TRIGGER message_search_cleanup AFTER DELETE ON messages BEGIN
    DELETE FROM message_search WHERE account = old.account AND id = old.id;
END;
