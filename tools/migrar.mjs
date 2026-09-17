// =========================================================================
// migrar.mjs — Aplica um arquivo .sql no Supabase online SEM Docker (Node + pg).
//
// Substitui o antigo fluxo com Docker/psql. A string de conexão vem de
// ~/.segredos/vistorias-supabase.env (var SUPABASE_DB_URL, pelo pooler).
// Roda o arquivo inteiro numa transação (rollback automático se algo falhar).
//
// Uso:  node tools/migrar.mjs supabase/os-tipo.sql
//       node tools/migrar.mjs supabase/os-tipo.sql --check "select ..."   (consulta extra)
// =========================================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';

const arqSql = process.argv[2];
if (!arqSql) { console.error('Uso: node tools/migrar.mjs <arquivo.sql>'); process.exit(1); }
const idxCheck = process.argv.indexOf('--check');
const consultaCheck = idxCheck > -1 ? process.argv[idxCheck + 1] : null;

// Lê SUPABASE_DB_URL do arquivo de segredos (não imprime a senha).
const envPath = path.join(os.homedir(), '.segredos', 'vistorias-supabase.env');
if (!fs.existsSync(envPath)) { console.error('ERRO: não achei ' + envPath); process.exit(1); }
const envTxt = fs.readFileSync(envPath, 'utf8');
const m = envTxt.match(/^\s*(?:export\s+)?SUPABASE_DB_URL\s*=\s*(.+)\s*$/m);
if (!m) { console.error('ERRO: SUPABASE_DB_URL não encontrada em ' + envPath); process.exit(1); }
let url = m[1].trim().replace(/^["']|["']$/g, '');

const sql = fs.readFileSync(path.resolve(arqSql), 'utf8');

const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
try {
  await client.connect();
  const info = await client.query('select current_database() db, version()');
  console.log('Conectado:', info.rows[0].db);
  await client.query('begin');
  await client.query(sql);
  await client.query('commit');
  console.log('APLICADO:', arqSql);
  if (consultaCheck) {
    const r = await client.query(consultaCheck);
    console.log('Verificação:', JSON.stringify(r.rows));
  }
} catch (e) {
  try { await client.query('rollback'); } catch (_) {}
  console.error('FALHA (rollback):', e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
