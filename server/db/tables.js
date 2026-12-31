import { readFile } from 'node:fs/promises';

// in the order they are created, as later tables point at earlier ones
export const TABLES = ['users', 'addresses', 'bookings', 'booking_items', 'payments'];

// Creates the tables in schema.sql, unless any of them is already there.
// Returns the ones that were, so an empty list means all of them were created.
export async function createTables(pool) {
  const [existing] = await pool.query(
    'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN (?)',
    [TABLES]
  );
  if (existing.length) return existing.map((table) => table.name);

  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  // one statement at a time, as the pool doesn't allow several at once
  for (const statement of schema.split(/;\s*$/m).filter((text) => text.trim())) await pool.query(statement);
  return [];
}
