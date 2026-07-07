/* =========================================================================
 * seed.js — Vistoria de exemplo (dados realistas Swift | G3) para demonstração.
 * As fotos são geradas como placeholders coloridos (SVG→dataURL) para não
 * depender de arquivos externos. Itens reais usam fotos da câmera.
 * ========================================================================= */

function _fotoPlaceholder(texto, cor) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">` +
    `<rect width="100%" height="100%" fill="${cor}"/>` +
    `<rect x="12" y="12" width="616" height="456" fill="none" stroke="#ffffff" stroke-width="3" opacity="0.5"/>` +
    `<text x="50%" y="46%" font-family="Arial" font-size="34" fill="#ffffff" text-anchor="middle">FOTO</text>` +
    `<text x="50%" y="58%" font-family="Arial" font-size="22" fill="#ffffff" text-anchor="middle" opacity="0.9">${texto}</text>` +
    `</svg>`;
  return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
}

function criarVistoriaExemplo() {
  const agora = new Date().toISOString();
  const id = 'demo-swift-g3';
  return {
    id,
    empreendimento: 'Swift | G3',
    localizacao: 'Rod. Anhanguera, km 110 - Araraquara/SP',
    tipoImovel: 'Comercial / Logístico',
    periodoInicio: '2026-06-22',
    periodoFim: '2026-06-24',
    vistoriador: 'Eng. Responsável VS',
    cliente: 'Swift (JBS)',
    mesAnoRef: '06/2026',
    tipoVistoria: 'anual',
    status: 'em_andamento',
    consideracoesFinais: '',
    assinaturas: { responsavel: null, locador: null, vistoriador: null },
    criadoEm: agora,
    atualizadoEm: agora,
    itens: [
      {
        id: 'i1',
        sistema: 'CIVIL',
        subarea: 'Fachada',
        fotos: [_fotoPlaceholder('Fachada - fissura', '#2563eb')],
        situacao: 'NaoConforme',
        descricao:
          'Fissura mapeada no revestimento da fachada principal, próximo à viga de coroamento. Indício de infiltração.',
        grauRisco: 'Medio',
        probabilidade: 3,
        severidade: 2,
        responsabilidade: 'VS',
        categoria: 'Anomalia',
        criadoEm: agora,
      },
      {
        id: 'i2',
        sistema: 'AREA_FRIA',
        subarea: 'Docas',
        fotos: [_fotoPlaceholder('Doca 13 - botoeira', '#0891b2')],
        situacao: 'NaoConforme',
        descricao:
          'Doca 13 – Botoeira de comando da niveladora danificada, sem capa de proteção. Risco de choque e mau contato.',
        grauRisco: 'Critico',
        probabilidade: 4,
        severidade: 3,
        responsabilidade: 'Locatario',
        categoria: 'Falha de Manutenção',
        criadoEm: agora,
      },
      {
        id: 'i3',
        sistema: 'AREA_FRIA',
        subarea: 'Detector de Amônia',
        fotos: [_fotoPlaceholder('Detector NH3', '#0891b2')],
        situacao: 'Conforme',
        descricao:
          'Detectores de amônia (NH3) da câmara de congelados em operação, com etiqueta de calibração vigente.',
        grauRisco: 'Minimo',
        responsabilidade: 'Locatario',
        categoria: null,
        criadoEm: agora,
      },
      {
        id: 'i4',
        sistema: 'ELETRICO',
        subarea: 'Painéis de Distribuição',
        fotos: [_fotoPlaceholder('QGBT - identificacao', '#d97706')],
        situacao: 'NaoConforme',
        descricao:
          'QGBT sem identificação dos circuitos e sem diagrama unifilar afixado. Falta de sinalização de risco elétrico.',
        grauRisco: 'Medio',
        probabilidade: 3,
        severidade: 3,
        responsabilidade: 'VS',
        categoria: 'Falha de Manutenção',
        criadoEm: agora,
      },
      {
        id: 'i5',
        sistema: 'INCENDIO',
        subarea: 'Sprinklers',
        fotos: [_fotoPlaceholder('Sprinkler obstruido', '#dc2626')],
        situacao: 'NaoConforme',
        descricao:
          'Bico de sprinkler obstruído por paletização acima da altura permitida em parte do mezanino. Comprometimento do alcance do chuveiro automático.',
        grauRisco: 'Critico',
        probabilidade: 5,
        severidade: 4,
        responsabilidade: 'Locatario',
        categoria: 'Anomalia',
        criadoEm: agora,
      },
      {
        id: 'i6',
        sistema: 'INCENDIO',
        subarea: 'Extintores',
        fotos: [_fotoPlaceholder('Extintor - recarga', '#dc2626')],
        situacao: 'NaoConforme',
        descricao:
          'Extintores ABC do corredor de expedição com carga vencida (validade ultrapassada em 2 meses).',
        grauRisco: 'Medio',
        probabilidade: 4,
        severidade: 2,
        responsabilidade: 'Locatario',
        categoria: 'Falha de Manutenção',
        criadoEm: agora,
      },
    ],
    subareasCustom: {},
  };
}
