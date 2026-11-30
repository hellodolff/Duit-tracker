import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pgQuery from 'libpg-query';

const dir = new URL('../supabase/', import.meta.url);
const files = ['schema.sql', 'policies.sql', 'functions.sql', 'fix-permissions.sql'];

test('semua migrasi Supabase dapat di-parse Postgres', async () => {
  await pgQuery.loadModule();

  for (const file of files) {
    const sql = fs.readFileSync(new URL(file, dir), 'utf8');
    const ast = pgQuery.parseSync(sql);
    assert.ok(ast.stmts.length > 0, `${file} tidak memiliki statement`);

    for (const stmt of ast.stmts) {
      const start = Number(stmt.stmt_location);
      const text = sql.slice(start, start + Number(stmt.stmt_len)).trim();
      if (text.includes('$$')) {
        assert.doesNotThrow(
          () => pgQuery.parsePlPgSQLSync(text),
          `${file}: blok PL/pgSQL tidak valid → ${text.slice(0, 100).replace(/\s+/g, ' ')}`
        );
      }
    }
  }
});
