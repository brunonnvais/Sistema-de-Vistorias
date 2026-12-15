// Harness: roda PDFLaudo.gerarImovel com jsPDF simulado e captura os text().
import fs from 'node:fs';
const PDFJS = new URL('../js/pdf.js', import.meta.url);

const TEXTS = [];
function makeDoc() {
  const internal = { pageSize: { getWidth: () => 210, getHeight: () => 297, width: 210, height: 297 }, getNumberOfPages: () => 1, pages: [] };
  const handler = {
    get(t, prop) {
      if (prop === 'internal') return internal;
      if (prop === 'text') return (txt) => { if (Array.isArray(txt)) TEXTS.push(txt.join(' ')); else TEXTS.push(String(txt == null ? '' : txt)); return proxy; };
      if (prop === 'splitTextToSize') return (s) => String(s == null ? '' : s).split('\n');
      if (prop === 'getTextWidth') return (s) => String(s == null ? '' : s).length * 2;
      if (prop === 'getNumberOfPages') return () => 1;
      if (prop === 'output') return () => new ArrayBuffer(0);
      if (prop === 'then') return undefined; // não é thenable
      return (..._a) => proxy; // qualquer outro método: no-op encadeável
    },
  };
  const proxy = new Proxy({}, handler);
  return proxy;
}

// ---- stubs de ambiente de navegador ----
globalThis.window = globalThis;
globalThis.jspdf = { jsPDF: function () { return makeDoc(); } };
globalThis.document = {
  createElement: () => ({ getContext: () => ({ drawImage() {}, fillRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {}, save() {}, restore() {}, setTransform() {}, scale() {}, translate() {} }), toDataURL: () => '', width: 0, height: 0, style: {} }),
};
class FakeImg { set src(_v) { setTimeout(() => { if (this.onerror) this.onerror(new Error('no img in node')); }, 0); } }
globalThis.Image = FakeImg;

// ---- carrega o pdf.js e expõe PDFLaudo ----
const src = fs.readFileSync(PDFJS, 'utf8');
eval(src + '\n;globalThis.PDFLaudo = PDFLaudo;');

const v = {
  id: 'x1', codigo: 'VRI0007', modo: 'imovel', tipoTermo: 'inicial',
  empreendimento: 'AE18 e AE19', cliente: 'Estrutural', locadora: 'VRI Negócios e Participações Ltda', locataria: 'Estrutural Desenvolvimento Imobiliário Ltda',
  endereco: 'Rua X, Valinhos/SP', dataVistoria: '2026-10-19', dataVistoriaFim: '2026-10-19',
  vistoriador: 'PAULO CESAR CARRIO',
  ambientes: [{ id: 'a1', nome: 'Garagem', sistema: 'GERAL', itens: [{ id: 'i1', nome: 'Piso', conformidade: 'Conforme', classificacao: 'Bom', fotos: [] }] }],
  resumo: { chaves: [], medidores: [] },
  assinaturas: { vistoriador: { nome: 'PAULO CESAR CARRIO', documento: '322.051.458-86' } },
  signatarios: [
    // Novo modelo: nome = PARTE, representante opcional, titulo = papel no contrato.
    { nome: 'VRI Negócios e Participações Ltda', representante: 'Antonio Augusto Verucci', documento: '318.924.928-81', titulo: 'Locadora' },
    { nome: 'Estrutural Desenvolvimento Imobiliário Ltda', representante: 'Joel de Menezes Carvalho', documento: '095.855.438-26', titulo: 'Locatária' },
    { nome: 'Estrutural Desenvolvimento Imobiliário Ltda', representante: 'Rodrigo de Credo', documento: '222.325.468-37', titulo: 'Locatária' },
    // Pessoa física que assina direto (sem representante):
    { nome: 'João da Silva', documento: '123.456.789-00', titulo: 'Locatário' },
    // Formato ANTIGO (v110) — precisa ser migrado tolerante pelo PDF:
    { nome: 'Fulano Antigo', documento: '999.999.999-99', titulo: 'Representante da Locatária', empresa: 'Empresa Legada Ltda' },
  ],
  cidadeAssinatura: 'Valinhos', dataAssinatura: '2026-10-20',
};

try {
  await globalThis.PDFLaudo.gerarImovel(v, {});
  const all = TEXTS.join('\n');
  const tem = (s) => all.includes(s);
  console.log('>>> gerarImovel RODOU sem erro. Linhas de texto capturadas:', TEXTS.length);
  console.log('ID no PDF (ID: VRI0007)        ', tem('ID: VRI0007'));
  console.log('\n--- Conferências da página de assinaturas ---');
  console.log('cabeçalho "ASSINATURAS:"                   ', tem('ASSINATURAS:'));
  console.log('PARTE empresa (ESTRUTURAL ... LTDA)        ', tem('ESTRUTURAL DESENVOLVIMENTO IMOBILIÁRIO LTDA'));
  console.log('Representante: Joel de Menezes Carvalho    ', tem('Representante: Joel de Menezes Carvalho'));
  console.log('Representante: Rodrigo de Credo            ', tem('Representante: Rodrigo de Credo'));
  console.log('Papel MAIÚSCULO "LOCATÁRIA"                 ', tem('LOCATÁRIA'));
  console.log('PF JOÃO DA SILVA (sem representante)        ', tem('JOÃO DA SILVA'));
  console.log('PF João NÃO tem linha "Representante:"      ', !tem('Representante: João'));
  console.log('Migração antiga: EMPRESA LEGADA LTDA        ', tem('EMPRESA LEGADA LTDA'));
  console.log('Migração antiga: Representante: Fulano      ', tem('Representante: Fulano Antigo'));
  console.log('SEM "Representante da Locatária" (papel)    ', !tem('Representante da Locatária'));
  console.log('CPF/CNPJ do Joel                           ', tem('095.855.438-26'));
  console.log('Vistoriador na lista                       ', tem('Vistoriador'));
  console.log('Aviso in loco = visto                      ', tem('apenas um VISTO') || tem('VISTO de acompanhamento'));
  console.log('\n--- trecho com ASSINATURAS ---');
  const idx = TEXTS.findIndex((t) => t.includes('ASSINATURAS:'));
  console.log(TEXTS.slice(idx, idx + 22).join(' | '));
} catch (e) {
  console.log('>>> ERRO ao rodar gerarImovel:', e && e.stack || e);
}
