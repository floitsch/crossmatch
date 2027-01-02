ALTER TABLE scores ADD COLUMN hints_used INTEGER CHECK (hints_used >= 0);
