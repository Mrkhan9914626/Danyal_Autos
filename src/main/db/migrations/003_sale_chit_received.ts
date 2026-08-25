export const up = `
ALTER TABLE sales ADD COLUMN chit_received INTEGER NOT NULL DEFAULT 0;
`;
