#!/usr/bin/env node
/* =========================================================================
 * verificar.js — Rede de regressão do app, sem Docker nem navegador.
 *
 * Pega a classe de erro que o `node --check` NÃO pega: função chamada mas
 * nunca definida (foi assim que a v55 quebrou as telas da VRI). Faz duas
 * coisas:
 *   1) scan estático "chamada sem definição" em cada .js do app;
 *   2) carrega o app num DOM simulado e RENDERIZA as telas principais como
 *      cada papel, falhando em qualquer ReferenceError.
 *
 * Uso:  node tools/verificar.js
 * Sai com código != 0 se algo falhar (serve para rodar antes de publicar).
 * ========================================================================= */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const RAIZ = path.dirname(__dirname);

let falhas = 0;
const ok = (n, c, extra) => { console.log((c ? '  OK   ' : '  FALHA ') + n + (c || !extra ? '' : '\n         ' + extra)); if (!c) falhas++; };

/* -------- 1) scan estático de função chamada mas não definida -------- */
function scanArquivo(rel, externosOk) {
  const s = fs.readFileSync(path.join(RAIZ, rel), 'utf8');
  let t = s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const def = new Set();
  for (const m of t.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)/g)) def.add(m[1]);
  for (const m of t.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g)) def.add(m[1]);
  for (const m of t.matchAll(/\(([^()]*)\)\s*(?:=>|\{)/g)) {
    for (const p of m[1].split(/[,\s]+/)) { const x = p.trim().replace(/^\.\.\./, ''); if (/^[A-Za-z_$][\w$]*$/.test(x)) def.add(x); }
  }
  const builtins = new Set(('if for while switch catch function return typeof new delete void await async ' +
    'Promise Array Object String Number Boolean Date Math JSON Map Set RegExp Error parseInt parseFloat isNaN ' +
    'setTimeout setInterval clearTimeout clearInterval requestAnimationFrame fetch alert confirm prompt indexedDB ' +
    'localStorage sessionStorage document window navigator location console URL Blob FileReader Image atob btoa ' +
    'crypto structuredClone this super do else try finally throw yield of in instanceof ' +
    'encodeURIComponent decodeURIComponent encodeURI decodeURI escape unescape').split(/\s+/));
  const externos = new Set(externosOk || []);
  const suspeitos = new Set();
  // Parêntese colado ao nome (estilo do código): evita falsos positivos de
  // texto em português como "corrigido (antes × depois)".
  for (const m of t.matchAll(/(?<![\w.$])([A-Za-z_$][\w$]*)\(/g)) {
    const c = m[1];
    if (def.has(c) || builtins.has(c) || externos.has(c)) continue;
    if (/[À-ÿ]/.test(c)) continue;            // palavra acentuada em template
    if (/^[A-Z]/.test(c)) continue;           // Construtor/módulo (externo)
    if (!/[a-z]/.test(c)) continue;           // ruído
    suspeitos.add(c);
  }
  return [...suspeitos];
}

console.log('1) scan de função chamada mas não definida');
const externosApp = ['Auth', 'Sync', 'DB', 'OSData', 'ImageUtil', 'PDFLaudo', 'SignaturePad', 'MODELO_VRI',
  'criarVistoriaExemplo', 'LOCAIS_PADRAO', 'PADRAO_VS', 'TIPOS_VISTORIA', 'MODELO_LAUDO', 'simboloVS'];
// nomes que o scan não reconhece como definidos por serem métodos/telas válidas
const conhecidos = ['telaAmbiente', 'telaAmbientes', 'telaResumoImovel', 'telaItemImovel', 'telaHubImovel',
  'telaAssinaturasImovel', 'telaOSNova', 'telaOSHome', 'telaOSDetalhe', 'telaOSEspecialidades',
  'gerarPDFCorretiva', 'renderItemForm', 'execItemOS'];
for (const arq of ['js/app.js', 'js/os.js']) {
  const susp = scanArquivo(arq, externosApp.concat(conhecidos)).filter((c) => {
    // remove ruído de palavras soltas dentro de templates (sem camelCase e não é tela/os)
    return /[A-Z]/.test(c) || /^(tela|gerar|abrir|salvar|render|capturar|sugest|nova|novo|os|carregar|sincron|numerar|estat|unidades|info|escala|texto|migrar|responsav|sistemas|cfg|pode|cor|dias|exec|grau|osEsp|osNome|osPerfis|osItemStatus|reset|entrar|sair|bloco)/i.test(c);
  });
  ok('scan ' + arq, susp.length === 0, 'suspeitos: ' + susp.join(', '));
}

/* -------- 2) render das telas num DOM simulado -------- */
let ultimoHTML = '';
function el() {
  const e = { _h: '', style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    value: '', textContent: '', hidden: false, set innerHTML(v) { this._h = v; ultimoHTML = v; }, get innerHTML() { return this._h; },
    appendChild() {}, removeChild() {}, setAttribute() {}, getAttribute: () => null, addEventListener() {}, removeEventListener() {},
    remove() {}, focus() {}, click() {}, querySelector: () => el(), querySelectorAll: () => [],
    getContext: () => ({ drawImage() {}, fillRect() {} }), toDataURL: () => 'data:,' };
  return e;
}
const appEl = el();
const capturados = [];
global.window = global; global.addEventListener = () => {}; global.removeEventListener = () => {}; global.scrollTo = () => {};
global.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
global.requestAnimationFrame = (fn) => setTimeout(fn, 0); global.setInterval = () => 0;
global.alert = () => {}; global.confirm = () => true; global.prompt = () => null;
global.crypto = { randomUUID: () => 'id-' + Math.random().toString(36).slice(2) };
global.document = { getElementById: (id) => (id === 'app' ? appEl : el()), querySelector: () => el(), querySelectorAll: () => [],
  createElement: () => el(), createElementNS: () => el(), addEventListener: (ev, fn) => { if (ev === 'DOMContentLoaded') capturados.push(fn); },
  removeEventListener() {}, body: el(), head: el(), documentElement: { style: {}, setAttribute() {} }, title: 'VS', readyState: 'complete' };
global.navigator = { userAgent: 'node', onLine: false, geolocation: null, storage: { persist: () => Promise.resolve(true) } };
global.location = { hostname: 'localhost', hash: '#/', href: 'http://localhost/#/', replace() {}, reload() {} };
const store = {}; global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
global.indexedDB = { open() { const r = {}; setTimeout(() => { r.result = { objectStoreNames: { contains: () => true }, transaction: () => ({ objectStore: () => ({ put: () => rq(), get: () => rq(null), getAll: () => rq([]), delete: () => rq(), createIndex() {} }) }), createObjectStore: () => ({ createIndex() {} }) }; r.onupgradeneeded && r.onupgradeneeded({ target: r }); r.onsuccess && r.onsuccess(); }, 0); return r; function rq(v) { const o = {}; setTimeout(() => { o.result = v; o.onsuccess && o.onsuccess(); }, 0); return o; } } };
global.Image = class { set src(_) { setTimeout(() => this.onload && this.onload(), 0); } };
global.fetch = () => Promise.reject(new Error('sem rede'));
global.supabase = { createClient: () => ({
  auth: { getSession: async () => ({ data: { session: { user: { id: 'u1', email: 'x@x' } } } }), onAuthStateChange() {}, signInWithPassword: async () => ({ data: {} }), signOut: async () => ({}) },
  from() { const resp = Promise.resolve({ data: [], error: null }); const q = { select() { return q; }, eq() { return q; }, order() { return q; }, single: () => Promise.resolve({ data: null }), upsert() { return q; }, insert() { return q; }, update() { return q; }, then: resp.then.bind(resp) }; return q; },
  functions: { invoke: async () => ({ data: null }) } }) };

for (const f of ['js/data.js', 'js/logo.js', 'js/supabase-config.js', 'js/auth.js', 'js/db.js', 'js/sync.js', 'js/os.js', 'js/image.js', 'js/signature.js', 'js/seed.js', 'js/grid.js', 'vendor/jspdf.umd.min.js', 'js/pdf.js', 'js/app.js']) {
  try { vm.runInThisContext(fs.readFileSync(path.join(RAIZ, f), 'utf8'), { filename: f }); } catch (e) { ok('carregar ' + f, false, e.message); }
}

const erros = [];
process.on('uncaughtException', (e) => erros.push(e.message));
const perfil = (papel, permissoes, modo) => { store['vs_perfil_u1'] = JSON.stringify({ nome: 'T', papel, ativo: true, empresaId: 'e1', plataforma: false, departamentoId: null, permissoes, empresaNome: 'X', empresaLogo: null, empresaModo: modo }); };

async function renderiza(nome, hash, papel, permissoes, modo, precisa) {
  ultimoHTML = ''; erros.length = 0; perfil(papel, permissoes, modo);
  location.hash = hash; location.href = 'http://localhost/' + hash;
  for (const fn of capturados) { try { await fn(); } catch (e) { erros.push(e.message); } }
  await new Promise((r) => setTimeout(r, 250));
  const ref = erros.filter((e) => /is not defined|ReferenceError/.test(e));
  ok(nome, !ref.length && precisa.test(ultimoHTML), ref.length ? ('ReferenceError: ' + ref[0]) : ('não bateu; trecho: ' + ultimoHTML.replace(/\s+/g, ' ').slice(0, 120)));
}

(async () => {
  console.log('\n2) render das telas (DOM simulado)');
  // Seletor de sistema (nova tela de entrada em '/')
  await renderiza('seletor de sistema', '#/', 'admin', {}, 'imovel', /Escolha o sistema|Sistema de OS|Vistorias/);
  await renderiza('seletor mostra atalho de OS', '#/', 'admin', {}, 'imovel', /data-go="\/os"/);
  await renderiza('seletor mostra painel do gestor', '#/', 'admin', {}, 'imovel', /data-go="\/painel"/);
  // VRI (imóvel) — home de vistorias agora em /vistorias
  await renderiza('home de vistorias VRI', '#/vistorias', 'admin', {}, 'imovel', /Minhas vistorias|Nova vistoria/);
  await renderiza('nova vistoria VRI', '#/nova', 'admin', {}, 'imovel', /Nova vistoria de imóvel|Tipo de vistoria/);
  await renderiza('painel de OS', '#/os', 'admin', {}, 'imovel', /gf-table|Código/);
  await renderiza('abrir OS', '#/os/nova', 'admin', {}, 'imovel', /Abrir OS|Identificação/);
  await renderiza('especialidades (gestor)', '#/os/especialidades', 'admin', {}, 'imovel', /Especialidades/);
  await renderiza('config do termo', '#/config-termo', 'admin', {}, 'imovel', /Configuração do termo/);
  await renderiza('painel do gestor VRI', '#/painel', 'admin', {}, 'imovel', /Painel do gestor|Ordens de Serviço|Vistorias/);
  // Predial (VSA) — seletor + home de vistorias
  await renderiza('seletor predial mostra OS', '#/', 'admin', {}, 'predial', /data-go="\/os"/);
  await renderiza('home de vistorias predial', '#/vistorias', 'admin', {}, 'predial', /Nova vistoria|Cliente|Empreendimento|Minhas vistorias/);
  await renderiza('painel do gestor predial', '#/painel', 'admin', {}, 'predial', /Painel do gestor|Ordens de Serviço|Vistorias/);
  await renderiza('nova vistoria predial', '#/nova', 'admin', {}, 'predial', /Nova vistoria|Cliente|Empreendimento/);
  await renderiza('abrir OS no predial (rótulo Local)', '#/os/nova', 'admin', {}, 'predial', /Abrir OS|Local \/ unidade|Identificação/);

  console.log('\n' + (falhas ? falhas + ' VERIFICAÇÃO(ÕES) FALHARAM' : 'TUDO VERDE'));
  process.exit(falhas ? 1 : 0);
})();
