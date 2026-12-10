-- Sign-in policy of an organisation: two-step sign-in can be made compulsory, and people can sign in with the company's own
-- account (OpenID Connect: Microsoft Entra ID, Google Workspace, Okta and others).
ALTER TABLE tenant ADD COLUMN require_mfa TINYINT(1) NOT NULL DEFAULT 0;
-- Whether a session began with the company's single sign-on, which has already done the second step
ALTER TABLE user_session ADD COLUMN via_sso TINYINT(1) NOT NULL DEFAULT 0;

CREATE TABLE sso_provider (
  tenant_id BIGINT NOT NULL PRIMARY KEY, enabled TINYINT(1) NOT NULL DEFAULT 0, issuer VARCHAR(300) NOT NULL, client_id VARCHAR(300) NOT NULL,
  secret_cipher VARCHAR(600) NOT NULL, email_domains VARCHAR(500) NOT NULL,
  enforce TINYINT(1) NOT NULL DEFAULT 0, verified_at DATETIME(6) NULL, updated_at DATETIME(6) NOT NULL
);
-- A sign-in in progress: only hashes are stored, and each row is used once
CREATE TABLE sso_login (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, state_hash CHAR(64) NOT NULL, tenant_id BIGINT NOT NULL, nonce VARCHAR(64) NOT NULL, verifier VARCHAR(100) NOT NULL,
  redirect_uri VARCHAR(400) NOT NULL, expires_at DATETIME(6) NOT NULL, UNIQUE KEY uk_sso_state (state_hash), KEY ix_sso_login_expiry (expires_at)
);
-- What the browser gets after a good sign-in: swapped once, within a minute, for the real session
CREATE TABLE sso_ticket (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, ticket_hash CHAR(64) NOT NULL, user_id BIGINT NOT NULL, forwarded_for VARCHAR(100),
  expires_at DATETIME(6) NOT NULL, UNIQUE KEY uk_sso_ticket (ticket_hash), KEY ix_sso_ticket_expiry (expires_at)
);

INSERT INTO sub_module (module_id,code,name,route,sort_order,group_name,uuid,created_at)
SELECT s.module_id, 'SEC.POLICY', 'Sign-in Policy', '/security/policy', s.sort_order + 1, s.group_name, UUID(), NOW(6) FROM sub_module s WHERE s.code = 'SEC.SESSION';

CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('SEC.POLICY','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
