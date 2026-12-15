/* =========================================================================
 * os.js — Camada de dados da Ordem de Serviço (OS), offline-first.
 *
 * Guardada num IndexedDB PRÓPRIO ('vistoria_os'), separado do banco das
 * vistorias, para o módulo de OS não encostar no fluxo da Anhanguera.
 *
 * Cada OS é um agregado local { cabeçalho + itens[] + sessoes[] }, prático
 * para a tela. A sincronização, porém, envia LINHA A LINHA para as tabelas
 * ordens_servico / os_itens / os_sessoes (Supabase), porque gestor e executor
 * mexem na mesma OS ao mesmo tempo — enviar em bloco sobrescreveria um ao
 * outro. As pendências ficam numa "outbox" e são reenviadas quando há rede.
 *
 * As regras de quem-pode-o-quê são do banco (supabase/os.sql); aqui é só
 * transporte. O número (OS0001) vem do servidor e volta na sincronização.
 * ========================================================================= */
const OSData = (() => {
  const DB_NAME = 'vistoria_os';
  const DB_VERSION = 1;
  const STORE = 'ordens';
  const OUTBOX = 'outbox';
  let _db = null;

  function abrir() {
    return new Promise((resolve, reject) => {
      if (_db) return resolve(_db);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const s = db.createObjectStore(STORE, { keyPath: 'id' });
          s.createIndex('empresaId', 'empresaId', { unique: false });
          s.createIndex('atualizadoEm', 'atualizadoEm', { unique: false });
        }
        if (!db.objectStoreNames.contains(OUTBOX)) {
          db.createObjectStore(OUTBOX, { keyPath: 'chave' });
        }
      };
      req.onsuccess = () => { _db = req.result; resolve(_db); };
      req.onerror = () => reject(req.error);
    });
  }
  const tx = (store, modo) => abrir().then((db) => db.transaction(store, modo).objectStore(store));
  const prom = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  /* ------------------------------ local ------------------------------ */
  async function salvarLocal(os) {
    os.atualizadoEm = new Date().toISOString();
    await prom((await tx(STORE, 'readwrite')).put(os));
    return os;
  }
  async function obter(id) { return (await prom((await tx(STORE, 'readonly')).get(id))) || null; }
  async function listar() {
    const arr = (await prom((await tx(STORE, 'readonly')).getAll())) || [];
    arr.sort((a, b) => (b.atualizadoEm || '').localeCompare(a.atualizadoEm || ''));
    return arr;
  }
  async function excluirLocal(id) { await prom((await tx(STORE, 'readwrite')).delete(id)); }
  // Exclusão definitiva (só admin, pela aba de OS inativas): apaga na nuvem e local.
  async function excluir(id) {
    const sb = cliente();
    if (sb && navigator.onLine) { const { error } = await sb.from('ordens_servico').delete().eq('id', id); if (error) throw error; }
    await excluirLocal(id);
  }

  /* ----------------------------- outbox ------------------------------ */
  // Id do usuário que está fazendo a ação AGORA (para o histórico/autoria não
  // ficar atribuído a quem sincroniza depois, possivelmente outra conta).
  function usuarioAtualId() { try { return (typeof Auth !== 'undefined' && Auth.atual() && Auth.atual().id) || null; } catch (e) { return null; } }
  async function enfileirar(tabela, id, dados) {
    const chave = tabela + ':' + id;
    await prom((await tx(OUTBOX, 'readwrite')).put({ chave, tabela, id, dados, usuario_id: usuarioAtualId(), criadoEm: new Date().toISOString() }));
  }
  async function pendencias() { return (await prom((await tx(OUTBOX, 'readonly')).getAll())) || []; }
  async function temPendentes() { return (await pendencias()).length; }
  async function removerPend(chave) { await prom((await tx(OUTBOX, 'readwrite')).delete(chave)); }

  /* ------------------- mapeamento agregado -> linhas ------------------ */
  // Só as colunas de cada tabela. O servidor ignora o que quem-abre não pode
  // definir (classificação, status), então mandar tudo é inofensivo.
  function linhaCabecalho(os) {
    // Todas as colunas editáveis do cabeçalho. O servidor (supabase/os.sql)
    // ignora, para quem-abre, os campos que só o gestor pode mudar — então
    // mandar o conjunto completo é seguro e faz a classificação do gestor
    // persistir de fato.
    return {
      id: os.id, empresa_id: os.empresaId, origem: os.origem || 'manual',
      vistoria_id: os.vistoriaId || null,
      imovel: os.imovel || null, endereco: os.endereco || null,
      area_locada: os.areaLocada || null, locatario: os.locatario || null,
      observacoes: os.observacoes || null,
      abertura_status: os.aberturaStatus || 'em_andamento',
      departamento_id: os.departamentoId || null,
      direcionamento: os.direcionamento || null,
      direcionamento_motivo: os.direcionamentoMotivo || null,
      direcionado_por: os.direcionadoPor || null,
      direcionado_em: os.direcionadoEm || null,
      respondido_por: os.respondidoPor || null,
      respondido_em: os.respondidoEm || null,
      aberta_em: os.abertaEm || new Date().toISOString(),
      aberta_por: os.abertaPor || null,
      cnpj_cliente: os.cnpjCliente || null,
      pdf_cliente_url: os.pdfClienteUrl || null,
      tipo: os.tipo || 'corretiva',
      status: os.status || 'aberta',
      responsabilidade: os.responsabilidade || null,
      prioridade: os.prioridade || null,
      complexidade: os.complexidade || null,
      especialidades: os.especialidades || [],
      ferramentas: os.ferramentas || null,
      insumos: os.insumos || null,
      mao_de_obra: os.maoDeObra || null,
      executor_id: os.executorId || null,
      previsao_inicio: os.previsaoInicio || null,
      previsao_termino: os.previsaoTermino || null,
      cv_cg_rq: os.cvCgRq || null,
      fase: os.fase || 1,
      ativo: os.ativo === false ? false : true,
      assinaturas: os.assinaturas || {},
      recorrencia: os.recorrencia || {},
    };
  }
  function linhaItem(os, it) {
    return {
      id: it.id, os_id: os.id, ordem: it.ordem || 0,
      codigo: it.codigo || null, ambiente: it.ambiente, item: it.item,
      observacao: it.observacao || null, classificacao: it.classificacao || null,
      fotos_antes: it.fotosAntes || [], fotos_depois: it.fotosDepois || [],
      tarefas: it.tarefas || [],
      nota_execucao: it.notaExecucao || null, status_item: it.statusItem || 'pendente',
      origem_vistoria_id: it.origemVistoriaId || null,
      origem_item_id: it.origemItemId || null, origem_foto_id: it.origemFotoId || null,
    };
  }
  function linhaSessao(os, s) {
    return {
      id: s.id, os_id: os.id, fase: s.fase, usuario_id: s.usuarioId,
      inicio: s.inicio, fim: s.fim || null,
      latitude: s.latitude ?? null, longitude: s.longitude ?? null, precisao_m: s.precisaoM ?? null,
    };
  }

  /* --------------------------- criação -------------------------------- */
  const uid = () => 'os' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  // gera UUID v4 (o banco usa uuid nas tabelas de OS)
  function uuid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  function novaOS(campos) {
    return {
      id: uuid(), empresaId: campos.empresaId, origem: campos.origem || 'manual',
      vistoriaId: campos.vistoriaId || null,
      imovel: campos.imovel || '', endereco: campos.endereco || '',
      areaLocada: campos.areaLocada || '', locatario: campos.locatario || '',
      observacoes: campos.observacoes || '',
      aberturaStatus: campos.aberturaStatus || 'em_andamento', abertaEm: new Date().toISOString(),
      // Quem abriu: grava já na criação (o servidor confirma com auth.uid()), para
      // a OS recém-criada (ainda não sincronizada) já mostrar quem abriu na grade.
      abertaPor: campos.abertaPor || (typeof Auth !== 'undefined' && Auth.atual() ? Auth.atual().id : null),
      cnpjCliente: campos.cnpjCliente || null,
      departamentoId: campos.departamentoId || null,
      tipo: campos.tipo || 'corretiva',
      // preenchidos pelo servidor na sincronização
      numero: null, codigo: null, status: 'aberta',
      fase: 1, ativo: true, cvCgRq: campos.cvCgRq || null,
      // sugeridos quando a OS nasce de uma vistoria
      responsabilidade: campos.responsabilidade || null,
      prioridade: campos.prioridade || null,
      previsaoInicio: campos.previsaoInicio || null,
      previsaoTermino: campos.previsaoTermino || null,
      itens: campos.itens || [], sessoes: [],
      criadoEm: new Date().toISOString(),
    };
  }
  const novoItem = (amb, item, extra) => ({
    id: uuid(), ambiente: amb, item, observacao: '', classificacao: null,
    fotosAntes: [], fotosDepois: [], tarefas: [], notaExecucao: null, statusItem: 'pendente',
    ...(extra || {}),
  });

  /* -------------------------- sincronização --------------------------- */
  function cliente() { return typeof Auth !== 'undefined' && Auth.atual() ? Auth.client() : null; }

  // Enfileira a OS inteira (cabeçalho + itens + sessões) para envio.
  async function enfileirarOS(os) {
    await enfileirar('ordens_servico', os.id, linhaCabecalho(os));
    for (const it of os.itens || []) await enfileirar('os_itens', it.id, linhaItem(os, it));
    for (const s of os.sessoes || []) await enfileirar('os_sessoes', s.id, linhaSessao(os, s));
  }

  // Salva local e tenta enviar em segundo plano (offline-first).
  async function salvar(os) {
    await salvarLocal(os);
    await enfileirarOS(os);
    sincronizar().catch(() => {});
    return os;
  }

  let _sincronizando = false;
  async function sincronizar() {
    const sb = cliente();
    if (!sb || _sincronizando || !navigator.onLine) return { pendentes: await temPendentes() };
    _sincronizando = true;
    try {
      // Ordem importa: cabeçalho antes dos itens/sessões (FK os_id).
      const ordem = { ordens_servico: 0, os_itens: 1, os_sessoes: 2 };
      // Só envia a fila DO PRÓPRIO usuário logado: evita que outra conta no mesmo
      // aparelho sincronize (e seja registrada como autora) ações de terceiros.
      const meuId = usuarioAtualId();
      const fila = (await pendencias())
        .filter((p) => !p.usuario_id || !meuId || p.usuario_id === meuId)
        .sort((a, b) => (ordem[a.tabela] - ordem[b.tabela]) || a.criadoEm.localeCompare(b.criadoEm));
      for (const p of fila) {
        try {
          const q = sb.from(p.tabela).upsert(p.dados, { onConflict: 'id' });
          // o cabeçalho volta com número/código gerados pelo servidor
          const { data, error } = p.tabela === 'ordens_servico' ? await q.select().single() : await q;
          if (error) throw error;
          if (p.tabela === 'ordens_servico' && data) {
            const local = await obter(p.id);
            if (local) {
              local.numero = data.numero; local.codigo = data.codigo;
              local.status = data.status; local.aberturaStatus = data.abertura_status;
              await salvarLocal(local);
            }
          }
          await removerPend(p.chave);
        } catch (e) {
          // Violação de unicidade (23505): a linha já existe no servidor — o
          // caso de "gerar OS de novo" para uma não conformidade já exportada.
          // Tira da fila para não reenviar para sempre.
          const cod = e && (e.code || (e.details && e.details.code));
          if (cod === '23505' || /duplicate key|already exists/i.test((e && e.message) || '')) {
            await removerPend(p.chave);
          }
          // demais erros (offline, conflito temporário): deixa na fila
        }
      }
    } finally { _sincronizando = false; }
    return { pendentes: await temPendentes() };
  }

  // Baixa as OS visíveis da nuvem (para o painel/execução, quando online).
  async function baixarNuvem(empresaId) {
    const sb = cliente();
    if (!sb) return [];
    let q = sb.from('ordens_servico').select('*').order('numero', { ascending: false });
    if (empresaId) q = q.eq('empresa_id', empresaId);
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  }

  // Contagem leve de itens por OS (sem baixar fotos) — para a coluna "Itens"
  // da Gestão. Devolve um mapa { os_id: quantidade }.
  async function contarItens(empresaId) {
    const sb = cliente();
    if (!sb) return {};
    let q = sb.from('os_itens').select('os_id');
    if (empresaId) q = q.eq('empresa_id', empresaId);
    const { data, error } = await q;
    if (error) return {};
    const m = {};
    (data || []).forEach((r) => { m[r.os_id] = (m[r.os_id] || 0) + 1; });
    return m;
  }

  // Converte uma linha do banco (snake) para o agregado local (camel).
  function daLinha(r) {
    return {
      id: r.id, empresaId: r.empresa_id, numero: r.numero, codigo: r.codigo,
      origem: r.origem, vistoriaId: r.vistoria_id,
      imovel: r.imovel, endereco: r.endereco, areaLocada: r.area_locada,
      locatario: r.locatario, observacoes: r.observacoes,
      aberturaStatus: r.abertura_status, abertaEm: r.aberta_em, abertaPor: r.aberta_por,
      aberturaConcluidaEm: r.abertura_concluida_em,
      departamentoId: r.departamento_id,
      cnpjCliente: r.cnpj_cliente, pdfClienteUrl: r.pdf_cliente_url,
      direcionamento: r.direcionamento, direcionamentoMotivo: r.direcionamento_motivo,
      direcionadoPor: r.direcionado_por, direcionadoEm: r.direcionado_em,
      respondidoPor: r.respondido_por, respondidoEm: r.respondido_em,
      tipo: r.tipo || 'corretiva',
      status: r.status, responsabilidade: r.responsabilidade, prioridade: r.prioridade,
      complexidade: r.complexidade, especialidades: r.especialidades || [],
      ferramentas: r.ferramentas, insumos: r.insumos, maoDeObra: r.mao_de_obra,
      executorId: r.executor_id, previsaoInicio: r.previsao_inicio, previsaoTermino: r.previsao_termino,
      cvCgRq: r.cv_cg_rq, fase: r.fase || 1, ativo: r.ativo !== false,
      inicioReal: r.inicio_real, terminoReal: r.termino_real,
      fechadaPor: r.fechada_por, fechadaEm: r.fechada_em,
      assinaturas: r.assinaturas || {},
      recorrencia: r.recorrencia || {},
      itens: [], sessoes: [],
    };
  }
  const itemDaLinha = (r) => ({
    id: r.id, ordem: r.ordem, codigo: r.codigo, ambiente: r.ambiente, item: r.item,
    observacao: r.observacao, classificacao: r.classificacao,
    fotosAntes: r.fotos_antes || [], fotosDepois: r.fotos_depois || [],
    tarefas: r.tarefas || [],
    notaExecucao: r.nota_execucao, statusItem: r.status_item,
    statusPor: r.status_por, origemVistoriaId: r.origem_vistoria_id,
    origemItemId: r.origem_item_id, origemFotoId: r.origem_foto_id,
  });
  const sessaoDaLinha = (r) => ({
    id: r.id, fase: r.fase, usuarioId: r.usuario_id, inicio: r.inicio, fim: r.fim,
    latitude: r.latitude, longitude: r.longitude, precisaoM: r.precisao_m,
  });

  // OS completa: usa o agregado local; se online e faltando itens, busca na
  // nuvem (cabeçalho + itens + sessões) e atualiza o cache local.
  // ids de OS com alterações ainda não sincronizadas (cabeçalho, itens ou sessões).
  async function idsPendentes() {
    const s = new Set();
    try { (await pendencias()).forEach((p) => { if (p.id) s.add(p.id); if (p.dados && p.dados.os_id) s.add(p.dados.os_id); }); } catch (e) {}
    return s;
  }

  async function obterCompleto(id) {
    let os = await obter(id);
    const sb = cliente();
    // Se há mudança local desta OS ainda não enviada, NÃO sobrescreve com a nuvem
    // (senão a tela volta ao estado antigo depois de salvar — bug do QA).
    let pend = false;
    try { pend = (await idsPendentes()).has(id); } catch (e) {}
    if (sb && navigator.onLine && !pend) {
      try {
        const { data: cab } = await sb.from('ordens_servico').select('*').eq('id', id).single();
        if (cab) {
          const [{ data: its }, { data: ses }, { data: hist }] = await Promise.all([
            sb.from('os_itens').select('*').eq('os_id', id).order('ordem'),
            sb.from('os_sessoes').select('*').eq('os_id', id).order('inicio'),
            sb.from('os_historico').select('*').eq('os_id', id).order('criado_em'),
          ]);
          const nuvem = daLinha(cab);
          nuvem.itens = (its || []).map(itemDaLinha);
          nuvem.sessoes = (ses || []).map(sessaoDaLinha);
          nuvem.historico = (hist || []).map((h) => ({ usuarioId: h.usuario_id, campo: h.campo, de: h.de, para: h.para, em: h.criado_em }));
          // Preserva rascunhos locais ainda não enviados (sem numero do servidor).
          if (!os || os.numero || nuvem.numero) { await salvarLocal(nuvem); os = nuvem; }
        }
      } catch (e) { /* offline ou sem acesso: fica com o local */ }
    }
    return os;
  }

  // Gestor altera o cabeçalho (classificação, atribuição, status). Envia o
  // cabeçalho; o servidor rejeita o que o papel não pode (supabase/os.sql).
  async function atualizarCabecalho(os, campos) {
    Object.assign(os, campos);
    await salvarLocal(os);
    await enfileirar('ordens_servico', os.id, linhaCabecalho(os));
    sincronizar().catch(() => {});
    return os;
  }
  // Executor registra a execução de um item (fotos_depois, nota, status).
  async function atualizarItem(os, item) {
    const i = (os.itens || []).findIndex((x) => x.id === item.id);
    if (i >= 0) os.itens[i] = item; else (os.itens = os.itens || []).push(item);
    await salvarLocal(os);
    await enfileirar('os_itens', item.id, linhaItem(os, item));
    sincronizar().catch(() => {});
    return os;
  }
  // Remove um item da OS (usado ao continuar/corrigir a abertura).
  async function excluirItem(os, itemId) {
    os.itens = (os.itens || []).filter((x) => x.id !== itemId);
    await salvarLocal(os);
    const sb = cliente();
    if (sb && navigator.onLine) { try { await sb.from('os_itens').delete().eq('id', itemId); } catch (e) {} }
    return os;
  }
  // Registra uma sessão de campo (abertura ou execução) com GPS.
  async function adicionarSessao(os, sessao) {
    sessao.id = sessao.id || uuid();
    (os.sessoes = os.sessoes || []).push(sessao);
    await salvarLocal(os);
    await enfileirar('os_sessoes', sessao.id, linhaSessao(os, sessao));
    sincronizar().catch(() => {});
    return sessao;
  }

  return {
    uuid, novaOS, novoItem, salvar, salvarLocal, obter, obterCompleto, listar, excluirLocal, excluir,
    enfileirarOS, sincronizar, temPendentes, idsPendentes, baixarNuvem, contarItens,
    atualizarCabecalho, atualizarItem, excluirItem, adicionarSessao,
    linhaCabecalho, linhaItem, linhaSessao, daLinha,
  };
})();
