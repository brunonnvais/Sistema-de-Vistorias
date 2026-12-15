// lib-env.mjs — leitura de segredos e parâmetros da migração.
// NUNCA imprime segredos. Fonte online: ~/.segredos/vistorias-supabase.env
// Destino: variáveis de ambiente (parametrizado, nada fixo no código).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function lerEnvArquivo(p) {
  const txt = fs.readFileSync(p, 'utf8');
  const pega = (k) => {
    const m = txt.match(new RegExp('^\\s*(?:export\\s+)?' + k + '\\s*=\\s*(.+)\\s*$', 'm'));
    return m ? m[1].trim().replace(/^["']|["']$/g, '') : null;
  };
  return pega;
}

// ---- ONLINE (origem), só leitura ----
export function origem() {
  const p = path.join(os.homedir(), '.segredos', 'vistorias-supabase.env');
  const g = lerEnvArquivo(p);
  const dbUrl = g('SUPABASE_DB_URL');
  const service = g('SUPABASE_SERVICE_ROLE_KEY');
  const url = g('SUPABASE_URL') || 'https://cvyzjyopuptncgkosjvb.supabase.co';
  if (!dbUrl) throw new Error('Falta SUPABASE_DB_URL em ~/.segredos');
  return { dbUrl, service, url, host: new URL(url).host };
}

// ---- DESTINO (parametrizado por ambiente) ----
// DEST_DB_URL       postgres://... do servidor novo (ou stack local no ensaio)
// DEST_URL          http(s)://endereço público do destino (gateway)
// DEST_SERVICE_KEY  service_role do destino (gerada no servidor)
// NEW_HOST          host que vai nas URLs reescritas (ex.: servidor real; no
//                   ensaio pode ser fictício p/ prévia, ou localhost:8000 p/ carregar fotos)
export function destino() {
  const dbUrl = process.env.DEST_DB_URL;
  const url = process.env.DEST_URL;
  const service = process.env.DEST_SERVICE_KEY;
  const newHost = process.env.NEW_HOST || (url ? new URL(url).host : null);
  const faltando = [];
  if (!dbUrl) faltando.push('DEST_DB_URL');
  if (!url) faltando.push('DEST_URL');
  if (!service) faltando.push('DEST_SERVICE_KEY');
  if (faltando.length) throw new Error('Faltam variáveis de destino: ' + faltando.join(', '));
  return { dbUrl, url, service, newHost, host: new URL(url).host };
}

// SSL: online exige; destino local (localhost/127.0.0.1) não suporta.
// Permite forçar via DEST_DB_SSL=on|off.
export function pgSsl(connStr) {
  const forca = (process.env.DEST_DB_SSL || '').toLowerCase();
  if (forca === 'off') return {};
  if (forca === 'on') return { ssl: { rejectUnauthorized: false } };
  let host = '';
  try { host = new URL(connStr).hostname; } catch (e) {}
  const local = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  return local ? {} : { ssl: { rejectUnauthorized: false } };
}
