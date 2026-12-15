import fs from 'node:fs';
const PDFJS = new URL("../js/pdf.js", import.meta.url);
const TEXTS = [];
function makeDoc() {
  const internal = { pageSize: { getWidth: () => 210, getHeight: () => 297, width: 210, height: 297 }, getNumberOfPages: () => 1, pages: [] };
  const handler = { get(t, p) {
    if (p === 'internal') return internal;
    if (p === 'text') return (txt) => { TEXTS.push(Array.isArray(txt) ? txt.join(' ') : String(txt == null ? '' : txt)); return proxy; };
    if (p === 'splitTextToSize') return (s) => String(s == null ? '' : s).split('\n');
    if (p === 'getTextWidth') return (s) => String(s == null ? '' : s).length * 2;
    if (p === 'getNumberOfPages') return () => 1;
    if (p === 'save') return () => { TEXTS.push('[[SAVE CALLED]]'); };
    if (p === 'output') return () => new ArrayBuffer(0);
    if (p === 'then') return undefined;
    return () => proxy;
  } };
  const proxy = new Proxy({}, handler);
  return proxy;
}
globalThis.window = globalThis;
globalThis.jspdf = { jsPDF: function () { return makeDoc(); } };
globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {}, fillRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {}, save() {}, restore() {}, setTransform() {}, scale() {}, translate() {} }), toDataURL: () => 'data:image/jpeg;base64,/9j/AAAQSkZJRg==', width: 800, height: 600, style: {} }) };
class FakeImg { constructor() { this.width = 800; this.height = 600; this.naturalWidth = 800; this.naturalHeight = 600; } set src(_v) { setTimeout(() => { if (this.onload) this.onload(); }, 0); } }
globalThis.Image = FakeImg;
const src = fs.readFileSync(PDFJS, 'utf8');
eval(src + '\n;globalThis.PDFLaudo = PDFLaudo;');

const os = {
  codigo: 'OS0011', status: 'em_execucao', imovel: 'RJM267', endereco: 'Rua X', areaLocada: 'Kitnet 6', locatario: 'Fulano',
  tipo: 'corretiva', responsabilidade: 'Proprietário', prioridade: 'alta', especialidades: ['Pedreiro', 'Encanador'],
  maoDeObra: 'propria', insumos: '3 sacos cimento; 40 areia', observacoes: 'Cliente reclamou de vazamento',
  previsaoInicio: '2026-10-28', previsaoTermino: '2026-10-29',
  itens: [{ codigo: 'I1', ambiente: 'Cozinha', item: 'Vazamento sifão', observacao: 'Observação do item cozinha', statusItem: 'concluido',
    fotosAntes: [{ url: 'http://x/a.jpg', descricao: 'Antes: sifão quebrado' }],
    fotosDepois: [{ url: 'http://x/d.jpg', descricao: 'Depois: sifão novo', statusFoto: 'concluido' }],
    tarefas: [{ texto: 'Trocar sifão', feito: true }] }],
  sessoes: [], assinaturas: {},
};
try {
  await globalThis.PDFLaudo.gerarOS(os, { empresaNome: 'VS', rotulos: { imovel: 'Imóvel', area: 'Área', ocupante: 'Locatário' }, itemStatusLabel: (s) => s || '—' });
  const all = TEXTS.join('\n'); const tem = (s) => all.includes(s);
  console.log('>>> gerarOS RODOU sem erro. text linhas:', TEXTS.length);
  console.log('save chamado                 ', tem('[[SAVE CALLED]]'));
  console.log('RELATÓRIO FOTOGRÁFICO        ', tem('RELATÓRIO FOTOGRÁFICO'));
  console.log('obs do item no fotográfico   ', tem('Observação do item cozinha'));
  console.log('legenda ANTES                ', tem('Antes: sifão quebrado'));
  console.log('legenda DEPOIS               ', tem('Depois: sifão novo'));
  console.log('SEM "Assinaturas de conclusão"', !tem('Assinaturas de conclusão'));
} catch (e) { console.log('>>> ERRO:', e && e.stack || e); }
