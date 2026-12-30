// Cloudflare's database is SQLite, so Node's own stands in for it.
import { DatabaseSync } from 'node:sqlite';
export function makeD1() {
  const db = new DatabaseSync(':memory:');
  return { db, DB: { prepare: sql => { let row = []; return { bind(...x) { row = x; return this; }, async first() { return db.prepare(sql).get(...row) || null; }, async all() { return { results: db.prepare(sql).all(...row).map(x => ({ ...x })) }; }, async run() { return { meta: { changes: Number(db.prepare(sql).run(...row).changes) } }; } }; } } };
}
