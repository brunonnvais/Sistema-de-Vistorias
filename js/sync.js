/* =========================================================================
 * sync.js — Sincronização das vistorias com o Supabase (nuvem).
 * Cada vistoria é salva PRIMEIRO no aparelho (offline-first) e enviada à nuvem
 * quando há conexão. Se falhar (offline), fica marcada como pendente e é
 * reenviada depois. O admin/dev lê as vistorias de todos direto da nuvem.
 * ========================================================================= */
const Sync = (() => {
  function sb() { return Auth.client(); }

  function paraLinha(v) {
    const u = Auth.atual() || {};
    return {
      id: v.id,
      vistoriador_id: u.id,
      empresa_id: v.empresaId || u.empresaId || null,
      vistoriador_nome: v.vistoriador || u.nome || null,
      cliente: v.cliente || null,
      empreendimento: v.empreendimento || null,
      tipo_vistoria: v.tipoVistoria || null,
      tipo_imovel: v.tipoImovel || null,
      localizacao: v.localizacao || null,
      periodo_inicio: v.periodoInicio || null,
      periodo_fim: v.periodoFim || null,
      mes_ano_ref: v.mesAnoRef || null,
      status: v.status || 'em_andamento',
      consideracoes_finais: v.consideracoesFinais || null,
      assinaturas: v.assinaturas || null,
      dados: v, // objeto completo p/ reconstrução fiel (itens, fotos, etc.)
      atualizado_em: new Date().toISOString(),
    };
  }

  /* -------- fila de pendências (localStorage) -------- */
  function pend() {
    try { return JSON.parse(localStorage.getItem('vs_pendentes') || '[]'); }
    catch (e) { return []; }
  }
  function setPend(a) {
    try { localStorage.setItem('vs_pendentes', JSON.stringify(a)); } catch (e) {}
  }
  function marcarPendente(id) { const a = pend(); if (!a.includes(id)) { a.push(id); setPend(a); } }
  function marcarOk(id) { setPend(pend().filter((x) => x !== id)); }

  // Envia uma vistoria à nuvem (não bloqueia a UI). Marca pendente em caso de falha.
  async function push(v) {
    if (!Auth.atual()) return { ok: false };
    const linha = paraLinha(v);
    try {
      // Lê de volta o número/código (ID) gerado pelo servidor na 1ª vez.
      const { data, error } = await sb().from('vistorias').upsert(linha, { onConflict: 'id' }).select('numero,codigo').single();
      if (error) throw error;
      if (data) { v.numero = data.numero; v.codigo = data.codigo; }
      marcarOk(v.id);
      // Marca localmente o carimbo que acabamos de enviar, para o roteador NÃO
      // rebaixar de volta o próprio upload (evita baixar megabytes entre telas).
      try { v._cloudAt = linha.atualizado_em; await DB.salvar(v); } catch (e) {}
      return { ok: true };
    } catch (e) {
      marcarPendente(v.id);
      return { ok: false, erro: (e && e.message) || String(e) };
    }
  }

  async function sincronizarPendentes() {
    if (!Auth.atual()) return { restantes: pend().length };
    for (const id of pend().slice()) {
      const v = await DB.obter(id);
      if (v) await push(v);
      else marcarOk(id); // sumiu do banco: tira da fila
    }
    return { restantes: pend().length };
  }

  function temPendentes() { return pend().length; }
  function estaPendente(id) { return pend().includes(id); }

  /* -------- leitura (admin) -------- */
  // Metadados de todas as vistorias visíveis (RLS: dono vê as suas, admin vê todas).
  async function listarTodas(empresaId) {
    const cols =
      'id,codigo,numero,vistoriador_nome,cliente,empreendimento,tipo_vistoria,status,mes_ano_ref,periodo_inicio,periodo_fim,atualizado_em';
    let q = sb().from('vistorias').select(cols);
    if (empresaId) q = q.eq('empresa_id', empresaId); // plataforma: só a empresa selecionada
    const { data, error } = await q
      .order('cliente', { ascending: true })
      .order('atualizado_em', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  // Metadados das MINHAS vistorias na nuvem (feitas por mim, em qualquer aparelho).
  async function listarMinhas() {
    const u = Auth.atual();
    if (!u) return [];
    const cols =
      'id,codigo,numero,vistoriador_nome,cliente,empreendimento,tipo_vistoria,status,mes_ano_ref,periodo_inicio,periodo_fim,atualizado_em';
    const { data, error } = await sb()
      .from('vistorias')
      .select(cols)
      .eq('vistoriador_id', u.id)
      .order('atualizado_em', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  // Baixa a vistoria completa (objeto original salvo em 'dados').
  async function obter(id) {
    const { data, error } = await sb().from('vistorias').select('dados').eq('id', id).single();
    if (error) throw error;
    return data ? data.dados : null;
  }

  // Apaga a vistoria da NUVEM (RLS: dono/gestor pode). Sem isso, apagar só no
  // aparelho faz a vistoria "voltar" quando a home recarrega da nuvem.
  async function excluirNuvem(id) {
    if (!Auth.atual()) return { ok: false };
    try {
      const { error } = await sb().from('vistorias').delete().eq('id', id);
      if (error) throw error;
      return { ok: true };
    } catch (e) {
      return { ok: false, erro: (e && e.message) || String(e) };
    }
  }

  // Corretivas da empresa direto da NUVEM — só METADADOS (LEVE, sem baixar as
  // fotos). A tela lista as corretivas em qualquer aparelho sem puxar megabytes.
  async function listarCorretivasEmpresa(empresaId) {
    let q = sb().from('vistorias')
      .select('id,codigo,empreendimento,cliente,mes_ano_ref,status,origem:dados->>origemId')
      .eq('dados->>ehCorretiva', 'true');
    if (empresaId) q = q.eq('empresa_id', empresaId);
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  }
  // Só o carimbo de atualização (barato) — para decidir se vale rebaixar o
  // objeto completo (que pode ter megabytes de foto) ou usar a cópia local.
  async function obterMeta(id) {
    const { data, error } = await sb().from('vistorias').select('atualizado_em,codigo,numero').eq('id', id).single();
    if (error) throw error;
    return data || null;
  }

  return { push, marcarPendente, sincronizarPendentes, temPendentes, estaPendente, listarTodas, listarMinhas, obter, obterMeta, excluirNuvem, listarCorretivasEmpresa };
})();
