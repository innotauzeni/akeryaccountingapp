INSERT INTO section_module (code,name,sort_order) VALUES ('ADMINISTRATION','Administration',90);
INSERT INTO system_module (section_id,code,name,icon,sort_order)
SELECT s.id, m.code, m.name, m.icon, m.ord FROM section_module s
JOIN (SELECT 'ORG' code,'Organisation' name,'🏢' icon,10 ord
      UNION ALL SELECT 'SEC','Users & Security','🔐',20
      UNION ALL SELECT 'LOG','Audit & Logs','📋',30
      UNION ALL SELECT 'SET','Settings','⚙️',40) m
WHERE s.code='ADMINISTRATION';
INSERT INTO sub_module (module_id,code,name,route,sort_order)
SELECT m.id, x.code, x.name, x.route, x.ord FROM system_module m
JOIN (SELECT 'ORG' mc,'ORG.COMPANY' code,'Companies' name,'/m/companies' route,1 ord
      UNION ALL SELECT 'ORG','ORG.BRANCH','Branches','/m/branches',2
      UNION ALL SELECT 'SEC','SEC.USER','Users','/m/users',1
      UNION ALL SELECT 'SEC','SEC.ROLE','Roles & Permissions','/roles',2
      UNION ALL SELECT 'SEC','SEC.ACCESS','Branch Access','/m/access',3
      UNION ALL SELECT 'SEC','SEC.SESSION','Active Sessions','/m/sessions',4
      UNION ALL SELECT 'LOG','LOG.AUDIT','Audit Trail','/m/audit',1
      UNION ALL SELECT 'LOG','LOG.LOGIN','Login History','/m/logins',2
      UNION ALL SELECT 'LOG','LOG.VISIT','Page Visits','/m/visits',3
      UNION ALL SELECT 'LOG','LOG.ERROR','System Errors','/m/errors',4
      UNION ALL SELECT 'SET','SET.GENERAL','General Settings','/settings',1) x ON x.mc=m.code;
INSERT INTO sub_module_action (sub_module_id,action) SELECT id,'VIEW' FROM sub_module;
INSERT INTO sub_module_action (sub_module_id,action)
SELECT s.id,a.action FROM sub_module s
JOIN (SELECT 'ORG.COMPANY' code,'CREATE' action UNION ALL SELECT 'ORG.COMPANY','EDIT'
 UNION ALL SELECT 'ORG.BRANCH','CREATE' UNION ALL SELECT 'ORG.BRANCH','EDIT'
 UNION ALL SELECT 'SEC.USER','CREATE' UNION ALL SELECT 'SEC.USER','EDIT'
 UNION ALL SELECT 'SEC.ROLE','CREATE' UNION ALL SELECT 'SEC.ROLE','EDIT' UNION ALL SELECT 'SEC.ROLE','DELETE'
 UNION ALL SELECT 'SEC.ACCESS','CREATE' UNION ALL SELECT 'SEC.ACCESS','DELETE'
 UNION ALL SELECT 'SEC.SESSION','DELETE'
 UNION ALL SELECT 'LOG.ERROR','EDIT'
 UNION ALL SELECT 'SET.GENERAL','EDIT') a ON a.code=s.code;
INSERT INTO setting_definition VALUES
('brand.name','Branding','System name','TEXT','TelAccount',1),
('brand.logo','Branding','Logo','IMAGE','',2),
('theme.primary','Theme','Primary colour','COLOR','#2563eb',10),
('theme.buttonText','Theme','Button text colour','COLOR','#ffffff',11),
('theme.sidebar','Theme','Sidebar background','COLOR','#0f172a',12),
('theme.buttonRadius','Theme','Button corner radius (px)','NUMBER','6',13);
