// baixar-storage.mjs — baixa TODOS os arquivos do Storage de ORIGEM (online)
// para uma pasta local FORA do repositório, com checksum sha256 e manifesto.
// Incremental: pula o que já baixou com mesmo etag/tamanho. Não grava nada no online.
//
// Pasta destino: env STORAGE_DIR, ou C:\Users\bsnovais\vistoria-storage-copia
// Uso: node tools/migracao/baixar-storage.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Client } from 'pg';
import { origem } from './lib-env.mjs';

const DIR = process.env.STORAGE_DIR || 'C:/Users/bsnovais/vistoria-storage-copia';
const CONC = 8;
const o = origem();
if (!o.service) { console.error('Falta SUPABASE_SERVICE_ROLE_KEY em ~/.segredos'); process.exit(1); }

fs.mkdirSync(DIR, { recursive: true });
const manPath = path.join(DIR, 'manifesto.json');
const antigo = fs.existsSync(manPath) ? JSON.parse(fs.readFileSync(manPath, 'utf8')) : { objetos: [] };
const idxAntigo = new Map(antigo.objetos.map((x) => [x.bucket + '/' + x.name, x]));

const c = new Client({ connectionString: o.dbUrl, ssl: { rejectUnauthorized: false } });
await c.connect();
const buckets = (await c.query('select id,name,public,file_size_limit,allowed_mime_types from storage.buckets order by id')).rows;
const objetos = (await c.query(`
  select bucket_id as bucket, name, (metadata->>'size')::bigint as size, metadata->>'eTag' as etag
    from storage.objects where name is not null order by bucket_id, name`)).rows;
await c.end();

console.log(`Origem: ${o.host} — ${objetos.length} arquivos em ${buckets.length} buckets`);
let baixados = 0, pulados = 0, erros = 0;
const saida = [];

async function um(ob) {
  const rel = ob.bucket + '/' + ob.name;
  const dest = path.join(DIR, ob.bucket, ob.name);
  const ant = idxAntigo.get(rel);
  if (ant && ant.etag === ob.etag && fs.existsSync(dest) && fs.statSync(dest).size === Number(ob.size)) {
    pulados++; saida.push(ant); return;
  }
  try {
    const r = await fetch(`${o.url}/storage/v1/object/${ob.bucket}/${encodeURI(ob.name)}`, {
      headers: { authorization: 'Bearer ' + o.service, apikey: o.service },
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    saida.push({ bucket: ob.bucket, name: ob.name, size: buf.length, etag: ob.etag, sha256: sha });
    baixados++;
    if (baixados % 100 === 0) console.log(`  ${baixados} baixados...`);
  } catch (e) {
    erros++; console.error(`  ERRO ${rel}: ${e.message}`);
  }
}

// pool de concorrência
let i = 0;
async function worker() { while (i < objetos.length) { const k = i++; await um(objetos[k]); } }
await Promise.all(Array.from({ length: CONC }, worker));

const manifesto = {
  geradoEm: new Date().toISOString(),
  origemHost: o.host,
  buckets,
  objetos: saida.sort((a, b) => (a.bucket + a.name).localeCompare(b.bucket + b.name)),
};
fs.writeFileSync(manPath, JSON.stringify(manifesto, null, 2));
console.log(`\nOK: ${baixados} baixados, ${pulados} inalterados, ${erros} erros.`);
console.log(`Pasta: ${DIR}`);
console.log(`Manifesto: ${manPath} (${saida.length} arquivos)`);
if (erros) process.exit(1);
