-- Email senders configured by the system owner
CREATE TABLE email_provider (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, provider_type VARCHAR(20) NOT NULL,
  from_address VARCHAR(190) NOT NULL, from_name VARCHAR(100), settings JSON, secrets_cipher TEXT,
  default_sender BOOLEAN NOT NULL DEFAULT FALSE, active BOOLEAN NOT NULL DEFAULT TRUE,
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE platform_option (option_key VARCHAR(60) PRIMARY KEY, option_value VARCHAR(200) NOT NULL);
INSERT INTO platform_option VALUES ('signup.verifyEmail', 'true');

CREATE TABLE email_verification (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(190) NOT NULL, code_hash CHAR(64) NOT NULL, token_hash CHAR(64),
  attempts INT NOT NULL DEFAULT 0, ip_address VARCHAR(45), created_at DATETIME(6) NOT NULL, expires_at DATETIME(6) NOT NULL,
  KEY ix_verification (email, created_at), KEY ix_verification_ip (ip_address, created_at)
);

-- Reselling: prepaid email credits per organisation
CREATE TABLE tenant_email (
  tenant_id BIGINT PRIMARY KEY, enabled BOOLEAN NOT NULL DEFAULT FALSE, provider_id BIGINT NULL, balance BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY (tenant_id) REFERENCES tenant(id), FOREIGN KEY (provider_id) REFERENCES email_provider(id)
);
CREATE TABLE email_credit (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, change_amount BIGINT NOT NULL, price DECIMAL(19,2), currency CHAR(3),
  note VARCHAR(200), created_by VARCHAR(190), created_at DATETIME(6) NOT NULL, KEY ix_credit (tenant_id, created_at)
);
CREATE TABLE email_campaign (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, subject VARCHAR(200) NOT NULL,
  body TEXT NOT NULL, audience VARCHAR(20) NOT NULL, total INT NOT NULL, sent INT NOT NULL DEFAULT 0, failed INT NOT NULL DEFAULT 0,
  status VARCHAR(12) NOT NULL, last_error VARCHAR(300),
  uuid CHAR(36), created_at DATETIME(6), updated_at DATETIME(6), deleted_at DATETIME(6), created_by VARCHAR(190), updated_by VARCHAR(190), deleted_by VARCHAR(190), is_deleted BOOLEAN NOT NULL DEFAULT FALSE
);
ALTER TABLE party ADD email_opt_out BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'PLT' mc,'PLT.EMAIL' code,'Email Providers' name,'/platform/email' route,8 ord
      UNION ALL SELECT 'PLT','PLT.RESELL','Email Reselling','/platform/email-credits',9
      UNION ALL SELECT 'CUS','COM.BULK','Bulk Email','/bulk-email',5) x ON x.mc = m.code;
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PLT.EMAIL','VIEW,EDIT'),('PLT.RESELL','VIEW,EDIT'),('COM.BULK','VIEW,CREATE');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
