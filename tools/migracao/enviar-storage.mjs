// enviar-storage.mjs — envia os arquivos da cópia local para o Storage do DESTINO.
// Cria os buckets (conforme manifesto) e sobe os arquivos. Incremental: pula o
// que já existe no destino com o mesmo tamanho. Parametrizado por ambiente:
//   DEST_URL, DEST_SERVICE_KEY, DEST_DB_URL  (ver lib-env.mjs)
//   STORAGE_DIR  (pasta da cópia local; padrão C:\Users\bsnovais\vistoria-storage-copia)
// Uso: DEST_URL=... DEST_SERVICE_KEY=... DEST_DB_URL=... node tools/migracao/enviar-storage.mjs
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { destino, pgSsl } from './lib-env.mjs';

const DIR = process.env.STORAGE_DIR || 'C:/Users/bsnovais/vistoria-storage-copia';
const CONC = 8;
const d = destino();
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifesto.json'), 'utf8'));

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.pdf': 'application/pdf' };

async function criarBuckets() {
  for (const b of man.buckets) {
    const r = await fetch(`${d.url}/storage/v1/bucket`, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + d.service, apikey: d.service, 'content-type': 'application/json' },
      body: JSON.stringify({ id: b.id, name: b.name, public: b.public,
        file_size_limit: b.file_size_limit ? Number(b.file_size_limit) : null }),
    });
    if (r.ok) console.log(`bucket criado: ${b.id}`);
    else { const j = await r.json().catch(() => ({})); console.log(`bucket ${b.id}: ${j.message || r.status} (ok se já existia)`); }
  }
}

// o que já existe no destino (por tamanho), para incremental
async function existentesDestino() {
  const c = new Client({ connectionString: d.dbUrl, ...pgSsl(d.dbUrl) });
  await c.connect();
  const r = await c.query(`select bucket_id as bucket, name, (metadata->>'size')::bigint as size from storage.objects where name is not null`);
  await c.end();
  return new Map(r.rows.map((x) => [x.bucket + '/' + x.name, Number(x.size)]));
}

await criarBuckets();
const jaTem = await existentesDestino();
console.log(`Destino ${d.host}: ${jaTem.size} arquivos já presentes.`);

let enviados = 0, pulados = 0, erros = 0, i = 0;
async function um(ob) {
  const rel = ob.bucket + '/' + ob.name;
  if (jaTem.get(rel) === Number(ob.size)) { pulados++; return; }
  const file = path.join(DIR, ob.bucket, ob.name);
  try {
    const buf = fs.readFileSync(file);
    const ct = MIME[path.extname(ob.name).toLowerCase()] || 'application/octet-stream';
    const r = await fetch(`${d.url}/storage/v1/object/${ob.bucket}/${encodeURI(ob.name)}`, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + d.service, apikey: d.service, 'x-upsert': 'true', 'content-type': ct },
      body: buf,
    });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || 'HTTP ' + r.status); }
    enviados++;
    if (enviados % 100 === 0) console.log(`  ${enviados} enviados...`);
  } catch (e) { erros++; console.error(`  ERRO ${rel}: ${e.message}`); }
}
async function worker() { while (i < man.objetos.length) { const k = i++; await um(man.objetos[k]); } }
await Promise.all(Array.from({ length: CONC }, worker));

console.log(`\nOK: ${enviados} enviados, ${pulados} já existiam, ${erros} erros (total ${man.objetos.length}).`);
if (erros) process.exit(1);
