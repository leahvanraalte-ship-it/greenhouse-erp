import pg from "pg";

// Keep calendar dates as plain "YYYY-MM-DD" text so they never shift by time zone.
pg.types.setTypeParser(1082, (v) => v);

// One connection pool for the whole app. Settings come from DATABASE_URL,
// so the same code runs on the company server or a cloud database.
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://erp:erp@localhost:5432/erp",
});

export async function query<T extends pg.QueryResultRow = any>(sql: string, params: unknown[] = []) {
  const res = await pool.query<T>(sql, params);
  return res.rows;
}
