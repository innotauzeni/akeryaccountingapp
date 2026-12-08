CREATE TABLE password_reset (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(190) NOT NULL, user_id BIGINT NULL, code_hash CHAR(64) NOT NULL,
  attempts INT NOT NULL DEFAULT 0, used BOOLEAN NOT NULL DEFAULT FALSE, ip_address VARCHAR(45),
  created_at DATETIME(6) NOT NULL, expires_at DATETIME(6) NOT NULL,
  KEY ix_reset_email (email, id), KEY ix_reset_ip (ip_address, created_at)
);
-- What each computer has done lately, to slow down guessing and mass sign-ups.
CREATE TABLE throttle_event (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, kind VARCHAR(10) NOT NULL, ip_address VARCHAR(45) NOT NULL, created_at DATETIME(6) NOT NULL,
  KEY ix_throttle (kind, ip_address, created_at)
);
