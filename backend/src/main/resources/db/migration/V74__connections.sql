-- A saved connection to another system: its base address and the headers it needs, written once. A webhook picks one and gives only the path.
CREATE TABLE integration_endpoint (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL, base_url VARCHAR(300) NOT NULL,
  headers_cipher TEXT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_endpoint_name (company_id, name)
);
ALTER TABLE webhook ADD COLUMN endpoint_id BIGINT NULL, ADD COLUMN path VARCHAR(300) NULL;
