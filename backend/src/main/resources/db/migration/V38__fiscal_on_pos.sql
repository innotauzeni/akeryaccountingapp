-- Whether counter sales of the device's branch go to ZIMRA. On for devices already set up, as they did before.
ALTER TABLE fiscal_device ADD use_on_pos BOOLEAN NOT NULL DEFAULT TRUE;
