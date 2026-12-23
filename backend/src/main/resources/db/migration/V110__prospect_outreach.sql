-- The system owner's own selling: prospects imported from Excel or CSV, marketing e-mails sent a few at a time, and demos booked from the e-mail.
CREATE TABLE outreach_list (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL, note VARCHAR(300) NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL, UNIQUE KEY uq_outreach_list (name)
);
CREATE TABLE prospect (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, list_id BIGINT NOT NULL, name VARCHAR(190) NOT NULL, category VARCHAR(190) NULL, city VARCHAR(120) NULL, address VARCHAR(300) NULL, phone VARCHAR(80) NULL,
    website VARCHAR(250) NULL, email VARCHAR(190) NOT NULL, other_emails VARCHAR(1000) NULL, status VARCHAR(16) NOT NULL DEFAULT 'NEW', token CHAR(32) NOT NULL, note VARCHAR(500) NULL,
    last_emailed_at DATETIME(6) NULL, clicked_at DATETIME(6) NULL, created_at DATETIME(6) NOT NULL,
    UNIQUE KEY uq_prospect_email (email), UNIQUE KEY uq_prospect_token (token), KEY ix_prospect_list (list_id, status)
);
CREATE TABLE outreach_suppression (email VARCHAR(190) PRIMARY KEY, reason VARCHAR(20) NOT NULL, at DATETIME(6) NOT NULL);
CREATE TABLE outreach_campaign (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL, subject VARCHAR(200) NOT NULL, body TEXT NOT NULL, list_id BIGINT NULL, category_filter VARCHAR(100) NULL, city_filter VARCHAR(100) NULL,
    from_name VARCHAR(100) NULL, reply_to VARCHAR(190) NULL, status VARCHAR(10) NOT NULL DEFAULT 'DRAFT', total INT NOT NULL DEFAULT 0, sent INT NOT NULL DEFAULT 0, failed INT NOT NULL DEFAULT 0,
    last_error VARCHAR(300) NULL, created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL, started_at DATETIME(6) NULL
);
CREATE TABLE outreach_message (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, campaign_id BIGINT NOT NULL, prospect_id BIGINT NOT NULL, email VARCHAR(190) NOT NULL, status VARCHAR(8) NOT NULL DEFAULT 'QUEUED', error VARCHAR(300) NULL, sent_at DATETIME(6) NULL,
    UNIQUE KEY uq_outreach_message (campaign_id, prospect_id), KEY ix_outreach_queue (status, campaign_id), KEY ix_outreach_sent (sent_at)
);
CREATE TABLE demo_booking (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, prospect_id BIGINT NULL, name VARCHAR(150) NOT NULL, company VARCHAR(190) NULL, email VARCHAR(190) NOT NULL, phone VARCHAR(60) NULL, start_at DATETIME NOT NULL, minutes INT NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'BOOKED', note VARCHAR(500) NULL, slot_key DATETIME NULL, created_at DATETIME(6) NOT NULL, UNIQUE KEY uq_demo_slot (slot_key), KEY ix_demo_start (start_at)
);
INSERT INTO platform_option (option_key, option_value) VALUES ('outreach.days', '1,2,3,4,5'), ('outreach.start', '09:00'), ('outreach.end', '16:00'), ('outreach.minutes', '30'), ('outreach.notice', '12'), ('outreach.horizon', '21'),
    ('outreach.daily', '100'), ('outreach.perRun', '3'), ('outreach.meeting', 'We will send the meeting link before the demo'), ('outreach.signature', 'DaraERP | Akery Accounting');

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'PLT' mc,'PLT.PROSPECT' code,'Prospects' name,'/platform/prospects' route,20 ord UNION ALL SELECT 'PLT','PLT.OUTREACH','Outreach Campaigns','/platform/outreach',21
      UNION ALL SELECT 'PLT','PLT.DEMO','Demo Bookings','/platform/demos',22) x ON x.mc = m.code;
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('PLT.PROSPECT','VIEW,CREATE,EDIT,DELETE'),('PLT.OUTREACH','VIEW,CREATE,EDIT'),('PLT.DEMO','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
