import mysql from 'mysql2/promise';

export const THIS_COMPUTER = ['localhost', '127.0.0.1', '::1'];

export function createPool(databaseConfig) {
  return mysql.createPool({
    ...databaseConfig,
    timezone: 'Z', // dates are saved and read as UTC
    multipleStatements: false, // so injected SQL can't add a second statement
    // MySQL 8 needs its public key for the first login after a restart. Fetching it
    // is only safe when nobody can sit in between, so never do it over a network.
    allowPublicKeyRetrieval: THIS_COMPUTER.includes(databaseConfig.host),
  });
}

// Runs work(connection) so that all of its changes are saved, or none of them
export async function withTransaction(pool, work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (err) {
    // if even the rollback fails, the connection is broken and must not be used again
    await connection.rollback().catch(() => connection.destroy());
    throw err;
  } finally {
    connection.release();
  }
}
