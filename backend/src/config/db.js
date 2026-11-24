import mysql from 'mysql2/promise';
import env from './env.js';

/**
 * MySQL connection pool.
 * Keeps a pool of reusable connections to avoid socket exhaustion.
 */
const pool = mysql.createPool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  // Reject idle connections after 60s to prevent stale socket errors
  idleTimeout: 60_000,
  // Throw on connection errors rather than silently failing
  enableKeepAlive: true,
  keepAliveInitialDelay: 10_000,
});

// Log pool-level errors (e.g. lost connections) instead of crashing
pool.pool.on('error', (err) => {
  console.error('⚠️  MySQL pool error:', err.message);
});

/**
 * Verify that the database is reachable.
 * Used by the health check and at startup.
 * @returns {Promise<boolean>}
 */
export async function pingDatabase() {
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.ping();
    return true;
  } catch {
    return false;
  } finally {
    if (conn) conn.release();
  }
}

/**
 * Gracefully close all connections in the pool.
 */
export async function closePool() {
  await pool.end();
}

export default pool;
