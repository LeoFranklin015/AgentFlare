ALTER TABLE oauth_pending ADD COLUMN permission TEXT;
ALTER TABLE connections ADD COLUMN permission TEXT;
ALTER TABLE payments ADD COLUMN chain_id INTEGER;
