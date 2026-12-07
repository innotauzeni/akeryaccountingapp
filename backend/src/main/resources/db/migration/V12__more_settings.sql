-- value_type: TEXT, TEXTAREA, COLOR, NUMBER (options = min,max), SELECT (options = value:Label|...), BOOLEAN, IMAGE, ROUTE
ALTER TABLE setting_definition ADD options VARCHAR(500) NULL, ADD help VARCHAR(200) NULL;

UPDATE setting_definition SET help = 'Shown at the top of the menu and on the browser tab', sort_order = 1 WHERE setting_key = 'brand.name';
UPDATE setting_definition SET help = 'PNG, JPG or WebP, up to 500 KB', sort_order = 2 WHERE setting_key = 'brand.logo';
UPDATE setting_definition SET group_name = 'Colours', sort_order = 20 WHERE setting_key = 'theme.primary';
UPDATE setting_definition SET group_name = 'Colours', sort_order = 21 WHERE setting_key = 'theme.buttonText';
UPDATE setting_definition SET group_name = 'Colours', sort_order = 22 WHERE setting_key = 'theme.sidebar';
UPDATE setting_definition SET group_name = 'Colours', sort_order = 23 WHERE setting_key = 'theme.sidebarEnd';
UPDATE setting_definition SET group_name = 'Appearance', sort_order = 30, options = '0,24' WHERE setting_key = 'theme.buttonRadius';

INSERT INTO setting_definition (setting_key, group_name, label, value_type, default_value, sort_order, options, help) VALUES
('brand.favicon','Branding','Browser tab icon','IMAGE','',3,NULL,'A small square image'),
('login.headline','Sign-in page','Headline','TEXT','One set of books for every company and branch.',10,NULL,'Sign-in page settings are taken from the platform organisation'),
('login.footer','Sign-in page','Footer note','TEXT','Access is logged and audited.',11,NULL,NULL),
('login.image','Sign-in page','Background picture','IMAGE','',12,NULL,'Shown behind the headline'),

('theme.sidebarText','Colours','Menu text colour','COLOR','#ffffff',24,NULL,NULL),
('theme.tableHeader','Colours','Table header colour','COLOR','#5b63e6',25,NULL,NULL),

('theme.buttonStyle','Appearance','Button style','SELECT','gradient',31,'gradient:Gradient|solid:Solid',NULL),
('theme.cardRadius','Appearance','Panel corner radius (px)','NUMBER','12',32,'0,28',NULL),
('theme.font','Appearance','Font','SELECT','inter',33,'inter:Inter|system:System default|serif:Serif|rounded:Rounded',NULL),
('theme.fontSize','Appearance','Text size','SELECT','16',34,'15:Small|16:Normal|17:Large|18:Extra large',NULL),
('theme.density','Appearance','Table spacing','SELECT','comfortable',35,'comfortable:Comfortable|compact:Compact',NULL),

('layout.sidebarWidth','Layout','Menu width (px)','NUMBER','272',40,'220,360',NULL),
('layout.rowsPerPage','Layout','Rows per page in lists','SELECT','20',41,'10:10|20:20|50:50|100:100',NULL),
('layout.landingPage','Layout','Page to open after signing in','ROUTE','/dashboard',42,NULL,'A user without access to it sees the dashboard'),

('print.showLogo','Printing','Show the logo on printed documents','BOOLEAN','true',50,NULL,NULL),
('print.header','Printing','Company details under the name','TEXTAREA','',51,NULL,'Address, phone, TIN, VAT number: one per line'),
('print.bankDetails','Printing','Bank details on invoices','TEXTAREA','',52,NULL,NULL),
('print.terms','Printing','Terms on invoices','TEXTAREA','',53,NULL,NULL),
('print.footer','Printing','Footer line','TEXT','Thank you for your business.',54,NULL,NULL),

('security.idleMinutes','Security','Sign out after minutes without activity','NUMBER','30',60,'0,480','0 means never');
