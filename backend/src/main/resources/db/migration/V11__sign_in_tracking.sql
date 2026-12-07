-- One row per sign-in attempt, with the device, the place and how it ended.
ALTER TABLE login_history
  ADD session_id BIGINT NULL, ADD identifier VARCHAR(190), ADD last_activity_at DATETIME(6), ADD logout_at DATETIME(6),
  ADD logout_reason VARCHAR(20), ADD device_type VARCHAR(20), ADD device_model VARCHAR(120), ADD browser VARCHAR(60), ADD os VARCHAR(60),
  ADD device_details JSON, ADD fingerprint CHAR(64), ADD forwarded_for VARCHAR(255), ADD city VARCHAR(80), ADD region VARCHAR(80),
  ADD country VARCHAR(80), ADD isp VARCHAR(190), ADD accuracy INT, ADD location_source VARCHAR(10),
  ADD new_device BOOLEAN NOT NULL DEFAULT FALSE, ADD new_location BOOLEAN NOT NULL DEFAULT FALSE,
  ADD KEY ix_login_session (session_id), ADD KEY ix_login_user (user_id, created_at);
UPDATE login_history SET event = 'SUCCESS' WHERE event = 'LOGIN';
UPDATE login_history SET event = 'BLOCKED' WHERE event IN ('LOCKED', 'BLOCKED_LOCKED');

ALTER TABLE audit_log ADD session_id BIGINT NULL, ADD KEY ix_audit_session (session_id);
ALTER TABLE page_visit_log ADD session_id BIGINT NULL, ADD title VARCHAR(190), ADD last_seen_at DATETIME(6),
  ADD active_seconds INT NOT NULL DEFAULT 0, ADD KEY ix_visit_session (session_id);
