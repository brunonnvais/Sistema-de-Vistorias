// medir-storage.mjs — tamanho e quantidade de arquivos por bucket (só leitura).
// Consulta storage.objects no banco de ORIGEM (online). Não baixa nada.
// Uso: node tools/migracao/medir-storage.mjs
import { Client } from 'pg';
import { origem } from './lib-env.mjs';

const { dbUrl } = origem();
const c = new Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });

function humano(bytes) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let n = Number(bytes) || 0, i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(2) + ' ' + u[i];
}

await c.connect();
const { rows } = await c.query(`
  select bucket_id,
         count(*)                                         as arquivos,
         coalesce(sum((metadata->>'size')::bigint), 0)    as bytes
    from storage.objects
   group by bucket_id
   order by bucket_id
`);
await c.end();

let totA = 0, totB = 0;
console.log('bucket'.padEnd(20), 'arquivos'.padStart(10), 'tamanho'.padStart(14));
console.log('-'.repeat(46));
for (const r of rows) {
  totA += Number(r.arquivos); totB += Number(r.bytes);
  console.log(String(r.bucket_id).padEnd(20), String(r.arquivos).padStart(10), humano(r.bytes).padStart(14));
}
console.log('-'.repeat(46));
console.log('TOTAL'.padEnd(20), String(totA).padStart(10), humano(totB).padStart(14));
console.log('\nbytes_totais=' + totB);
