-- Display name on the mail an account sends; NULL sends only the address.
ALTER TABLE accounts ADD COLUMN sender_name TEXT;
