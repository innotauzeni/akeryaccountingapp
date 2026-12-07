-- Each branch keeps its side of a transfer here, so it is a clearing account rather than goods in transit.
UPDATE account_template SET name = 'Inter-branch stock clearing' WHERE code = '1910';
UPDATE account SET name = 'Inter-branch stock clearing' WHERE code = '1910' AND name = 'Stock in transit between branches';
UPDATE posting_key SET name = 'Inter-branch stock clearing' WHERE code = 'STOCK_TRANSFER';
