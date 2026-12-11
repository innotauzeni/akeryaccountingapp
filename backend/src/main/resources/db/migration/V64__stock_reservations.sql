-- Stock promised to customers: a confirmed sales order holds what it has not yet delivered.
INSERT INTO setting_definition (setting_key, group_name, label, value_type, default_value, sort_order, options, help) VALUES
('inventory.reserveForOrders','Inventory','Keep stock back for confirmed customer orders','BOOLEAN','false',20,NULL,
 'Goods promised on confirmed orders cannot be sold, transferred or used by others. Adjustments are never blocked.');
