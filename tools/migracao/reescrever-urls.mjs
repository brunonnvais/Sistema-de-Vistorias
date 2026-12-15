// reescrever-urls.mjs — troca o host antigo do Storage pelo novo nas URLs
// absolutas guardadas no banco do DESTINO. Mostra PRÉVIA (linhas por tabela.coluna)
// e só grava com --apply. Descobre sozinho as colunas text/jsonb que contêm o host.
//
//   DEST_DB_URL  postgres://...  (banco já restaurado no destino)
//   OLD_URL      base antiga (padrão: https://cvyzjyopuptncgkosjvb.supabase.co)
//   NEW_URL      base nova (ex.: https://vistorias-api.servidor  |  http://localhost:8000)
//
// Uso (prévia):  DEST_DB_URL=... NEW_URL=... node reescrever-urls.mjs
//      (grava):  DEST_DB_URL=... NEW_URL=... node reescrever-urls.mjs --apply
import { Client } from 'pg';
import { pgSsl } from './lib-env.mjs';

const APPLY = process.argv.includes('--apply');
const DEST = process.env.DEST_DB_URL;
const OLD = (process.env.OLD_URL || 'https://cvyzjyopuptncgkosjvb.supabase.co').replace(/\/+$/, '');
const NEW = (process.env.NEW_URL || '').replace(/\/+$/, '');
if (!DEST) { console.error('Falta DEST_DB_URL'); process.exit(1); }
if (!NEW) { console.error('Falta NEW_URL'); process.exit(1); }
if (OLD === NEW) { console.error('OLD_URL == NEW_URL, nada a fazer'); process.exit(1); }

const c = new Client({ connectionString: DEST, ...pgSsl(DEST) });
await c.connect();

// colunas text/varchar/jsonb de tabelas do schema public
const cols = (await c.query(`
  select table_name, column_name, data_type
    from information_schema.columns
   where table_schema='public'
     and data_type in ('text','character varying','jsonb','json')
   order by table_name, column_name`)).rows;

console.log(`OLD: ${OLD}\nNEW: ${NEW}\n`);
console.log('--- PRÉVIA: linhas com o host antigo ---');
const alvos = [];
let total = 0;
for (const col of cols) {
  const q = `select count(*)::int n from public.${'"' + col.table_name + '"'} where ${'"' + col.column_name + '"'}::text like $1`;
  let n = 0;
  try { n = (await c.query(q, ['%' + OLD + '%'])).rows[0].n; } catch (e) { continue; }
  if (n > 0) { alvos.push(col); total += n; console.log(`  ${col.table_name}.${col.column_name} (${col.data_type}): ${n}`); }
}
console.log(`  TOTAL de linhas afetadas: ${total}`);

if (!APPLY) {
  console.log('\n(prévia apenas — rode com --apply para gravar)');
  await c.end();
  process.exit(0);
}

console.log('\n--- GRAVANDO ---');
for (const col of alvos) {
  const t = '"' + col.table_name + '"', cn = '"' + col.column_name + '"';
  const cast = (col.data_type === 'jsonb') ? '::jsonb' : (col.data_type === 'json') ? '::json' : '';
  const sql = `update public.${t} set ${cn} = replace(${cn}::text, $1, $2)${cast} where ${cn}::text like $3`;
  const r = await c.query(sql, [OLD, NEW, '%' + OLD + '%']);
  console.log(`  ${col.table_name}.${col.column_name}: ${r.rowCount} atualizadas`);
}

// confere que não sobrou host antigo
let resto = 0;
for (const col of alvos) {
  const q = `select count(*)::int n from public.${'"' + col.table_name + '"'} where ${'"' + col.column_name + '"'}::text like $1`;
  resto += (await c.query(q, ['%' + OLD + '%'])).rows[0].n;
}
console.log(`\nSobraram ${resto} linhas com o host antigo (esperado: 0).`);
await c.end();
process.exit(resto === 0 ? 0 : 1);
