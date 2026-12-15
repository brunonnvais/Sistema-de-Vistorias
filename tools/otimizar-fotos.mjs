// otimizar-fotos.mjs — Recompacta as fotos (JPEG base64) dentro de vistorias.dados
// para aliviar o peso no celular. NÃO toca assinaturas/croqui (são PNG).
// Uso:
//   node tools/otimizar-fotos.mjs            (dry-run: só mostra o que faria)
//   node tools/otimizar-fotos.mjs --apply    (grava, com backup em scratchpad)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Client } from 'pg';
import Jimp from 'jimp';

const APPLY = process.argv.includes('--apply');
const MAXDIM = 1000;           // px no maior lado
const Q = 50;                  // qualidade JPEG
const SKIP_BYTES = 120 * 1024; // já pequeno o bastante → pula (idempotente)
const BK_DIR = path.resolve('scratchpad-backups-fotos');

const envTxt = fs.readFileSync(path.join(os.homedir(), '.segredos', 'vistorias-supabase.env'), 'utf8');
const url = envTxt.match(/^\s*(?:export\s+)?SUPABASE_DB_URL\s*=\s*(.+)\s*$/m)[1].trim().replace(/^["']|["']$/g, '');
const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

let totOrig = 0, totNovo = 0, nFotos = 0, nRecomp = 0;

function b64bytes(dataUrl) { const i = dataUrl.indexOf(','); return Math.floor((dataUrl.length - i - 1) * 3 / 4); }

async function recompress(dataUrl) {
  nFotos++;
  const orig = b64bytes(dataUrl);
  try {
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const buf = Buffer.from(b64, 'base64');
    const img = await Jimp.read(buf);
    const bigger = Math.max(img.bitmap.width, img.bitmap.height);
    const precisa = bigger > MAXDIM || orig > SKIP_BYTES;
    if (!precisa) { totOrig += orig; totNovo += orig; return dataUrl; }
    if (bigger > MAXDIM) img.scaleToFit(MAXDIM, MAXDIM);
    img.quality(Q);
    const out = await img.getBufferAsync(Jimp.MIME_JPEG);
    const novoDataUrl = 'data:image/jpeg;base64,' + out.toString('base64');
    const novo = out.length;
    // nunca deixa crescer
    if (novo >= orig) { totOrig += orig; totNovo += orig; return dataUrl; }
    totOrig += orig; totNovo += novo; nRecomp++;
    return novoDataUrl;
  } catch (e) {
    totOrig += orig; totNovo += orig; return dataUrl; // em erro, mantém original
  }
}

async function walk(node) {
  if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) node[i] = await walk(node[i]); return node; }
  if (node && typeof node === 'object') { for (const k of Object.keys(node)) node[k] = await walk(node[k]); return node; }
  if (typeof node === 'string' && node.startsWith('data:image/jpeg')) return await recompress(node);
  return node;
}

const mb = (b) => (b / 1024 / 1024).toFixed(1) + ' MB';

await c.connect();
if (APPLY) fs.mkdirSync(BK_DIR, { recursive: true });
const { rows } = await c.query('select id, dados from public.vistorias order by id');
console.log(`${rows.length} vistorias · modo: ${APPLY ? 'APLICAR (com backup)' : 'DRY-RUN'}\n`);
for (const r of rows) {
  const antesStr = JSON.stringify(r.dados);
  const antes = Buffer.byteLength(antesStr);
  const dados = JSON.parse(antesStr); // cópia
  const o0 = totOrig, n0 = totNovo, rc0 = nRecomp;
  await walk(dados);
  const depoisStr = JSON.stringify(dados);
  const depois = Buffer.byteLength(depoisStr);
  const mudou = nRecomp > rc0;
  console.log(`${r.id.padEnd(26)} ${mb(antes).padStart(9)} -> ${mb(depois).padStart(9)}  (${nRecomp - rc0} foto(s) recomp.)`);
  if (APPLY && mudou) {
    fs.writeFileSync(path.join(BK_DIR, r.id + '.json'), antesStr);
    // Bump no carimbo de upload p/ os aparelhos buscarem a versão leve na próxima
    // abertura. O conteúdo (dados.atualizadoEm) é preservado, então o v105 nunca
    // deixa isso sobrescrever trabalho local mais novo.
    await c.query('update public.vistorias set dados = $1, atualizado_em = now() where id = $2', [dados, r.id]);
  }
}
console.log(`\nTOTAL fotos JPEG: ${nFotos} · recompactadas: ${nRecomp}`);
console.log(`Peso das fotos: ${mb(totOrig)} -> ${mb(totNovo)}  (economia ${mb(totOrig - totNovo)})`);
if (!APPLY) console.log('\n(DRY-RUN — nada gravado. Rode com --apply para aplicar.)');
await c.end();
