-- The mail server confirmed that the message comes from the domain it says (DMARC). 0 also for what
-- was kept before nido asked for it.
ALTER TABLE messages ADD COLUMN verified INTEGER NOT NULL DEFAULT 0;
