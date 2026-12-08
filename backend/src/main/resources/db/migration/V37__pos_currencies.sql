-- A till can take other currencies besides the base one, each into its own cash account and counted on its own.
CREATE TABLE pos_till_cash (
  till_id BIGINT NOT NULL, currency_code CHAR(3) NOT NULL, account_id BIGINT NOT NULL,
  PRIMARY KEY (till_id, currency_code), FOREIGN KEY (till_id) REFERENCES pos_till(id), FOREIGN KEY (account_id) REFERENCES account(id)
);
CREATE TABLE pos_shift_cash (
  shift_id BIGINT NOT NULL, currency_code CHAR(3) NOT NULL, opening DECIMAL(19,4) NOT NULL DEFAULT 0,
  expected DECIMAL(19,4), counted DECIMAL(19,4), difference DECIMAL(19,4), journal_id BIGINT,
  PRIMARY KEY (shift_id, currency_code), FOREIGN KEY (shift_id) REFERENCES pos_shift(id), FOREIGN KEY (journal_id) REFERENCES journal(id)
);
INSERT INTO pos_shift_cash (shift_id, currency_code, opening, expected, counted, difference, journal_id)
SELECT s.id, c.base_currency, s.opening_float, s.expected, s.counted, s.difference, s.journal_id
FROM pos_shift s JOIN pos_till t ON t.id = s.till_id JOIN company c ON c.id = t.company_id;

ALTER TABLE pos_sale ADD currency_code CHAR(3) NULL;
UPDATE pos_sale s JOIN trade_document d ON d.id = s.invoice_id SET s.currency_code = d.currency_code;
ALTER TABLE pos_sale MODIFY currency_code CHAR(3) NOT NULL;

ALTER TABLE pos_shift DROP FOREIGN KEY pos_shift_ibfk_2;
ALTER TABLE pos_shift DROP COLUMN opening_float, DROP COLUMN expected, DROP COLUMN counted, DROP COLUMN difference, DROP COLUMN journal_id;
