-- Every company was given the code C01. Give each one a code made from its name and its number, such as YAM-2371.
UPDATE company SET code = CONCAT(RPAD(UPPER(LEFT(REGEXP_REPLACE(name, '[^A-Za-z]', ''), 3)), 3, 'X'), '-', LPAD(id, 4, '0'))
WHERE code REGEXP '^C[0-9]{2}$';
