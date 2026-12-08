-- Lines taken from bank statements, and the ledger entries each one stands for. amount: money in is positive.
CREATE TABLE bank_statement_line (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, account_id BIGINT NOT NULL,
  line_date DATE NOT NULL, description VARCHAR(250) NOT NULL, reference VARCHAR(100) NOT NULL DEFAULT '',
  amount DECIMAL(19,4) NOT NULL, fingerprint CHAR(64) NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'OPEN',
  posted_account_id BIGINT NULL, created_by VARCHAR(190), created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_statement_line (company_id, account_id, fingerprint),
  FOREIGN KEY (company_id) REFERENCES company(id), FOREIGN KEY (account_id) REFERENCES account(id)
);
CREATE TABLE bank_statement_match (
  statement_line_id BIGINT NOT NULL, journal_line_id BIGINT NOT NULL, tenant_id BIGINT NOT NULL,
  PRIMARY KEY (statement_line_id, journal_line_id), UNIQUE KEY uk_match_entry (journal_line_id),
  FOREIGN KEY (statement_line_id) REFERENCES bank_statement_line(id) ON DELETE CASCADE,
  FOREIGN KEY (journal_line_id) REFERENCES journal_line(id)
);
