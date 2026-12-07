CREATE TABLE tenant (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  country_code CHAR(2) NOT NULL DEFAULT 'ZW',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(6) NOT NULL
);
CREATE TABLE company (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  code VARCHAR(20) NOT NULL,
  name VARCHAR(150) NOT NULL,
  base_currency CHAR(3) NOT NULL,
  tax_number VARCHAR(40),
  vat_number VARCHAR(40),
  address VARCHAR(300),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_company (tenant_id, code),
  FOREIGN KEY (tenant_id) REFERENCES tenant(id)
);
CREATE TABLE branch (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  company_id BIGINT NOT NULL,
  code VARCHAR(20) NOT NULL,
  name VARCHAR(150) NOT NULL,
  head_office BOOLEAN NOT NULL DEFAULT FALSE,
  address VARCHAR(300),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_branch (company_id, code),
  FOREIGN KEY (company_id) REFERENCES company(id)
);
CREATE TABLE app_user (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  email VARCHAR(190) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  failed_logins INT NOT NULL DEFAULT 0,
  locked_until DATETIME(6),
  UNIQUE KEY uk_user_email (email),
  FOREIGN KEY (tenant_id) REFERENCES tenant(id)
);

-- Menu catalogue: platform wide
CREATE TABLE section_module (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  sort_order INT NOT NULL
);
CREATE TABLE system_module (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  section_id BIGINT NOT NULL,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  icon VARCHAR(10),
  sort_order INT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY (section_id) REFERENCES section_module(id)
);
CREATE TABLE sub_module (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  module_id BIGINT NOT NULL,
  code VARCHAR(60) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  route VARCHAR(120) NOT NULL,
  sort_order INT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY (module_id) REFERENCES system_module(id)
);
CREATE TABLE sub_module_action (
  sub_module_id BIGINT NOT NULL,
  action VARCHAR(20) NOT NULL,
  PRIMARY KEY (sub_module_id, action),
  FOREIGN KEY (sub_module_id) REFERENCES sub_module(id)
);

CREATE TABLE role (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(250),
  system_role BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY uk_role (tenant_id, name)
);
CREATE TABLE role_permission (
  role_id BIGINT NOT NULL,
  permission VARCHAR(90) NOT NULL,
  PRIMARY KEY (role_id, permission),
  FOREIGN KEY (role_id) REFERENCES role(id) ON DELETE CASCADE
);
CREATE TABLE user_branch_access (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  company_id BIGINT NOT NULL,
  branch_id BIGINT NULL COMMENT 'NULL = every branch of the company',
  role_id BIGINT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES app_user(id),
  FOREIGN KEY (company_id) REFERENCES company(id),
  FOREIGN KEY (branch_id) REFERENCES branch(id),
  FOREIGN KEY (role_id) REFERENCES role(id),
  KEY ix_access_user (user_id)
);
CREATE TABLE user_session (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  refresh_hash CHAR(64) NOT NULL UNIQUE,
  device_id VARCHAR(64),
  ip_address VARCHAR(45),
  user_agent VARCHAR(400),
  created_at DATETIME(6) NOT NULL,
  last_seen_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE user_device (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  device_id VARCHAR(64) NOT NULL,
  label VARCHAR(100),
  browser VARCHAR(60),
  os VARCHAR(60),
  device_type VARCHAR(20),
  first_seen_at DATETIME(6) NOT NULL,
  last_seen_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_device (user_id, device_id)
);

-- Logs. One wide table per kind, with the same client columns.
CREATE TABLE audit_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  company_id BIGINT, branch_id BIGINT,
  user_id BIGINT, user_email VARCHAR(190),
  action VARCHAR(30) NOT NULL,
  entity VARCHAR(60) NOT NULL,
  entity_id VARCHAR(40),
  old_value JSON, new_value JSON,
  ip_address VARCHAR(45), device_id VARCHAR(64), user_agent VARCHAR(400),
  latitude DECIMAL(9,6), longitude DECIMAL(9,6),
  created_at DATETIME(6) NOT NULL,
  KEY ix_audit (tenant_id, created_at)
);
CREATE TABLE login_history (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  user_id BIGINT, user_email VARCHAR(190),
  event VARCHAR(30) NOT NULL,
  ip_address VARCHAR(45), device_id VARCHAR(64), user_agent VARCHAR(400),
  latitude DECIMAL(9,6), longitude DECIMAL(9,6),
  created_at DATETIME(6) NOT NULL,
  KEY ix_login (tenant_id, created_at)
);
CREATE TABLE page_visit_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  company_id BIGINT, branch_id BIGINT,
  user_id BIGINT, user_email VARCHAR(190),
  route VARCHAR(250) NOT NULL,
  duration_ms BIGINT,
  ip_address VARCHAR(45), device_id VARCHAR(64), user_agent VARCHAR(400),
  latitude DECIMAL(9,6), longitude DECIMAL(9,6),
  created_at DATETIME(6) NOT NULL,
  KEY ix_visit (tenant_id, created_at)
);
CREATE TABLE system_error_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL COMMENT '0 = before sign in',
  correlation_id CHAR(36) NOT NULL,
  source VARCHAR(10) NOT NULL,
  severity VARCHAR(10) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  stack_trace TEXT,
  endpoint VARCHAR(250),
  user_id BIGINT, user_email VARCHAR(190),
  company_id BIGINT, branch_id BIGINT,
  status VARCHAR(15) NOT NULL DEFAULT 'NEW',
  notes VARCHAR(1000),
  created_at DATETIME(6) NOT NULL,
  KEY ix_error (tenant_id, created_at),
  KEY ix_error_ref (correlation_id)
);

CREATE TABLE setting_definition (
  setting_key VARCHAR(80) PRIMARY KEY,
  group_name VARCHAR(40) NOT NULL,
  label VARCHAR(100) NOT NULL,
  value_type VARCHAR(10) NOT NULL,
  default_value TEXT,
  sort_order INT NOT NULL
);
CREATE TABLE setting_value (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  company_id BIGINT NOT NULL DEFAULT 0,
  branch_id BIGINT NOT NULL DEFAULT 0,
  setting_key VARCHAR(80) NOT NULL,
  setting_value MEDIUMTEXT,
  UNIQUE KEY uk_setting (tenant_id, company_id, branch_id, setting_key),
  FOREIGN KEY (setting_key) REFERENCES setting_definition(setting_key)
);
