/* =========================================================================
 * data.js — Constantes do domínio: sistemas, subáreas, matriz de risco IBAPE,
 * textos padrão do laudo VS. Tudo em pt-BR.
 * ========================================================================= */

// Sistemas construtivos e subáreas padrão (editáveis em runtime pelo técnico).
const SISTEMAS = {
  CIVIL: {
    label: 'Civil',
    cor: '#2563eb',
    subareas: [
      'Limpeza e organização',
      'Manutenção e conservação',
      'Infraestrutura',
      'Área Administrativa',
      'Fachada',
      'Acesso PCD',
      'Sanitários',
      'Esquadrias',
    ],
  },
  AREA_FRIA: {
    label: 'Área Fria (Operacional)',
    cor: '#0891b2',
    subareas: [
      'Detector de Amônia',
      'Estrutural',
      'Porta-palete',
      'Pisos',
      'Docas',
    ],
  },
  ELETRICO: {
    label: 'Sistema Elétrico',
    cor: '#d97706',
    subareas: [
      'Entrada de Energia e Medição',
      'Infra Elétrica',
      'Painéis de Distribuição',
      'Iluminação',
    ],
  },
  INCENDIO: {
    label: 'Prevenção e Combate a Incêndio',
    cor: '#dc2626',
    subareas: [
      'SDA',
      'Válvulas de Governo e Alarme (VGAs)',
      'Bombas',
      'Portas Corta-Fogo (PCFs)',
      'Sprinklers',
      'Alarmes',
      'Sinalização',
      'Hidrantes',
      'Extintores',
    ],
  },
};

const ORDEM_SISTEMAS = ['CIVIL', 'AREA_FRIA', 'ELETRICO', 'INCENDIO'];

// Padrão VS (Grupo Serbom): pré-preenchido em toda NOVA vistoria.
// >>> Ajuste os valores abaixo para o padrão oficial da VS. <<<
const PADRAO_VS = {
  empreendimento: 'Centro Logístico VSA Anhanguera',
  localizacao: 'SP-330, s/nº - Vila Jaraguá, São Simão - SP, 05275-000',
  tipoImovel: 'Logístico',
};

// Locais/empreendimentos padrão. O local com planta/mapa nulos usa as imagens
// embutidas (img/planta.png e img/mapa.png). Novos locais (G3, G2, G1...) são
// cadastrados na tela "Locais", com suas próprias imagens.
const LOCAIS_PADRAO = [
  {
    id: 'anhanguera',
    nome: 'Centro Logístico VSA Anhanguera',
    endereco: 'SP-330, s/nº - Vila Jaraguá, São Simão - SP, 05275-000',
    tipoImovel: 'Logístico',
    planta: null, // null => usa img/planta.png embutida
    mapa: null, // null => usa img/mapa.png embutida
    padrao: true,
  },
];

// Tipos de vistoria (definem o título da capa do relatório).
const TIPOS_VISTORIA = [
  { v: 'anual', label: 'Vistoria Anual', tituloCapa: 'RELATÓRIO ANUAL' },
  { v: 'pontual', label: 'Vistoria Pontual', tituloCapa: 'RELATÓRIO DE VISTORIA' },
  { v: 'entrega', label: 'Entrega de Área', tituloCapa: 'RELATÓRIO DE ENTREGA DE ÁREA' },
  { v: 'reforma', label: 'Vistoria de Reforma / Obra', tituloCapa: 'RELATÓRIO DE VISTORIA DE OBRA' },
];

// Graus de risco e cores (padrão laudo VS).
const GRAUS_RISCO = {
  Minimo: { label: 'Mínimo', cor: '#16a34a', peso: 1 },
  Medio: { label: 'Médio', cor: '#f59e0b', peso: 2 },
  Critico: { label: 'Crítico', cor: '#dc2626', peso: 3 },
};

// Probabilidade (1–5) — IBAPE.
const PROBABILIDADE = [
  { v: 1, label: 'Rara' },
  { v: 2, label: 'Extremamente remota' },
  { v: 3, label: 'Remota' },
  { v: 4, label: 'Razoavelmente provável' },
  { v: 5, label: 'Provável' },
];

// Severidade (1–4) — IBAPE.
const SEVERIDADE = [
  { v: 1, label: 'Desprezível' },
  { v: 2, label: 'Marginal' },
  { v: 3, label: 'Crítica' },
  { v: 4, label: 'Catastrófica' },
];

/* Matriz de risco IBAPE (Probabilidade × Severidade) → 3 níveis.
 * Linhas = probabilidade 1..5, colunas = severidade 1..4.
 * Reproduz a lógica de 3 faixas usada no laudo VS:
 *   combinações baixas → Mínimo; intermediárias → Médio; altas → Crítico.
 */
const MATRIZ_RISCO = {
  //          Sev1        Sev2        Sev3        Sev4
  1: ['Minimo', 'Minimo', 'Minimo', 'Minimo'],
  2: ['Minimo', 'Minimo', 'Minimo', 'Medio'],
  3: ['Minimo', 'Minimo', 'Medio', 'Critico'],
  4: ['Minimo', 'Medio', 'Critico', 'Critico'],
  5: ['Medio', 'Critico', 'Critico', 'Critico'],
};

function calcularGrauRisco(probabilidade, severidade) {
  const linha = MATRIZ_RISCO[probabilidade];
  if (!linha) return null;
  return linha[severidade - 1] || null;
}

const RESPONSABILIDADES = [
  { v: 'VS', label: 'VS' },
  { v: 'Locatario', label: 'Locatário' },
  { v: 'Ambos', label: 'Ambos' },
];

const CATEGORIAS_PROBLEMA = ['Anomalia', 'Falha de Manutenção'];

// Textos padrão do laudo VS (usados na geração do PDF).
const TEXTOS_LAUDO = {
  confidencialidade:
    'Este relatório é de uso exclusivo da VS Empreendimentos (Grupo Serbom) e do ' +
    'cliente destinatário, contendo informações confidenciais e de caráter técnico. ' +
    'Em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 - LGPD), ' +
    'é vedada a reprodução, divulgação ou utilização total ou parcial deste documento, ' +
    'por qualquer meio, sem a autorização expressa e por escrito da VS Empreendimentos.',
  introducao:
    'O presente relatório tem por objeto a Inspeção Predial de Conformidade do ' +
    'empreendimento, realizada por vistoria técnica visual e cadastral de seus sistemas ' +
    'construtivos. A metodologia adotada segue as diretrizes da Norma de Inspeção Predial ' +
    'do IBAPE (Instituto Brasileiro de Avaliações e Perícias de Engenharia - 2012) e da ' +
    'ABNT NBR 5674 (Manutenção de edificações - Requisitos para o sistema de gestão de ' +
    'manutenção). O objetivo é identificar anomalias e falhas de manutenção, classificá-las ' +
    'quanto ao grau de risco e orientar as ações corretivas e preventivas necessárias à ' +
    'preservação da edificação e à segurança de seus usuários.',
  nivelInspecao:
    'Nível de inspeção: CONFORMIDADE. Vistoria que constata o atendimento dos sistemas ' +
    'construtivos às condições de uso, manutenção e segurança esperadas, identificando ' +
    'não conformidades e classificando-as por grau de risco.',
  cienciaAssinatura:
    'Declaro, para os devidos fins, que acompanhei a vistoria técnica e tomei ciência das ' +
    'constatações registradas neste relatório, bem como das classificações de risco ' +
    'atribuídas a cada item inspecionado.',
};

const DEFINICOES_RISCO = [
  {
    grau: 'Minimo',
    texto:
      'Recomenda-se programar e realizar a correção a médio/longo prazo. Não compromete ' +
      'a saúde, a segurança ou a funcionalidade imediata da edificação.',
  },
  {
    grau: 'Medio',
    texto:
      'Recomenda-se a correção a curto prazo. Pode evoluir e comprometer a funcionalidade, ' +
      'gerando perda parcial de desempenho ou aumento de custos de manutenção.',
  },
  {
    grau: 'Critico',
    texto:
      'Recomenda-se a correção imediata. Pode comprometer a saúde e a segurança dos ' +
      'usuários, a funcionalidade ou causar danos relevantes ao patrimônio.',
  },
];

/* =========================================================================
 * MODELO_LAUDO — Conteúdo-padrão das 8 páginas iniciais do relatório VS
 * (Centro Logístico VSA Anhanguera). Reproduz o modelo oficial; os campos
 * variáveis (tipo do imóvel, data, vistoriador, localização) são preenchidos
 * a partir dos dados da vistoria.
 * ========================================================================= */
const MODELO_LAUDO = {
  rodape:
    'Esta apresentação é de uso exclusivo da VS não sendo AUTORIZADA a sua reprodução sem AUTORIZAÇÃO',
  cabecalho: 'RELATÓRIO DE\nINSPEÇÃO',

  confidencialidade: [
    'Este documento contém informações confidenciais e protegidas pela Lei Geral de Proteção de Dados (LGPD).',
    'Qualquer reprodução total ou parcial, compartilhamento ou uso impróprio deste conteúdo sem autorização é expressamente proibido.',
  ],

  sobreVS:
    'A VS Empreendimentos é o braço imobiliário do Grupo Serbom, focada no desenvolvimento, ' +
    'investimento e incorporação de ativos logísticos estratégicos para locação. Seus projetos são ' +
    'concebidos para suportar operações logísticas de alta complexidade e escala, com destaque para o ' +
    'Centro Logístico VS Anhanguera e o PADESP, referências em localização, infraestrutura e ' +
    'eficiência operacional.',
  sobreVSbullet:
    'O G3 atualmente já é considerado o maior galpão frigorificado do mundo.',
  canais: [
    'Departamento de Vistorias | Raphael Ramos',
    'rmcramos@serbom.com.br',
    '11 95117-8276',
  ],

  introducao: [
    { rich: [
      { t: 'A presente Inspeção Predial, refere-se à vistoria pela ' },
      { t: 'VS Empreendimentos', b: true },
      { t: ' e realizada pela equipe técnica no empreendimento ' },
      { t: 'CENTRO LOGÍSTICO ANHANGUERA', b: true },
      { t: ', para verificação da situação atual do empreendimento.' },
    ] },
    'Elaborado pelo corpo técnico de inspeção da VS, o documento atende ao disposto na norma de ' +
      'Inspeção Predial de 2012 da IBAPE (Instituto Brasileiro de Avaliações e Perícias de Engenharia – ' +
      'Entidade Nacional), da norma de manutenção em edificações NBR 5674 da ABNT (Associação ' +
      'Brasileira de Normas Técnicas).',
    'Este trabalho caracteriza-se pela inspeção predial da edificação, tendo como escopo um ' +
      'diagnóstico geral sobre o empreendimento, para se identificar anomalias construtiva e de ' +
      'manutenção que impactam na perda precoce de desempenho real ou futuro dos elementos ' +
      'construtivos e equipamentos instalados, ainda provocando a redução da sua vida útil projetada. ' +
      'Identificaremos também falhas de manutenção, com análise de possíveis riscos aos usuários, ao ' +
      'meio ambiente, ao patrimônio e que possam interferir no desempenho dos sistemas vistoriados na ' +
      'edificação, especialmente em: estrutura, instalações elétricas e hidrossanitários.',
  ],

  nivelInspecao:
    'Esta inspeção é classificada como "CONFORMIDADE", representada por análise expedida dos fatos e ' +
    'sistemas construtivos vistoriados, com a identificação de suas ANOMALIAS e FALHAS aparentes. ' +
    'Caracteriza-se pela verificação isolada ou combinada das condições técnicas de uso e de manutenção ' +
    'do sistema da edificação, de acordo com a Norma de Inspeção Predial do IBAPE, respeitando o nível ' +
    'de inspeção adotado, com a classificação das deficiências encontradas quanto ao grau de risco que ' +
    'representa em relação a segurança dos usuários, a habitabilidade e a conservação do patrimônio edificado.',
  grauRiscoIntro:
    'Conforme a referida Norma Predial do IBAPE, as anomalias e falhas são classificadas em três ' +
    'diferentes graus de recuperação, considerando o impacto do risco oferecido aos usuários, ao meio ' +
    'ambiente e ao patrimônio.',
  grausRisco: [
    {
      grau: 'Critico',
      titulo: 'GRAU DE RISCO CRÍTICO – IMPACTO IRRECUPERÁVEL',
      texto:
        'É aquele que provoca danos contra saúde e segurança das pessoas e do meio ambiente, com ' +
        'perda excessiva de desempenho e funcionalidade. Causando possíveis paralisações, um aumento ' +
        'excessivo dos custos e comprometimento sensível de vida útil, levando a uma desvalorização ' +
        'imobiliária acentuada.',
    },
    {
      grau: 'Medio',
      titulo: 'GRAU DE RISCO MÉDIO – IMPACTO RECUPERÁVEL',
      texto:
        'É aquele que provoca perda parcial de desempenho e funcionalidade da edificação, sem prejuízo ' +
        'à operação direta de sistemas e deterioração precoce. Com média desvalorização imobiliária.',
    },
    {
      grau: 'Minimo',
      titulo: 'GRAU DE RISCO MÍNIMO – SEM IMPACTO PARA ESTRUTURA',
      texto:
        'É aquele que provoca pequenas perdas de desempenho e funcionalidade, principalmente quanto ' +
        'à estética ou atividade programável e planejada, sem a incidência ou sem a probabilidade de ' +
        'ocorrência dos riscos irrecuperáveis ou parcialmente recuperáveis, além de causar baixa ou ' +
        'nenhuma desvalorização imobiliária.',
    },
  ],

  matrizIntro: [
    'O Risco é uma "Perda Potencial Avaliada", e pode ser definido como o produto de duas ' +
      'componentes - Probabilidade de Ocorrência pela Severidade da Ocorrência.',
    'O risco passa então a ser classificado por uma matriz. Para melhor aplicação à finalidade deste ' +
      'trabalho, consideramos uma matriz com 3 níveis de risco, e cada ocorrência identificada terá sua ' +
      'avaliação de acordo com estes parâmetros (probabilidade e severidade). O produto destes gera a ' +
      'seguinte matriz de risco:',
  ],

  niveisProbabilidade: [
    { n: 1, nome: 'Rara', desc: 'Evento de pouquíssima possibilidade de ocorrência considerando-se as características de clima, localização, tecnologia empregada e meio de prevenção.' },
    { n: 2, nome: 'Extremamente remota', desc: 'Evento de pouca possibilidade de ocorrência considerando-se as características de clima, localização, tecnologia empregada e meio de prevenção.' },
    { n: 3, nome: 'Remota', desc: 'Evento de remota possibilidade de ocorrência considerando-se as características de clima, localização, tecnologia empregada e meio de prevenção.' },
    { n: 4, nome: 'Razoavelmente provável', desc: 'Evento de razoável possibilidade de ocorrência considerando-se as características de clima, localização, tecnologia empregada e meio de prevenção.' },
    { n: 5, nome: 'Provável', desc: 'Evento com possibilidade de ocorrência considerando-se as características de clima, localização, tecnologia empregada e meio de prevenção.' },
  ],
  niveisSeveridade: [
    { n: 1, nome: 'Desprezível', desc: 'Nenhum dano às pessoas. Possibilidade de perdas de até 10% do patrimônio.' },
    { n: 2, nome: 'Marginal', desc: 'Possibilidade de danos a pessoas e danos materiais/financeiros à empresa. Possibilidade de perdas entre 10% e 35% do patrimônio.' },
    { n: 3, nome: 'Crítica', desc: 'Possibilidade de efeitos significativos ao patrimônio, ao meio ambiente, sobre a integridade de pessoas e sobre a vizinhança. Possibilidade de perdas entre 35% e 70% do patrimônio.' },
    { n: 4, nome: 'Catastrófica', desc: 'Possibilidade de grandes danos ao patrimônio, com vítimas fatais e danos à vizinhança. Severa degradação ambiental. Possibilidade de perdas maiores que 70% do patrimônio.' },
  ],

  sistemasInspecionados: [
    { titulo: 'CIVIL', itens: ['Limpeza e organização', 'Manutenção e conservação', 'Infraestrutura', 'Portas', 'Área Administrativa'] },
    { titulo: 'SISTEMA REFRIGERAÇÃO', itens: ['Detector de Amônia', 'Estrutural', 'Porta Palete', 'Pisos', 'Reservatórios'] },
    { titulo: 'SISTEMA ELÉTRICO', itens: ['Entrada de Energia e Medição', 'Transformadores', 'Painéis de Distribuição', 'Iluminação'] },
    { titulo: 'SISTEMA PREVENÇÃO E COMBATE A INCÊNDIO', itens: ['SDA', 'Válvulas de Governo e Alarme (VGAs)', 'Bombas', 'Portas corta-fogo (PFCs)', 'Sprinklers', 'Alarmes de Incêndio'] },
  ],
};

/* =========================================================================
 * MODELO_VRI — Conteúdo-padrão do TERMO DE VISTORIA de imóvel locado (VRI).
 * Segue o modelo aprovado pela VRI Negócios e Participações: nota de
 * confidencialidade, objetivo, parâmetros de grau/conformidade, sistemas
 * construtivos e o texto jurídico da página de assinaturas in loco.
 * ========================================================================= */
const MODELO_VRI = {
  /* ---------------------------------------------------------------------
   * Tipos de vistoria. Cada tipo tem comportamento próprio, definido nas
   * "Orientações Gerais" do Antonio Augusto e na reunião (BLOCO 1):
   *   conformidadePadrao — como o item nasce (o oposto é a exceção)
   *   responsavelPadrao  — quem responde quando é NÃO CONFORME
   *   escala             — 'conservacao' (Novo/Bom/Regular/Ruim),
   *                        'risco' (Crítico/Médio/Mínimo) ou 'nenhuma'
   *   responsaveis       — opções de responsabilidade oferecidas
   * A escala é configurável por empresa na tela de Configuração do termo.
   * ------------------------------------------------------------------- */
  tiposTermo: {
    inicial: {
      ordem: 1,
      nome: 'Inicial',
      titulo: 'TERMO DE VISTORIA INICIAL',
      subtitulo: 'ENTREGA DA ÁREA LOCADA AO LOCATÁRIO(A)',
      rotuloResumo: 'Inicial (entrega da área locada ao locatário(a))',
      rotuloApp: 'Inicial — entrega da área locada ao locatário',
      objetivo: 'Este trabalho tem como objetivo constatar como a ÁREA LOCADA está sendo entregue pela LOCADORA à LOCATÁRIA.',
      conformidadePadrao: 'Conforme',
      responsavelPadrao: 'Proprietário',
      responsaveis: ['Proprietário', 'Locatário'],
      escala: 'conservacao',
      temTextoFinal: true,
    },
    intermediaria: {
      ordem: 2,
      nome: 'Intermediária',
      titulo: 'TERMO DE VISTORIA INTERMEDIÁRIA',
      subtitulo: 'VISTORIA DE NÃO CONFORMIDADE',
      rotuloResumo: 'Intermediária (identificação de não conformidades na vigência do contrato)',
      rotuloApp: 'Intermediária / Periódica — identificar não conformidades',
      objetivo: 'Este trabalho tem como objetivo identificar eventuais não conformidades na ÁREA LOCADA, sejam de responsabilidade da LOCATÁRIA ou da LOCADORA.',
      conformidadePadrao: 'NaoConforme',
      responsavelPadrao: 'Locatário',
      responsaveis: ['Locatário', 'Proprietário'],
      escala: 'risco',
      temTextoFinal: false,
    },
    final: {
      ordem: 3,
      nome: 'Final',
      titulo: 'TERMO DE VISTORIA FINAL',
      subtitulo: 'ENTREGA DA ÁREA LOCADA DA LOCATÁRIA AO LOCADOR',
      rotuloResumo: 'Final (devolução da área locada à locadora)',
      rotuloApp: 'Final — devolução da área locada à locadora',
      objetivo: 'Este trabalho tem como objetivo constatar como a ÁREA LOCADA está sendo recebida pela LOCADORA da LOCATÁRIA.',
      conformidadePadrao: 'NaoConforme',
      responsavelPadrao: 'Locatário',
      responsaveis: ['Locatário', 'Proprietário'],
      // BLOCO 1 pede Novo/Bom/Regular/Ruim; as Orientações dispensam escala.
      // Fica configurável na tela de Configuração do termo.
      escala: 'conservacao',
      temTextoFinal: true,
      comparativa: true, // traz os itens da vistoria inicial para o antes x depois
    },
    obra: {
      ordem: 4,
      nome: 'Obra / Reforma',
      titulo: 'TERMO DE VISTORIA DE OBRA / REFORMA',
      subtitulo: 'ENTREGA DA OBRA AO PROPRIETÁRIO',
      rotuloResumo: 'Obra / Reforma (recebimento da obra pelo contratante)',
      rotuloApp: 'Obra / Reforma — recebimento da obra pelo contratante',
      objetivo: 'Este trabalho tem como objetivo constatar como uma reforma/obra está sendo recebida pelo contratante/proprietário da contratada e identificar eventuais não conformidades, sejam de responsabilidade da contratada ou do contratante/proprietário.',
      conformidadePadrao: 'NaoConforme',
      responsavelPadrao: 'Contratada',
      responsaveis: ['Contratada', 'Proprietário'],
      escala: 'nenhuma',
      temTextoFinal: true,
    },
  },

  // Tipos antigos -> novos, para não perder vistorias já criadas.
  aliasTipos: { entrada: 'inicial', saida: 'final', pontual: 'intermediaria', periodica: 'intermediaria' },

  /* ------------------------------ escalas ------------------------------ */
  escalas: {
    conservacao: {
      rotulo: 'Grau da condição',
      titulo: 'PARÂMETROS DE AVALIAÇÃO DO GRAU DA CONDIÇÃO EM QUE O ITEM VISTORIADO SE ENCONTRA (ou DO GRAU DE RISCO EM QUE O ITEM VISTORIADO SE ENCONTRA)',
      // Texto exatamente como no modelo aprovado — não normalizar a redação.
      valores: [
        { nome: 'NOVO', chave: 'Novo', cor: '#16a34a', desc: 'nunca foi utilizado (primeiro uso) / se grau de risco >> MÍNIMO' },
        { nome: 'BOM', chave: 'Bom', cor: '#22a06b', desc: 'apresenta pouco desgaste / se grau de risco >> MÉDIO' },
        { nome: 'REGULAR', chave: 'Regular', cor: '#d97706', desc: 'apresenta sinais de desgastes aparentes >> eliminar' },
        { nome: 'RUIM', chave: 'Ruim', cor: '#dc2626', desc: 'apresenta grandes sinais de deterioração >> CRÍTICO' },
      ],
    },
    risco: {
      rotulo: 'Grau de risco',
      titulo: 'PARÂMETROS DE AVALIAÇÃO DO GRAU DE RISCO DA NÃO CONFORMIDADE',
      valores: [
        { nome: 'CRÍTICO', chave: 'Critico', cor: '#dc2626', desc: 'exige correção imediata — risco à segurança, à saúde ou ao patrimônio' },
        { nome: 'MÉDIO', chave: 'Medio', cor: '#d97706', desc: 'exige correção programada — pode evoluir para crítico se não tratado' },
        { nome: 'MÍNIMO', chave: 'Minimo', cor: '#16a34a', desc: 'correção programável — sem risco imediato' },
      ],
    },
    nenhuma: { rotulo: '', titulo: '', valores: [] },
  },

  tituloConfidencialidade: 'NOTA DE CONFIDENCIALIDADE',
  confidencialidade: [
    'Este documento contém informações confidenciais e protegidas pela Lei Geral de Proteção de Dados (LGPD).',
    'Qualquer reprodução total ou parcial, compartilhamento ou uso impróprio deste conteúdo sem autorização é expressamente proibido.',
  ],
  // Versão curta, para o rodapé de todas as páginas.
  confidencialidadeRodape: 'Documento confidencial protegido pela LGPD — reprodução ou compartilhamento sem autorização é proibido.',

  tituloObjetivo: 'OBJETIVO DA VISTORIA',

  tituloConformidade: 'CONFORMIDADE QUE O ITEM VISTORIADO SE ENCONTRA',
  conformidades: [
    { nome: 'CONFORME', desc: 'item está funcional' },
    { nome: 'NÃO CONFORME', desc: 'Item não está funcional' },
  ],

  exemplosAvaliacao: [
    'Exemplo de uma avaliação combinada 1: luminária é classificada como NOVA (primeiro uso), mas não está funcionando (NÃO CONFORME).',
    'Exemplo de uma avaliação combinada 2: na vistoria inicial a porta está classificada como BOM, mas na vistoria de saída do locatário a porta está classifica como RUIM, gerando uma classificação de NÃO CONFORME.',
  ],

  tituloSistemas: 'SISTEMAS CONSTRUTIVOS INSPECIONADOS',
  // Cinco sistemas; o usuário escolhe quais vistoriar na abertura da vistoria
  // e o relatório traz apenas os escolhidos.
  sistemas: [
    { nome: 'GERAL', desc: 'toda a área locada e suas benfeitorias, instalações e equipamentos pertencentes ao LOCADOR.' },
    { nome: 'CIVIL', desc: 'estrutura, alvenaria, revestimentos, pisos, forros, esquadrias e cobertura da área locada.' },
    { nome: 'ELÉTRICO', desc: 'entrada de energia, quadros, circuitos, tomadas, interruptores e iluminação da área locada.' },
    { nome: 'HIDRÁULICO', desc: 'água fria e quente, esgoto, louças, metais, reservatórios e drenagem da área locada.' },
    { nome: 'PREVENÇÃO E COMBATE A INCÊNDIO', desc: 'extintores, hidrantes, sinalização, iluminação de emergência e rotas de fuga da área locada.' },
  ],
  sistemasAlternativas: '(ou Civil ou Elétrico ou Hidráulico ou Prevenção e Combate a Incêndio)',

  tituloResumo: 'RESUMO DA VISTORIA, DO IMÓVEL, DA ÁREA LOCADA E DO CONTRATO',
  legendaGeo: 'Colocar aqui o link do endereço do imóvel no google e/ou latitude longitude',
  tituloPlanta: 'PLANTA BAIXA DO IMÓVEL / ÁREA LOCADA',

  tituloFotografico: 'RELATÓRIO FOTOGRÁFICO',
  subtituloFotografico: 'VISTORIA',
  tituloChaves: 'Chave do imóvel',
  colunasChaves: ['Quantidade de chave', 'Local da chave'],

  tituloNaoConformidades: 'RESUMO DE NÃO CONFORMIDADES',
  colunasNaoConformidades: ['CÓD', 'ÁREA/AMB.', 'SUBÁREA/ITEM', 'GRAU', 'CONFORMIDADE', 'RESPONSABILIDADE', 'PÁG.'],

  tituloAssinaturas: 'ASSINATURAS IN LOCO',
  cienciaInLoco:
    'Declaro, para os devidos fins, que acompanhei a vistoria técnica in loco e tomei ciência ' +
    'das constatações registradas neste relatório.',

  /* --------------------- texto final por tipo de vistoria ---------------
   * Editável na tela de Configuração do termo. {TERMO}, {CONTRATO} e
   * {DATA_CONTRATO} são substituídos na geração do PDF.
   * ------------------------------------------------------------------- */
  textoFinal: {
    inicial: [
      'A LOCATÁRIA terá o prazo de 15 (quinze) dias, contados a partir desta data, para, em querendo, apresentar contestação dos itens constantes deste termo. A aludida contestação deverá ser apresentada por escrito à LOCADORA. Transcorrido o prazo de 15 (quinze) dias, sem que haja a apresentação de contestação, presumir-se-á que a LOCATÁRIA aceitou todos os dados constantes deste {TERMO}.',
      'A LOCATÁRIA declara para todos os fins de direito, que recebeu o imóvel, de acordo com o descrito neste {TERMO}, se comprometendo a devolvê-lo da mesma forma, ressalvada qualquer deterioração advinda do uso normal do imóvel, conforme estabelece o Artigo 23, inciso III da lei nº 8.245 de 18 de outubro de 1991.',
    ],
    intermediaria: [],
    final: [
      'A LOCADORA declara, para todos os fins de direito, que recebeu o imóvel da LOCATÁRIA no estado descrito neste {TERMO}, ressalvadas as não conformidades apontadas, cuja responsabilidade e prazo de correção constam do resumo deste termo.',
      'As não conformidades de responsabilidade da LOCATÁRIA deverão ser corrigidas no prazo acordado entre as partes, permanecendo os encargos locatícios durante o período de correção, conforme estabelece o Artigo 23, inciso III da lei nº 8.245 de 18 de outubro de 1991.',
    ],
    obra: [
      'O CONTRATANTE declara, para todos os fins de direito, que recebeu a reforma/obra da CONTRATADA no estado descrito neste {TERMO}, ressalvadas as não conformidades apontadas.',
      'As não conformidades de responsabilidade da CONTRATADA deverão ser corrigidas no prazo acordado entre as partes, sem prejuízo das garantias legais e contratuais aplicáveis.',
    ],
  },

  clausulaContrato:
    'O presente {TERMO} faz parte integrante do CONTRATO DE LOCAÇÃO {CONTRATO}, datado de ' +
    '{DATA_CONTRATO}, a partir da data da sua assinatura.',

  clausulaVias:
    'Sendo assim, as partes assinam o presente {TERMO} em 02 (duas) vias, de igual forma e teor, para ' +
    'que surta os seus regulares e jurídicos efeitos, na presença das 02 (duas) testemunhas abaixo ou, ' +
    'alternativamente, em 1 (uma) via digital podendo, neste caso, se utilizar processo de certificação ' +
    'disponibilizado pela Infraestrutura de Chaves Públicas – ICP-Brasil, ou por meio de outra plataforma ' +
    'de assinatura eletrônica utilizados como meio de comprovação de autoria e integridade de documentos ' +
    'em forma eletrônica, produzindo todos os seus efeitos em relação aos signatários, conforme parágrafo ' +
    '1º do artigo 10º da Medida Provisória 2.200-2, de 24 de agosto de 2001, e artigo 219, do Código Civil.',
};
