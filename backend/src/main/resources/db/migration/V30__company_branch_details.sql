-- What a company and a branch put on official documents.
ALTER TABLE company ADD trading_name VARCHAR(150) NULL, ADD bp_number VARCHAR(40) NULL, ADD tax_clearance VARCHAR(40) NULL,
  ADD tax_clearance_expiry DATE NULL, ADD trade_licence VARCHAR(40) NULL;
ALTER TABLE branch ADD trading_name VARCHAR(150) NULL, ADD phone VARCHAR(60) NULL, ADD alt_phone VARCHAR(60) NULL,
  ADD email VARCHAR(190) NULL, ADD alt_email VARCHAR(190) NULL;
