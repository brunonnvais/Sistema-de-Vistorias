// migrar-fotos-storage.mjs — Externaliza as fotos (JPEG base64) de vistorias.dados
// para o Storage (bucket vistoria-fotos) e deixa no registro só a URL + miniatura.
// NÃO toca assinaturas/croqui (PNG). Idempotente (pula o que já é URL).
// Uso:
//   node tools/migrar-fotos-storage.mjs                 (dry-run)
//   node tools/migrar-fotos-storage.mjs --only=<id>     (dry-run de 1 vistoria)
//   node tools/migrar-fotos-storage.mjs --only=<id> --apply
//   node tools/migrar-fotos-storage.mjs --apply         (todas)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Client } from 'pg';
import Jimp from 'jimp';

const APPLY = process.argv.includes('--apply');
const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').replace('--only=', '');
const BUCKET = 'vistoria-fotos';
const BK_DIR = path.resolve('scratchpad-backups-fotos-storage');

// Alvo configurável por ambiente (padrão: ONLINE de produção). Para rodar contra
// o stack local ou o servidor próprio sem editar o arquivo, exporte antes:
//   MIGRA_SUPA_URL   = base da API (ex.: http://localhost:8000)
//   MIGRA_DB_URL     = string de conexão do Postgres do alvo
//   MIGRA_SERVICE_KEY= service_role key do alvo
// Segue lendo o ~/.segredos como padrão (produção), nada muda sem as variáveis.
const envTxt = fs.readFileSync(path.join(os.homedir(), '.segredos', 'vistorias-supabase.env'), 'utf8');
const SUPA_URL = (process.env.MIGRA_SUPA_URL || 'https://cvyzjyopuptncgkosjvb.supabase.co').replace(/\/+$/, '');
const dbUrl = (process.env.MIGRA_DB_URL || envTxt.match(/^\s*(?:export\s+)?SUPABASE_DB_URL\s*=\s*(.+)\s*$/m)[1]).trim().replace(/^["']|["']$/g, '');
const SRK = process.env.MIGRA_SERVICE_KEY || (envTxt.match(/^\s*(?:export\s+)?SUPABASE_SERVICE_ROLE_KEY\s*=\s*(.+)\s*$/m) || [])[1];
if (!SRK) { console.error('Falta SUPABASE_SERVICE_ROLE_KEY (no ~/.segredos ou MIGRA_SERVICE_KEY)'); process.exit(1); }
const SERVICE = SRK.trim().replace(/^["']|["']$/g, '');
// SSL só para alvo remoto (https). Local/http dispensa.
const usaSsl = /^https:/i.test(SUPA_URL) && !/localhost|127\.0\.0\.1/.test(dbUrl);

const c = new Client({ connectionString: dbUrl, ssl: usaSsl ? { rejectUnauthorized: false } : false });
let totOrig = 0, totNovo = 0, nFotos = 0, nUp = 0, nErro = 0;
const b64bytes = (d) => { const i = d.indexOf(','); return Math.floor((d.length - i - 1) * 3 / 4); };

async function uploadFull(vid, emp, fid, dataUrl) {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const buf = Buffer.from(b64, 'base64');
  const key = `${emp}/${vid}/${fid}.jpg`;
  const r = await fetch(`${SUPA_URL}/storage/v1/object/${BUCKET}/${key}`, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + SERVICE, apikey: SERVICE, 'x-upsert': 'true', 'content-type': 'image/jpeg', 'cache-control': '3600' },
    body: buf,
  });
  if (!r.ok) { let m = 'HTTP ' + r.status; try { const j = await r.json(); m = j.message || j.error || m; } catch (e) {} throw new Error(m); }
  return `${SUPA_URL}/storage/v1/object/public/${BUCKET}/${key}`;
}
async function thumbOf(dataUrl) {
  try {
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const img = await Jimp.read(Buffer.from(b64, 'base64'));
    if (Math.max(img.bitmap.width, img.bitmap.height) > 380) img.scaleToFit(380, 380);
    img.quality(50);
    const out = await img.getBufferAsync(Jimp.MIME_JPEG);
    return 'data:image/jpeg;base64,' + out.toString('base64');
  } catch (e) { return null; }
}

function randId() { return 'f' + Math.random().toString(36).slice(2, 12); }

async function walk(node, vid, emp) {
  if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) node[i] = await walk(node[i], vid, emp); return node; }
  if (node && typeof node === 'object') {
    // objeto-foto: tem url base64
    if (typeof node.url === 'string' && node.url.startsWith('data:image/jpeg')) {
      nFotos++; const orig = b64bytes(node.url); totOrig += orig;
      const fid = node.id || randId();
      try {
        const th = await thumbOf(node.url);
        if (APPLY) { node.url = await uploadFull(vid, emp, fid, node.url); } else { /* dry */ }
        node.id = fid; if (th) node.thumb = th;
        totNovo += (th ? b64bytes(th) : 0) + 120; nUp++;
      } catch (e) { nErro++; totNovo += orig; }
      return node; // não recursar (evita reprocessar o thumb)
    }
    for (const k of Object.keys(node)) node[k] = await walk(node[k], vid, emp);
    return node;
  }
  if (typeof node === 'string' && node.startsWith('data:image/jpeg')) {
    nFotos++; const orig = b64bytes(node); totOrig += orig;
    const fid = randId();
    try {
      if (APPLY) { const u = await uploadFull(vid, emp, fid, node); totNovo += 120; nUp++; return u; }
      totNovo += 120; nUp++; return node;
    } catch (e) { nErro++; totNovo += orig; return node; }
  }
  return node;
}

const mb = (b) => (b / 1024 / 1024).toFixed(1) + ' MB';
await c.connect();
if (APPLY) fs.mkdirSync(BK_DIR, { recursive: true });
let sql = 'select id, empresa_id, dados from public.vistorias';
if (ONLY) sql += ` where id = '${ONLY}'`;
sql += ' order by id';
const { rows } = await c.query(sql);
console.log(`${rows.length} vistoria(s) · modo: ${APPLY ? 'APLICAR' : 'DRY-RUN'}${ONLY ? ' · só ' + ONLY : ''}\n`);
for (const r of rows) {
  const antesStr = JSON.stringify(r.dados);
  const antes = Buffer.byteLength(antesStr);
  const dados = JSON.parse(antesStr);
  const up0 = nUp, er0 = nErro;
  await walk(dados, r.id, r.empresa_id);
  const depois = Buffer.byteLength(JSON.stringify(dados));
  console.log(`${r.id.padEnd(26)} ${mb(antes).padStart(9)} -> ${mb(depois).padStart(9)}  (${nUp - up0} foto(s), ${nErro - er0} erro)`);
  if (APPLY && nUp > up0) {
    fs.writeFileSync(path.join(BK_DIR, r.id + '.json'), antesStr);
    await c.query('update public.vistorias set dados = $1, atualizado_em = now() where id = $2', [dados, r.id]);
  }
}
console.log(`\nfotos: ${nFotos} · enviadas: ${nUp} · erros: ${nErro}`);
console.log(`peso base64 nos registros: ${mb(totOrig)} -> ${mb(totNovo)} (fica só URL+thumb)`);
if (!APPLY) console.log('\n(DRY-RUN — nada enviado/gravado.)');
await c.end();
