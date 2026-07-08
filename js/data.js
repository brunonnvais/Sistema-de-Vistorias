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
