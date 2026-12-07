-- Default look taken from the Akery Accounting logo: navy and gold. Values an organisation saved itself are kept.
UPDATE setting_definition SET default_value = 'Akery Accounting' WHERE setting_key = 'brand.name';
UPDATE setting_definition SET default_value = '#0b2a66' WHERE setting_key = 'theme.primary';
UPDATE setting_definition SET default_value = '#0f3274' WHERE setting_key = 'theme.sidebar';
UPDATE setting_definition SET default_value = '#061a45' WHERE setting_key = 'theme.sidebarEnd';
UPDATE setting_definition SET default_value = '#0b2a66' WHERE setting_key = 'theme.tableHeader';
UPDATE setting_definition SET default_value = 'Smarter Accounting. Greater Growth.' WHERE setting_key = 'login.headline';
INSERT INTO setting_definition (setting_key, group_name, label, value_type, default_value, sort_order, options, help)
VALUES ('theme.accent','Colours','Accent colour','COLOR','#e9ab1f',21,NULL,'Highlights the selected menu item and section titles');
