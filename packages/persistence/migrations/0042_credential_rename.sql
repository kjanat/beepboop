-- Unrenamed versions use their current alias as authenticated encryption data.
ALTER TABLE credentials ADD COLUMN binding_alias TEXT;
