-- A webhook can carry headers the other system asks for, such as its own key. They are kept encrypted and never shown again.
ALTER TABLE webhook ADD COLUMN headers_cipher TEXT NULL;
