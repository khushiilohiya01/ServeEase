const PUBLIC_COLUMNS = 'id, full_name, email, phone, created_at'; // never the password hash

export async function insertUser(db, { full_name, email, password_hash, phone }) {
  const [result] = await db.execute(
    'INSERT INTO users (full_name, email, password_hash, phone, created_at) VALUES (?, ?, ?, ?, ?)',
    [full_name, email, password_hash, phone, new Date()]
  );
  return result.insertId;
}

export async function findUser(db, id) {
  const [[user]] = await db.execute(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = ?`, [id]);
  return user;
}

// Only for checking a password
export async function findLogin(db, email) {
  const [[login]] = await db.execute('SELECT id, password_hash FROM users WHERE email = ?', [email]);
  return login;
}

// Anything left out keeps its old value
export async function updateUser(db, id, { full_name = null, phone = null }) {
  await db.execute(
    'UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone) WHERE id = ?',
    [full_name, phone, id]
  );
}

// Makes other requests that lock the same user wait until this transaction ends.
// Call it first in the transaction. Returns false if the user no longer exists.
export async function lockUser(connection, id) {
  const [rows] = await connection.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [id]);
  return rows.length > 0;
}
