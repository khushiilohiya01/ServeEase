// Every query needs the user id, so nobody can reach another user's address.
// Changes must run in a transaction that has locked the user (see lockUser).

const COLUMNS = 'id, label, line1, line2, city, state, postal_code, country, is_default, created_at';

// MySQL keeps true and false as 1 and 0
const toAddress = (row) => row && { ...row, is_default: Boolean(row.is_default) };

export async function listAddresses(db, userId) {
  const [rows] = await db.execute(`SELECT ${COLUMNS} FROM addresses WHERE user_id = ? ORDER BY id`, [userId]);
  return rows.map(toAddress);
}

export async function findAddress(db, userId, id) {
  const [[row]] = await db.execute(`SELECT ${COLUMNS} FROM addresses WHERE id = ? AND user_id = ?`, [id, userId]);
  return toAddress(row);
}

async function clearDefault(connection, userId) {
  await connection.execute('UPDATE addresses SET is_default = FALSE WHERE user_id = ? AND is_default', [userId]);
}

// The first address is always the default
export async function addAddress(connection, userId, address) {
  const isFirst = (await listAddresses(connection, userId)).length === 0;
  const isDefault = isFirst || address.is_default;
  if (isDefault) await clearDefault(connection, userId);

  const { label, line1, line2, city, state, postal_code, country } = address;
  const [result] = await connection.execute(
    `INSERT INTO addresses (user_id, label, line1, line2, city, state, postal_code, country, is_default, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, label, line1, line2, city, state, postal_code, country, isDefault, new Date()]
  );
  return findAddress(connection, userId, result.insertId);
}

// Anything left out keeps its old value. Returns undefined if the user has no such address.
export async function updateAddress(connection, userId, id, changes) {
  if (!(await findAddress(connection, userId, id))) return undefined;
  if (changes.is_default) await clearDefault(connection, userId);

  const fields = ['label', 'line1', 'line2', 'city', 'state', 'postal_code', 'country', 'is_default'];
  await connection.execute(
    `UPDATE addresses SET ${fields.map((field) => `${field} = COALESCE(?, ${field})`).join(', ')} WHERE id = ? AND user_id = ?`,
    [...fields.map((field) => changes[field] ?? null), id, userId]
  );
  return findAddress(connection, userId, id);
}

// Returns false if the user has no such address
export async function deleteAddress(connection, userId, id) {
  const address = await findAddress(connection, userId, id);
  if (!address) return false;

  await connection.execute('DELETE FROM addresses WHERE id = ? AND user_id = ?', [id, userId]);
  if (address.is_default) {
    // the oldest one left takes over
    await connection.execute('UPDATE addresses SET is_default = TRUE WHERE user_id = ? ORDER BY id LIMIT 1', [userId]);
  }
  return true;
}
