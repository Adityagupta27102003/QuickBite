import { Pool, types } from 'pg';

// pg returns NUMERIC/DECIMAL columns as strings by default to avoid precision
// loss; order amounts/prices should come back as real numbers in API responses.
types.setTypeParser(1700, (val: string) => parseFloat(val));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err);
  process.exit(-1);
});

export const query = async <T = unknown>(
  text: string,
  params?: unknown[]
): Promise<T[]> => {
  const client = await pool.connect();
  try {
    const result = await client.query(text, params);
    return result.rows as T[];
  } finally {
    client.release();
  }
};

export const getClient = () => pool.connect();

export default pool;
