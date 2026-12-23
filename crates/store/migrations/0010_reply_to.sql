-- Where the sender asks to be answered: JSON as `to_list`. NULL in the messages kept before this,
-- which are not downloaded again: the server is asked when one is answered.
ALTER TABLE messages ADD COLUMN reply_to TEXT;
