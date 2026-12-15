// conferencia.mjs — checagem final do DESTINO após a migração.
//   - contagens por tabela (e compara com a ORIGEM se ~/.segredos existir)
//   - quantidade de arquivos no Storage vs manifesto + checksum de uma amostra
//   - login do GoTrue respondendo (credencial falsa => 400, não erro de schema)
//   - abrir uma vistoria com foto: baixa 1 foto do destino e confere 200/imagem
//
//   DEST_DB_URL, DEST_URL, DEST_SERVICE_KEY  (destino)
//   STORAGE_DIR  (manifesto da cópia; padrão C:\Users\bsnovais\vistoria-storage-copia)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Client } from 'pg';
import { destino, pgSsl } from './lib-env.mjs';

const d = destino();
const DIR = process.env.STORAGE_DIR || 'C:/Users/bsnovais/vistoria-storage-copia';
const TABELAS = ['empresas', 'perfis', 'vistorias', 'departamentos', 'demandas', 'galerias', 'ordens_servico'];
let falhas = 0;
const ok = (b, m) => { console.log((b ? 'OK  ' : 'FALHA ') + m); if (!b) falhas++; };

// ---- contagens ----
const cd = new Client({ connectionString: d.dbUrl, ...pgSsl(d.dbUrl) });
await cd.connect();
const contaDest = {};
for (const t of TABELAS) { try { contaDest[t] = (await cd.query(`select count(*)::int n from public.${t}`)).rows[0].n; } catch (e) { contaDest[t] = 'erro'; } }
const authUsers = (await cd.query('select count(*)::int n from auth.users')).rows[0].n;
const comSenha = (await cd.query("select count(*)::int n from auth.users where encrypted_password is not null and encrypted_password<>''")).rows[0].n;

// origem (opcional) para comparar
let contaOrig = null;
try {
  const { origem } = await import('./lib-env.mjs');
  const o = origem();
  const co = new Client({ connectionString: o.dbUrl, ...pgSsl(o.dbUrl) });
  await co.connect();
  contaOrig = {};
  for (const t of TABELAS) contaOrig[t] = (await co.query(`select count(*)::int n from public.${t}`)).rows[0].n;
  contaOrig.authUsers = (await co.query('select count(*)::int n from auth.users')).rows[0].n;
  await co.end();
} catch (e) { /* sem ~/.segredos: só mostra destino */ }

console.log('\n--- contagens ---');
for (const t of TABELAS) {
  if (contaOrig) ok(contaDest[t] === contaOrig[t], `${t}: destino=${contaDest[t]} origem=${contaOrig[t]}`);
  else console.log(`  ${t}: ${contaDest[t]}`);
}
if (contaOrig) ok(authUsers === contaOrig.authUsers, `auth.users: destino=${authUsers} origem=${contaOrig.authUsers}`);
else console.log(`  auth.users: ${authUsers}`);
ok(comSenha === authUsers, `usuários com senha: ${comSenha}/${authUsers}`);

// ---- storage: quantidade + checksum de amostra ----
console.log('\n--- storage ---');
const objDest = (await cd.query('select count(*)::int n from storage.objects')).rows[0].n;
let man = { objetos: [] };
try { man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifesto.json'), 'utf8')); } catch (e) {}
ok(objDest === man.objetos.length, `arquivos: destino=${objDest} manifesto=${man.objetos.length}`);

// amostra de checksums (até 20 arquivos distribuídos)
const amostra = [];
const passo = Math.max(1, Math.floor(man.objetos.length / 20));
for (let i = 0; i < man.objetos.length; i += passo) amostra.push(man.objetos[i]);
let okCk = 0;
for (const o of amostra) {
  try {
    const r = await fetch(`${d.url}/storage/v1/object/public/${o.bucket}/${encodeURI(o.name)}`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const sha = crypto.createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex');
    if (sha === o.sha256) okCk++;
  } catch (e) { /* conta como falha abaixo */ }
}
ok(okCk === amostra.length, `checksum da amostra: ${okCk}/${amostra.length} conferem`);

// ---- login GoTrue ----
console.log('\n--- login ---');
try {
  const r = await fetch(`${d.url}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: d.service, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'naoexiste@teste.local', password: 'x' }),
  });
  const j = await r.json().catch(() => ({}));
  ok(r.status === 400 && /invalid/i.test(j.error_code || j.msg || ''), `GoTrue responde (400 invalid): ${r.status} ${j.error_code || ''}`);
} catch (e) { ok(false, 'GoTrue inacessível: ' + e.message); }

// ---- abrir vistoria com foto ----
console.log('\n--- foto de vistoria ---');
const vrow = (await cd.query(
  `select id, dados::text t from public.vistorias where dados::text like $1 limit 1`,
  ['%' + d.url + '/storage/%vistoria-fotos%'])).rows[0];
if (!vrow) { ok(false, 'nenhuma vistoria com URL de foto apontando para o destino'); }
else {
  const m = vrow.t.match(new RegExp(d.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/storage/v1/object/public/vistoria-fotos/[^"\\\\]+'));
  if (!m) ok(false, 'não achei URL de foto na vistoria ' + vrow.id);
  else {
    try {
      const r = await fetch(m[0]);
      ok(r.ok && /image\//.test(r.headers.get('content-type') || ''), `foto carrega (${r.status}, ${r.headers.get('content-type')}) vistoria ${vrow.id}`);
    } catch (e) { ok(false, 'falha ao baixar foto: ' + e.message); }
  }
}

await cd.end();
console.log('\n' + (falhas === 0 ? '==> TUDO OK' : `==> ${falhas} FALHA(S)`));
process.exit(falhas === 0 ? 0 : 1);
