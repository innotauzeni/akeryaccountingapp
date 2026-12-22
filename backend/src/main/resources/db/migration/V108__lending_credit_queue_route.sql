-- the credit officer's own queue has its own screen
UPDATE sub_module SET route = '/lending/credit-queue', name = 'Credit Review Queue' WHERE code = 'LON.CREDIT';
