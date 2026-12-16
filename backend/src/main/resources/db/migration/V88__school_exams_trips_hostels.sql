-- School fees, fuller: what a school collects besides the term's fees, with the information it has to keep and the right account for each.
--  * Examination entries (ZIMSEC and others): the candidate, the subjects entered, the candidate number and the fee, billed to the parent. The money belongs to the examining board until it is paid over, so it goes to a liability account.
--  * Trips and tours: who is going, the parent's consent, the cost; each trip is a cost centre of its own, so its income and its costs (coach hire, meals) give its surplus or loss.
--  * Accommodation: hostels with their capacity and who may sleep in them, and which student has which room and bed.
--  * Every kind of fee goes to an account the school chooses, so the accountant finds boarding, trips and examination money in separate places.
ALTER TABLE school_student ADD COLUMN id_number VARCHAR(40) NULL, ADD COLUMN emergency_contact VARCHAR(120) NULL, ADD COLUMN emergency_phone VARCHAR(40) NULL,
  ADD COLUMN medical_notes VARCHAR(300) NULL, ADD COLUMN previous_school VARCHAR(150) NULL;

CREATE TABLE school_fee_account (
  company_id BIGINT NOT NULL, tenant_id BIGINT NOT NULL, fee_type VARCHAR(40) NOT NULL, account_id BIGINT NOT NULL, PRIMARY KEY (company_id, fee_type)
);

CREATE TABLE school_exam_session (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, board VARCHAR(40) NOT NULL, exam_level VARCHAR(40) NOT NULL, name VARCHAR(100) NOT NULL, exam_year INT NOT NULL,
  fee_per_subject DECIMAL(12,2) NULL, flat_fee DECIMAL(12,2) NULL, late_fee DECIMAL(12,2) NOT NULL DEFAULT 0, currency_code CHAR(3) NOT NULL, entry_deadline DATE NULL, centre_number VARCHAR(30) NULL,
  status VARCHAR(8) NOT NULL DEFAULT 'OPEN', notes VARCHAR(300) NULL, created_at DATETIME(6) NOT NULL, UNIQUE KEY uq_exam_session (company_id, name)
);
CREATE TABLE school_exam_entry (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, session_id BIGINT NOT NULL, student_id BIGINT NOT NULL, candidate_number VARCHAR(30) NULL,
  fee DECIMAL(12,2) NOT NULL, late BOOLEAN NOT NULL DEFAULT FALSE, status VARCHAR(10) NOT NULL DEFAULT 'ENTERED', document_id BIGINT NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_exam_entry (session_id, student_id), KEY ix_exam_entry_doc (document_id), FOREIGN KEY (session_id) REFERENCES school_exam_session(id), FOREIGN KEY (student_id) REFERENCES school_student(id)
);
CREATE TABLE school_exam_subject (
  entry_id BIGINT NOT NULL, subject VARCHAR(40) NOT NULL, PRIMARY KEY (entry_id, subject), FOREIGN KEY (entry_id) REFERENCES school_exam_entry(id)
);

CREATE TABLE school_trip (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(120) NOT NULL, kind VARCHAR(40) NULL, destination VARCHAR(150) NULL, trip_date DATE NOT NULL,
  return_date DATE NULL, cost_per_student DECIMAL(12,2) NOT NULL, currency_code CHAR(3) NOT NULL, capacity INT NULL, consent_deadline DATE NULL, teacher_in_charge VARCHAR(120) NULL,
  status VARCHAR(8) NOT NULL DEFAULT 'OPEN', notes VARCHAR(300) NULL, cost_centre_id BIGINT NOT NULL, created_at DATETIME(6) NOT NULL, UNIQUE KEY uq_trip (company_id, name),
  FOREIGN KEY (cost_centre_id) REFERENCES cost_centre(id)
);
CREATE TABLE school_trip_entry (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, trip_id BIGINT NOT NULL, student_id BIGINT NOT NULL, consent BOOLEAN NOT NULL DEFAULT FALSE,
  consent_by VARCHAR(120) NULL, amount DECIMAL(12,2) NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'BOOKED', document_id BIGINT NULL, note VARCHAR(200) NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_trip_entry (trip_id, student_id), KEY ix_trip_entry_doc (document_id), FOREIGN KEY (trip_id) REFERENCES school_trip(id), FOREIGN KEY (student_id) REFERENCES school_student(id)
);

CREATE TABLE school_hostel (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, name VARCHAR(100) NOT NULL, gender CHAR(1) NULL, capacity INT NOT NULL, warden VARCHAR(120) NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(6) NOT NULL, UNIQUE KEY uq_hostel (company_id, name)
);
CREATE TABLE school_accommodation (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL, student_id BIGINT NOT NULL, hostel_id BIGINT NOT NULL, room VARCHAR(30) NULL, bed VARCHAR(30) NULL,
  from_date DATE NOT NULL, to_date DATE NULL, created_at DATETIME(6) NOT NULL, KEY ix_accom_student (student_id, to_date), KEY ix_accom_hostel (hostel_id, to_date),
  FOREIGN KEY (student_id) REFERENCES school_student(id), FOREIGN KEY (hostel_id) REFERENCES school_hostel(id)
);

-- accounts: boarding and trips are income of their own; examination fees are collected for the board and are owed to it until paid over
INSERT INTO account_template (code, name, account_type, parent_code, postable, category) VALUES
('4131','Boarding and accommodation income','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4200') x)),
('4132','Trip and excursion income','INCOME','4000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '4200') y)),
('2280','Examination fees held for the examining boards','LIABILITY','2000',TRUE,(SELECT category FROM (SELECT category FROM account_template WHERE code = '2250') z));
INSERT INTO account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active, uuid, created_at)
SELECT s.tenant_id, s.company_id, t.code, t.name, t.account_type, s.parent_id, s.category_id, TRUE, TRUE, UUID(), NOW(6)
FROM account_template t JOIN account s ON s.code = CASE t.code WHEN '2280' THEN '2200' ELSE '4200' END AND s.account_type = t.account_type AND NOT s.is_deleted
WHERE t.code IN ('4131','4132','2280') AND NOT EXISTS (SELECT 1 FROM account x WHERE x.company_id = s.company_id AND x.code = t.code);
INSERT INTO posting_key VALUES ('SCHOOL_BOARDING','Boarding and accommodation income','4131',50),('SCHOOL_TRIP_FEES','Trip and excursion income','4132',51),('SCHOOL_EXAM_FEES','Examination fees held for the examining boards','2280',52);

INSERT INTO sub_module (module_id,code,name,route,sort_order,uuid,created_at)
SELECT m.id, x.code, x.name, x.route, x.ord, UUID(), NOW(6) FROM system_module m
JOIN (SELECT 'SCH.EXAMSESSION' code,'Examinations' name,'/m/school-exam-sessions' route,10 ord
      UNION ALL SELECT 'SCH.EXAMENTRY','Exam Entries','/school/exam-entries',11
      UNION ALL SELECT 'SCH.TRIP','Trips','/m/school-trips',12
      UNION ALL SELECT 'SCH.TRIPENTRY','Trip Bookings','/school/trip-bookings',13
      UNION ALL SELECT 'SCH.HOSTEL','Hostels','/m/school-hostels',14
      UNION ALL SELECT 'SCH.ACCOM','Accommodation','/m/school-accommodation',15
      UNION ALL SELECT 'SCH.FEEACC','Fee Accounts','/m/school-fee-accounts',16) x ON m.code = 'SCH';
CREATE TEMPORARY TABLE seed (code VARCHAR(60), actions VARCHAR(200));
INSERT INTO seed VALUES ('SCH.EXAMSESSION','VIEW,CREATE,EDIT'),('SCH.EXAMENTRY','VIEW,CREATE,EDIT,PRINT'),('SCH.TRIP','VIEW,CREATE,EDIT'),('SCH.TRIPENTRY','VIEW,CREATE,EDIT'),
  ('SCH.HOSTEL','VIEW,CREATE,EDIT'),('SCH.ACCOM','VIEW,CREATE,EDIT'),('SCH.FEEACC','VIEW,EDIT');
INSERT INTO permission (sub_module_id,system_action_id,name,display_name,module,uuid,created_at)
SELECT s.id, a.id, CONCAT(s.code,'.',a.code), CONCAT(a.name,' ',s.name), m.name, UUID(), NOW(6)
FROM seed x JOIN sub_module s ON s.code = x.code JOIN system_action a ON FIND_IN_SET(a.code, x.actions) JOIN system_module m ON m.id = s.module_id;
DROP TEMPORARY TABLE seed;
-- whoever may work with students may work with these, with the same kind of right
CREATE TEMPORARY TABLE grant_map (src VARCHAR(60), dst VARCHAR(60));
INSERT INTO grant_map VALUES
 ('SCH.STUDENT.VIEW','SCH.EXAMSESSION.VIEW'),('SCH.STUDENT.CREATE','SCH.EXAMSESSION.CREATE'),('SCH.STUDENT.EDIT','SCH.EXAMSESSION.EDIT'),
 ('SCH.STUDENT.VIEW','SCH.EXAMENTRY.VIEW'),('SCH.STUDENT.CREATE','SCH.EXAMENTRY.CREATE'),('SCH.STUDENT.EDIT','SCH.EXAMENTRY.EDIT'),('SCH.STUDENT.VIEW','SCH.EXAMENTRY.PRINT'),
 ('SCH.STUDENT.VIEW','SCH.TRIP.VIEW'),('SCH.STUDENT.CREATE','SCH.TRIP.CREATE'),('SCH.STUDENT.EDIT','SCH.TRIP.EDIT'),
 ('SCH.STUDENT.VIEW','SCH.TRIPENTRY.VIEW'),('SCH.STUDENT.CREATE','SCH.TRIPENTRY.CREATE'),('SCH.STUDENT.EDIT','SCH.TRIPENTRY.EDIT'),
 ('SCH.STUDENT.VIEW','SCH.HOSTEL.VIEW'),('SCH.STUDENT.CREATE','SCH.HOSTEL.CREATE'),('SCH.STUDENT.EDIT','SCH.HOSTEL.EDIT'),
 ('SCH.STUDENT.VIEW','SCH.ACCOM.VIEW'),('SCH.STUDENT.CREATE','SCH.ACCOM.CREATE'),('SCH.STUDENT.EDIT','SCH.ACCOM.EDIT'),
 ('SCH.FEE.VIEW','SCH.FEEACC.VIEW'),('SCH.FEE.EDIT','SCH.FEEACC.EDIT');
INSERT INTO role_permission (tenant_id, role_id, permission_id, uuid, created_at)
SELECT r.tenant_id, r.role_id, n.id, UUID(), NOW(6)
FROM (SELECT DISTINCT rp.tenant_id, rp.role_id, o.name src FROM role_permission rp JOIN permission o ON o.id = rp.permission_id AND (o.name LIKE 'SCH.STUDENT.%' OR o.name LIKE 'SCH.FEE.%') WHERE NOT rp.is_deleted) r
JOIN grant_map g ON g.src = r.src JOIN permission n ON n.name = g.dst;
DROP TEMPORARY TABLE grant_map;
