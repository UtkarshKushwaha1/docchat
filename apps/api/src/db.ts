import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { config } from "./config.ts";

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

// Vectors are only ever written (as pgvector.toSql strings) and compared in SQL, never read back,
// so no custom type parser is registered.

export async function query<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) {
  return pool.query<T>(text, params);
}

export async function withTx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** Minimal forward-only migrator: applies migrations/*.sql in name order, once each. */
export async function migrate() {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations");
  const bootstrap = new pg.Client({ connectionString: config.databaseUrl });
  await bootstrap.connect();
  try {
    await bootstrap.query("CREATE EXTENSION IF NOT EXISTS vector");
    await bootstrap.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const applied = new Set(
      (await bootstrap.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name),
    );
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await fs.readFile(path.join(dir, file), "utf8");
      await bootstrap.query("BEGIN");
      try {
        await bootstrap.query(sql);
        await bootstrap.query("INSERT INTO schema_migrations(name) VALUES ($1)", [file]);
        await bootstrap.query("COMMIT");
        console.log(`[db] applied migration ${file}`);
      } catch (err) {
        await bootstrap.query("ROLLBACK");
        throw err;
      }
    }
  } finally {
    await bootstrap.end();
  }
}
