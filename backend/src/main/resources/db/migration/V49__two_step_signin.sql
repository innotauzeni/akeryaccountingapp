-- Two-step sign-in with an authenticator app (time-based codes), recovery codes, and the short-lived step between password and code.
CREATE TABLE user_mfa (
  user_id BIGINT NOT NULL PRIMARY KEY, secret_cipher VARCHAR(300) NOT NULL, enabled TINYINT(1) NOT NULL DEFAULT 0,
  last_step BIGINT NOT NULL DEFAULT 0, created_at DATETIME(6) NOT NULL, enabled_at DATETIME(6) NULL
);
CREATE TABLE user_recovery_code (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, user_id BIGINT NOT NULL, code_hash CHAR(64) NOT NULL, used_at DATETIME(6) NULL,
  KEY ix_recovery (user_id, code_hash)
);
-- The word sent back after the password was right; only its hash is stored. Five wrong codes and it is void.
CREATE TABLE mfa_challenge (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, token_hash CHAR(64) NOT NULL, user_id BIGINT NOT NULL, attempts INT NOT NULL DEFAULT 0,
  expires_at DATETIME(6) NOT NULL, UNIQUE KEY uk_challenge (token_hash), KEY ix_challenge_expiry (expires_at)
);
