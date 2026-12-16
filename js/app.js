/* =========================================================================
 * app.js — Controlador da aplicação: roteamento (hash), telas e fluxo de
 * registro de itens otimizado para uso em campo (luva/frio).
 * ========================================================================= */

const App = (() => {
  const APP_VERSION = 'v149'; // marcador de versão (aparece no rodapé da home)
  const root = () => document.getElementById('app');
  let atual = null; // vistoria carregada em memória
  const _ultCloudCheck = {}; // último check da nuvem por vistoria (desempenho)

  /* ---- contexto multiempresa (dono da plataforma "entra" numa empresa) ---- */
  let empresaAtiva = null; // { id, nome, logo }
  async function carregarEmpresaAtiva() {
    try { empresaAtiva = JSON.parse(localStorage.getItem('vs_empresa_ativa') || 'null'); }
    catch (e) { empresaAtiva = null; }
    // Auto-repara empresas salvas antes do 'modo' existir (não precisa re-entrar).
    if (empresaAtiva && empresaAtiva.id && !empresaAtiva.modo && navigator.onLine) {
      try {
        const { data } = await Auth.client().from('empresas').select('nome,logo,modo').eq('id', empresaAtiva.id).single();
        if (data) {
          empresaAtiva.modo = data.modo || 'predial';
          if (!empresaAtiva.logo) empresaAtiva.logo = data.logo || null;
          try { localStorage.setItem('vs_empresa_ativa', JSON.stringify(empresaAtiva)); } catch (e) {}
        }
      } catch (e) {}
    }
  }
  function entrarEmpresa(emp) {
    empresaAtiva = { id: emp.id, nome: emp.nome, logo: emp.logo || null, modo: emp.modo || 'predial' };
    try { localStorage.setItem('vs_empresa_ativa', JSON.stringify(empresaAtiva)); } catch (e) {}
    resetCacheOS(); // caches de OS são por empresa
  }
  function sairEmpresa() {
    empresaAtiva = null;
    try { localStorage.removeItem('vs_empresa_ativa'); } catch (e) {}
    resetCacheOS();
  }
  // Empresa a ler/escrever: plataforma usa a empresa "entrada"; demais → null (RLS resolve).
  function escopoEmpresaId() {
    return Auth.ehPlataforma() ? (empresaAtiva && empresaAtiva.id) || null : null;
  }
  // Modo da empresa atual: 'predial' (Serbom) ou 'imovel' (VRI). Nada se mistura.
  function empresaModoAtual() {
    if (Auth.ehPlataforma() && empresaAtiva) return empresaAtiva.modo || 'predial';
    const u = Auth.atual() || {};
    return u.empresaModo || 'predial';
  }
  const modoImovel = () => empresaModoAtual() === 'imovel';
  // Empresa que deve receber a vistoria criada (não misturar entre empresas).
  function empresaAlvoId() {
    return escopoEmpresaId() || (Auth.atual() && Auth.atual().empresaId) || null;
  }

  /* ----------------------------- utilidades ----------------------------- */
  const esc = (s) =>
    String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const uid = () =>
    'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // Fotos podem ser string (formato antigo) ou objeto { url, descricao, risco }.
  const fotoUrl = (f) => (typeof f === 'string' ? f : (f && f.url) || '');
  // Miniatura para listas/galeria (leve, offline). Cai para a foto cheia se não houver.
  const fotoThumb = (f) => (typeof f === 'string' ? f : ((f && f.thumb) || (f && f.url) || ''));
  const fotoRisco = (f) => (typeof f === 'string' ? null : (f && f.risco) || null);
  const fotoDesc = (f) => (typeof f === 'string' ? '' : (f && f.descricao) || '');

  // Carimbo de rastreabilidade de uma foto: data/hora do registro + GPS (se houver).
  function carimboFoto(f) {
    if (!f || typeof f === 'string') return '';
    const partes = [];
    if (f.capturadaEm) {
      const d = new Date(f.capturadaEm);
      if (!isNaN(d)) partes.push('🕒 ' + d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }));
    }
    if (f.geo && f.geo.latitude != null && f.geo.longitude != null) {
      partes.push('📍 ' + Number(f.geo.latitude).toFixed(5) + ', ' + Number(f.geo.longitude).toFixed(5));
    }
    return partes.join('  ·  ');
  }
  // Coordenada da foto na grade (3 colunas): 1A, 1B, 1C, 2A...
  const fotoCoord = (i) => (Math.floor(i / 3) + 1) + String.fromCharCode(65 + (i % 3));

  // Grupos de fotos: cada grupo tem UMA descrição e um risco; a bolinha da
  // criticidade aparece em cada foto do grupo. Compatível com o formato antigo
  // (item.fotos = lista plana) — cada foto antiga vira um grupo próprio.
  function gruposDeItem(item) {
    if (item && Array.isArray(item.gruposFoto)) {
      return item.gruposFoto.map((g) => ({
        fotos: (g.fotos || []).map(fotoUrl),
        descricao: g.descricao || '',
        risco: g.risco || null,
      }));
    }
    return (item && item.fotos ? item.fotos : []).map((f) => ({
      fotos: [fotoUrl(f)],
      descricao: fotoDesc(f),
      risco: fotoRisco(f),
    }));
  }
  const contarFotos = (item) => gruposDeItem(item).reduce((n, g) => n + g.fotos.length, 0);
  function primeiraFotoUrl(item) {
    for (const g of gruposDeItem(item)) if (g.fotos[0]) return g.fotos[0];
    return '';
  }

  // Símbolo VS INSPECTA (check → S). Traço branco + "S" em degradê ciano.
  function simboloVS(size) {
    return `<svg viewBox="0 0 240 240" width="${size}" height="${size}" aria-hidden="true">
      <defs><linearGradient id="vsSym" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1B8CBB"/><stop offset="1" stop-color="#7EC6CC"/></linearGradient></defs>
      <path d="M 58 142 L 96 176 L 150 72" fill="none" stroke="#FFFFFF" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 150 72 C 172 58 198 66 200 90 C 202 118 178 128 156 132 C 130 137 108 150 104 176" fill="none" stroke="url(#vsSym)" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }
  // Marca completa (símbolo + "VS INSPECTA") para cabeçalhos.
  function marcaVS() {
    return `<span class="marca"><span class="sim">${simboloVS(22)}</span><span class="nome">VS <span class="ins">INSPECTA</span></span></span>`;
  }

  function toast(msg) {
    let t = document.getElementById('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // Indicador discreto "✓ salvo" (auto-save). Pisca um selo pequeno no canto
  // superior direito a cada salvamento automático de campo. Pedido da reunião 24/11.
  function flashSalvo(txt) {
    let s = document.getElementById('salvo-tag');
    if (!s) { s = document.createElement('div'); s.id = 'salvo-tag'; document.body.appendChild(s); }
    s.textContent = txt || '✓ salvo';
    s.classList.add('show');
    clearTimeout(s._timer);
    s._timer = setTimeout(() => s.classList.remove('show'), 1400);
  }
  // Agenda um salvamento com debounce por chave (evita gravar a cada tecla).
  const _autoSaveTimers = {};
  function autoSalvar(chave, fn, ms) {
    clearTimeout(_autoSaveTimers[chave]);
    _autoSaveTimers[chave] = setTimeout(async () => { try { await fn(); flashSalvo(); } catch (e) {} }, ms == null ? 500 : ms);
  }

  /* ----------------- modais animados (do sistema, não do navegador) ---- */
  function _abrirModal(html) {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add('show'));
    return back;
  }
  function _fecharModal(back) {
    back.classList.remove('show');
    setTimeout(() => back.remove(), 200);
  }

  // Substitui window.confirm — retorna Promise<boolean>.
  function confirmar(msg, opts = {}) {
    return new Promise((resolve) => {
      const back = _abrirModal(`
        ${opts.titulo ? `<h3 class="modal-titulo">${esc(opts.titulo)}</h3>` : ''}
        <p class="modal-msg">${esc(msg)}</p>
        <div class="modal-acoes">
          <button class="btn btn-ghost" data-m="cancel">${esc(opts.cancelLabel || 'Cancelar')}</button>
          <button class="btn ${opts.perigo ? 'btn-danger' : 'btn-primary'}" data-m="ok">${esc(opts.okLabel || 'Confirmar')}</button>
        </div>`);
      const fim = (v) => { _fecharModal(back); resolve(v); };
      back.querySelector('[data-m="ok"]').onclick = () => fim(true);
      back.querySelector('[data-m="cancel"]').onclick = () => fim(false);
      back.onclick = (e) => { if (e.target === back) fim(false); };
    });
  }

  // Substitui window.alert — retorna Promise<void>.
  function alerta(msg, opts = {}) {
    return new Promise((resolve) => {
      const back = _abrirModal(`
        ${opts.titulo ? `<h3 class="modal-titulo">${esc(opts.titulo)}</h3>` : ''}
        <p class="modal-msg">${esc(msg)}</p>
        <div class="modal-acoes">
          <button class="btn btn-primary" data-m="ok">${esc(opts.okLabel || 'OK')}</button>
        </div>`);
      const fim = () => { _fecharModal(back); resolve(); };
      back.querySelector('[data-m="ok"]').onclick = fim;
      back.onclick = (e) => { if (e.target === back) fim(); };
    });
  }

  // Substitui window.prompt — retorna Promise<string|null>.
  function pedirTexto(msg, opts = {}) {
    return new Promise((resolve) => {
      const back = _abrirModal(`
        ${opts.titulo ? `<h3 class="modal-titulo">${esc(opts.titulo)}</h3>` : ''}
        <p class="modal-msg">${esc(msg)}</p>
        <input class="modal-input" id="_modal-input" value="${esc(opts.valor || '')}" placeholder="${esc(opts.placeholder || '')}">
        <div class="modal-acoes">
          <button class="btn btn-ghost" data-m="cancel">Cancelar</button>
          <button class="btn btn-primary" data-m="ok">OK</button>
        </div>`);
      const input = back.querySelector('#_modal-input');
      setTimeout(() => input.focus(), 60);
      const fim = (v) => { _fecharModal(back); resolve(v); };
      back.querySelector('[data-m="ok"]').onclick = () => fim(input.value.trim() || null);
      back.querySelector('[data-m="cancel"]').onclick = () => fim(null);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') fim(input.value.trim() || null); });
      back.onclick = (e) => { if (e.target === back) fim(null); };
    });
  }

  function fmtData(iso) {
    if (!iso) return '—';
    const d = iso.length <= 10 ? new Date(iso + 'T00:00:00') : new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleDateString('pt-BR');
  }

  // Mês/ano de referência (MM/AAAA) derivado automaticamente de uma data ISO.
  function mesAnoDe(iso) {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    if (isNaN(d)) return '';
    return String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
  }

  // Áreas de um sistema: as padrão (SISTEMAS[x].subareas viram ÁREAS) + custom.
  function areasDe(vistoria, sistema) {
    const base = (SISTEMAS[sistema] && SISTEMAS[sistema].subareas) || [];
    const custom = (vistoria.areasCustom && vistoria.areasCustom[sistema]) || [];
    return [...base, ...custom];
  }

  // Subáreas de uma ÁREA (só as criadas pelo usuário, aninhadas por sistema/área).
  function subareasDe(vistoria, sistema, area) {
    const m = vistoria.subareasCustom && vistoria.subareasCustom[sistema];
    return (m && m[area]) || [];
  }

  // Rótulo "Área — Subárea" (compatível com itens antigos que só têm subárea).
  function rotuloAreaSub(it) {
    const a = it.area || '';
    const s = it.subarea || '';
    return a && s ? a + ' — ' + s : a || s;
  }

  // Numeração 1.1, 1.2... agrupada por sistema (ordem fixa) e sequência interna.
  function numerarItens(vistoria) {
    const mapa = {};
    ORDEM_SISTEMAS.forEach((sis, i) => (mapa[sis] = { idx: i + 1, seq: 0 }));
    // sistemas fora da ordem padrão recebem índices subsequentes
    let extra = ORDEM_SISTEMAS.length;
    const numeros = {};
    // garante agrupamento por sistema preservando ordem de criação dentro do grupo
    ORDEM_SISTEMAS.concat(
      Object.keys(SISTEMAS).filter((s) => !ORDEM_SISTEMAS.includes(s))
    ).forEach((sis) => {
      if (!mapa[sis]) mapa[sis] = { idx: ++extra, seq: 0 };
      vistoria.itens
        .filter((it) => it.sistema === sis)
        .forEach((it) => {
          mapa[sis].seq += 1;
          numeros[it.id] = `${mapa[sis].idx}.${mapa[sis].seq}`;
        });
    });
    return numeros;
  }

  function estatisticas(vistoria) {
    const st = {
      total: vistoria.itens.length,
      conforme: 0,
      naoConforme: 0,
      risco: { Minimo: 0, Medio: 0, Critico: 0 },
      porSistema: {},
      criticos: [],
    };
    const nums = numerarItens(vistoria);
    vistoria.itens.forEach((it) => {
      if (it.situacao === 'Conforme') st.conforme++;
      else st.naoConforme++;
      if (st.risco[it.grauRisco] != null) st.risco[it.grauRisco]++;
      st.porSistema[it.sistema] = (st.porSistema[it.sistema] || 0) + 1;
      if (it.grauRisco === 'Critico')
        st.criticos.push({ ...it, numero: nums[it.id] });
    });
    return st;
  }

  // Upload coalescido: grava local na hora e sobe à nuvem UMA vez depois de ~3s
  // sem novas gravações (antes subia o objeto inteiro a cada toque = travava).
  let _pushTimer = null;
  let _pushId = null;
  function agendarPush(v) {
    if (!v) return;
    _pushId = v.id;
    try { Sync.marcarPendente(v.id); } catch (e) {} // rede de segurança (reenvio automático)
    if (_pushTimer) clearTimeout(_pushTimer);
    _pushTimer = setTimeout(async () => {
      _pushTimer = null;
      const alvo = (atual && atual.id === _pushId) ? atual : null;
      if (alvo) {
        // Fotos novas vão leves pra nuvem: sobe a cheia pro Storage e deixa só
        // URL + miniatura no registro (se online). Em erro, mantém base64.
        try { if (navigator.onLine && await externalizarFotos(alvo)) await DB.salvar(alvo); } catch (e) {}
        try { Sync.push(alvo); } catch (e) {}
      } else { try { Sync.sincronizarPendentes(); } catch (e) {} }
    }, 3000);
  }
  async function persistir() {
    if (atual) {
      await DB.salvar(atual);
      marcarSalvo();      // indicador visual "Salvo ✓"
      agendarPush(atual); // offline-first: UI não espera a nuvem
    }
  }

  // Indicador discreto de "salvo" (dá segurança visual a quem está vistoriando).
  let _salvoTimer = null;
  function marcarSalvo() {
    let el = document.getElementById('vs-salvo');
    if (!el) { el = document.createElement('div'); el.id = 'vs-salvo'; el.className = 'vs-salvo'; document.body.appendChild(el); }
    el.textContent = navigator.onLine ? '✓ Salvo' : '✓ Salvo no aparelho';
    el.classList.add('show');
    clearTimeout(_salvoTimer);
    _salvoTimer = setTimeout(() => el.classList.remove('show'), 1600);
  }

  // SALVAMENTO CONTÍNUO: grava o trabalho sempre que o app vai para segundo
  // plano ou está prestes a ser encerrado (inclui quando o SO mata a aba por
  // memória — causa comum de perda no celular). Best-effort, grava local e,
  // se online, empurra pra nuvem.
  let _autoSalvarReg = false;
  function registrarAutoSalvar() {
    if (_autoSalvarReg) return;
    _autoSalvarReg = true;
    const salvarRapido = () => {
      try {
        if (atual) {
          DB.salvar(atual);
          if (navigator.onLine) { try { Sync.push(atual); } catch (e) {} }
        }
      } catch (e) {}
    };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') salvarRapido(); });
    window.addEventListener('pagehide', salvarRapido);
  }

  // Checa a nuvem SEM travar a navegação. Se vier versão mais nova, atualiza o
  // cache local e re-renderiza. Protege trabalho local mais recente (v105).
  async function verificarNuvemVistoria(id) {
    try {
      if (!atual || atual.id !== id) return;
      const meta = await Sync.obterMeta(id);
      const carimbo = meta && meta.atualizado_em;
      if (!atual || atual.id !== id) return;
      if (!carimbo || atual._cloudAt === carimbo) return;
      const nuvem = await Sync.obter(id);
      if (!nuvem || !atual || atual.id !== id) return;
      const tLocal = atual.atualizadoEm ? Date.parse(atual.atualizadoEm) || 0 : 0;
      const tNuvem = nuvem.atualizadoEm ? Date.parse(nuvem.atualizadoEm) || 0 : 0;
      if (tNuvem >= tLocal) {
        // Atualiza em memória/cache (silencioso): aparece na próxima navegação,
        // sem re-renderizar por cima de quem pode estar editando.
        nuvem._cloudAt = carimbo || null; atual = nuvem; await DB.salvar(nuvem);
      } else {
        try { Sync.marcarPendente(id); Sync.push(atual); } catch (e) {}
      }
    } catch (e) {}
  }

  // Garante que os locais padrão existam no banco local (1ª execução).
  async function ensureLocais() {
    try {
      const lista = await DB.listarLocais();
      if (lista.length) return lista;
      for (const l of LOCAIS_PADRAO) await DB.salvarLocal({ ...l });
      return DB.listarLocais();
    } catch (e) {
      return [];
    }
  }

  function nav(hash) {
    // location.hash sempre tem '#'; o argumento costuma vir sem. Normaliza para
    // comparar certo — senão, navegar para a MESMA rota (ex.: voltar de uma tela
    // aberta sem trocar o hash) não disparava render nenhum. (bug 25/11)
    const alvo = (hash && hash.charAt(0) === '#') ? hash : '#' + (hash || '/');
    if (location.hash === alvo || (location.hash === '' && alvo === '#/')) router();
    else location.hash = alvo;
  }

  /* Pilha de navegação: o botão "voltar" (‹) volta para a TELA ANTERIOR de
   * verdade, não para um alvo fixo (que fazia sempre cair na tela inicial).
   * `navVoltando` evita reempilhar a tela que estamos deixando durante o voltar. */
  const navHistoria = [];
  let navVoltando = false;
  function registrarHistoria(hashAntigo) {
    if (navVoltando) { navVoltando = false; return; }
    if (hashAntigo == null) return;
    if (navHistoria[navHistoria.length - 1] === hashAntigo) return;
    navHistoria.push(hashAntigo);
    if (navHistoria.length > 60) navHistoria.shift();
  }
  // fallback: alvo fixo do data-back quando não há histórico (ex.: link direto).
  function voltar(fallback) {
    const alvo = navHistoria.pop();
    if (alvo != null) { navVoltando = true; nav(alvo); }
    else nav(fallback || '/');
  }

  /* ------------------------------ ROTEADOR ------------------------------ */
  async function router() {
    const h = location.hash.replace(/^#/, '') || '/';
    const partes = h.split('/').filter(Boolean);
    window.scrollTo(0, 0);

    // Exige login: sem sessão, mostra a tela de login.
    if (!Auth.atual()) { fabVideo(false); return telaLogin(); }

    // Botão flutuante de gravar vídeo: só dentro de uma vistoria de imóvel.
    fabVideo(partes[0] === 'v' && !!partes[1] && modoImovel());

    if (partes.length === 0) return telaLauncher();
    // Somente-OS não acessa o módulo de vistorias (nem por link/rota).
    const soOS = !temAcessoVistorias() && (Auth.pode('abrir_os') || Auth.pode('executar_os') || Auth.pode('gerir_os'));
    if (['vistorias', 'nova', 'locais', 'local', 'config-termo', 'corretivas', 'demandas', 'painel', 'todas'].includes(partes[0]) && soOS) {
      return nav('/os');
    }
    if (partes[0] === 'vistorias') { if (!temAcessoVistorias()) return telaLauncher(); return telaHome(); }
    if (partes[0] === 'nova') { if (!Auth.pode('criar_vistorias')) return telaLauncher(); return modoImovel() ? telaFormImovel() : telaFormVistoria(); }
    if (partes[0] === 'config-termo') {
      if (!modoImovel() || !Auth.pode('gerenciar_usuarios')) return telaHome();
      return telaConfigTermo();
    }
    if (partes[0] === 'locais') return telaLocais();
    if (partes[0] === 'local') return telaLocalForm(partes[1] || null);
    // Rotas de administração (somente admin/dev)
    if (partes[0] === 'config') return telaConfig();
    if (partes[0] === 'empresas') return (Auth.ehPlataforma() || Auth.ehAdmin()) ? telaEmpresas() : telaHome();
    if (partes[0] === 'painel') {
      if (!(Auth.pode('ver_todos') || Auth.pode('ver_departamento'))) return telaHome();
      if (Auth.ehPlataforma() && !empresaAtiva) { toast('Escolha uma empresa para acessar'); return telaEmpresas(); }
      return telaPainelGestor();
    }
    if (partes[0] === 'todas') {
      if (!(Auth.pode('ver_todos') || Auth.pode('ver_departamento'))) return telaHome();
      if (Auth.ehPlataforma() && !empresaAtiva) { toast('Escolha uma empresa para acessar'); return telaEmpresas(); }
      return telaTodas();
    }
    if (partes[0] === 'usuarios') {
      if (!Auth.pode('gerenciar_usuarios')) return telaHome();
      if (Auth.ehPlataforma() && !empresaAtiva) { toast('Escolha uma empresa para acessar'); return telaEmpresas(); }
      return telaUsuarios();
    }
    if (partes[0] === 'departamentos') {
      if (!Auth.pode('gerenciar_usuarios')) return telaHome();
      if (Auth.ehPlataforma() && !empresaAtiva) { toast('Escolha uma empresa para acessar'); return telaEmpresas(); }
      return telaDepartamentos();
    }
    if (partes[0] === 'departamento') {
      const u = Auth.atual() || {};
      const gestorProprio = Auth.pode('gestor_departamento') && partes[1] && partes[1] === u.departamentoId;
      if (!Auth.pode('gerenciar_usuarios') && !gestorProprio) return telaHome();
      if (Auth.pode('gerenciar_usuarios') && Auth.ehPlataforma() && !empresaAtiva) { toast('Escolha uma empresa para acessar'); return telaEmpresas(); }
      return telaDepartamento(partes[1]);
    }

    if (partes[0] === 'corretivas') {
      if (!Auth.pode('criar_vistorias')) return telaHome();
      return telaCorretivas();
    }
    if (partes[0] === 'os') {
      if (!(Auth.pode('abrir_os') || Auth.pode('executar_os') || Auth.pode('gerir_os'))) return telaHome();
      const sub = partes[1];
      if (sub === 'nova') { if (!(Auth.pode('abrir_os') || Auth.pode('gerir_os'))) return nav('/os'); return telaOSNova(); }
      if (sub === 'especialidades') { if (!Auth.pode('gerir_os')) return nav('/os'); return telaOSEspecialidades(); }
      if (sub === 'ferramentas') { if (!Auth.pode('gerir_os')) return nav('/os'); return telaOSFerramentas(); }
      if (sub === 'cadastros') { if (!(Auth.pode('gerir_os') || Auth.pode('gerenciar_usuarios'))) return nav('/os'); return telaOSCadastros(); }
      if (sub === 'inativas') { if (!(Auth.pode('gerenciar_usuarios') || Auth.ehAdmin())) return nav('/os'); return telaOSInativas(); }
      if (sub === 'painel') { return telaOSHome(); }
      if (sub === 'executar') { if (!(podeOS('executar_os') || podeOS('gerir_os'))) return nav('/os'); return telaOSExecutar(); }
      if (sub === 'direcionadas') { if (!(podeOS('gerir_os') || Auth.pode('gestor_departamento') || podeOS('abrir_os'))) return nav('/os'); return telaOSDirecionadas(); }
      if (sub === 'usuarios') {
        if (!Auth.pode('gerenciar_usuarios')) return nav('/os');
        if (Auth.ehPlataforma() && !empresaAtiva) { toast('Escolha uma empresa para acessar'); return telaEmpresas(); }
        return telaUsuarios({ osCtx: true });
      }
      if (sub === 'departamentos') {
        if (!Auth.pode('gerenciar_usuarios')) return nav('/os');
        if (Auth.ehPlataforma() && !empresaAtiva) { toast('Escolha uma empresa para acessar'); return telaEmpresas(); }
        return telaDepartamentos({ osCtx: true });
      }
      if (sub) return telaOSDetalhe(sub);
      return telaOSHome();
    }
    if (partes[0] === 'demandas') {
      if (!Auth.pode('criar_vistorias')) return telaHome();
      return telaDemandas();
    }

    if (partes[0] === 'v') {
      const id = partes[1];
      // Desempenho: navegando DENTRO da mesma vistoria, mantém o objeto em
      // memória (não relê os megabytes do banco nem bate na nuvem a cada tela).
      const mesmo = atual && atual.id === id;
      if (!mesmo) atual = await DB.obter(id);
      // Aparelho novo / vistoria que só está na nuvem: baixa o objeto completo
      // (ambientes, fotos) e guarda no aparelho. Sem isso dava "não encontrada".
      if (!atual && navigator.onLine) {
        try {
          toast('Abrindo da nuvem...');
          const nuvem = await Sync.obter(id);
          if (nuvem) { atual = nuvem; try { await DB.salvar(nuvem); } catch (e) {} }
        } catch (e) {}
      }
      if (!atual) {
        toast(navigator.onLine ? 'Vistoria não encontrada' : 'Sem conexão — abra com internet na 1ª vez neste aparelho');
        return nav('/vistorias');
      }
      // Vistorias antigas (cache anterior à numeração) não têm o ID localmente:
      // busca leve só o código (não baixa fotos) para o cabeçalho e o PDF.
      if (navigator.onLine && atual && !atual.codigo) {
        try { const m = await Sync.obterMeta(id); if (m && m.codigo && atual && atual.id === id) { atual.codigo = m.codigo; atual.numero = m.numero; } } catch (e) {}
      }
      // RESPONSIVIDADE: mostra JÁ o que está no aparelho; a checagem da nuvem roda
      // em SEGUNDO PLANO (não trava o clique) e re-renderiza se vier algo mais novo.
      const agora = Date.now();
      if (navigator.onLine && !Sync.estaPendente(id) && (!mesmo || agora - (_ultCloudCheck[id] || 0) > 60000)) {
        _ultCloudCheck[id] = agora;
        verificarNuvemVistoria(id); // fire-and-forget
      }
      atual.subareasCustom = atual.subareasCustom || {};
      const sub = partes[2];
      // MODO IMÓVEL (VRI): fluxo próprio, isolado do predial
      if (atual.modo === 'imovel') {
        await carregarCfgVRI();
        migrarImovel(atual);
        if (!sub) return telaHubImovel();
        if (sub === 'cabecalho') return telaFormImovel(atual);
        if (sub === 'amb' && partes[3] && partes[4] === 'item') return telaItemImovel(partes[3], partes[5] || null);
        if (sub === 'amb' && partes[3]) return telaAmbiente(partes[3]);
        if (sub === 'amb') return telaAmbientes();
        if (sub === 'resumo') return telaResumoImovel();
        if (sub === 'galeria') return telaGaleriaImovel();
        if (sub === 'midia') return telaMidiaGaleria();
        if (sub === 'assinaturas') return telaAssinaturasImovel();
        return telaHubImovel();
      }
      if (!sub) return atual.ehCorretiva ? telaCorretivaHub() : telaHub();
      if (sub === 'corr' && partes[3]) return telaCorretivaItem(partes[3]);
      if (sub === 'cabecalho') return telaFormVistoria(atual);
      if (sub === 'item' && partes[3]) return telaItem(partes[3]);
      if (sub === 'item') return telaItem(null);
      if (sub === 'itens') return telaListaItens();
      if (sub === 'dashboard') return telaDashboard();
      if (sub === 'historico') return telaHistorico();
      if (sub === 'consideracoes') return telaConsideracoes();
      if (sub === 'assinaturas') return telaAssinaturas();
    }
    return telaHome();
  }

  /* ------------------------------- LOGIN -------------------------------- */
  // Empresas fixas do grupo para a escolha no login (modo define imóvel/predial).
  const LOGIN_EMPRESAS = [
    { chave: 'vri', modo: 'imovel', nome: 'VRI', sub: 'Valinhos' },
    { chave: 'vsa', modo: 'predial', nome: 'VSA', sub: 'Anhanguera' },
  ];
  // Aplica a escolha feita no login: valida/define empresa e destino.
  // Retorna { ok } ou { ok:false, erro } quando a conta não é da empresa escolhida.
  async function aplicarDestinoLogin(escolha) {
    try { localStorage.setItem('vs_login_destino', JSON.stringify(escolha)); } catch (e) {}
    const u = Auth.atual() || {};
    // Empresa escolhida (VRI/VSA) na trilha de vistorias.
    if (escolha.empresaModo) {
      if (Auth.ehPlataforma()) {
        // Plataforma acessa qualquer empresa: entra na escolhida de fato.
        try {
          const { data } = await Auth.client().from('empresas').select('*');
          const emp = (data || []).find((e) => (e.modo || 'predial') === escolha.empresaModo);
          if (emp) entrarEmpresa(emp);
        } catch (e) {}
      } else if ((u.empresaModo || 'predial') !== escolha.empresaModo) {
        // Usuário comum: a conta precisa pertencer à empresa escolhida.
        const nome = (LOGIN_EMPRESAS.find((e) => e.modo === escolha.empresaModo) || {}).nome || 'essa empresa';
        return { ok: false, erro: 'Este usuário não pertence à ' + nome + '.' };
      }
    }
    // Destino: OS (se tiver permissão) ou vistorias.
    if (escolha.area === 'os' && (Auth.pode('abrir_os') || Auth.pode('executar_os') || Auth.pode('gerir_os'))) {
      location.hash = '#/os';
    } else {
      location.hash = '#/vistorias';
    }
    return { ok: true };
  }

  function telaLogin() {
    const escolha = { area: null, empresaModo: null };
    const cabecalho = `
      <div class="login-logo">${simboloVS(44)}</div>
      <h1 class="login-titulo">VS <span class="ins">INSPECTA</span></h1>`;

    const render = () => {
      // Passo 1: sistema. Passo 2 (só vistorias): empresa. Passo 3: login.
      const precisaEmpresa = escolha.area === 'vistorias' && !escolha.empresaModo;
      if (!escolha.area) {
        root().innerHTML = `
          <div class="login-wrap"><div class="login-card">
            ${cabecalho}
            <p class="login-sub">Escolha o sistema</p>
            <div class="login-opcoes">
              <button class="card login-op" data-area="vistorias">🏢<span>Sistema de Vistorias</span><small>Termos, laudos e relatórios</small></button>
              <button class="card login-op" data-area="os">🧰<span>Sistema de OS</span><small>Ordens de serviço</small></button>
              <button class="card login-op" data-area="cliente">👤<span>Portal do Cliente</span><small>Acesso por CNPJ, sem senha</small></button>
            </div>
          </div><p class="rodape muted center">${esc(APP_VERSION)}</p></div>`;
        root().querySelectorAll('[data-area]').forEach((b) => (b.onclick = () => {
          if (b.dataset.area === 'cliente') { location.href = 'cliente.html'; return; } // portal público (CNPJ, sem login)
          escolha.area = b.dataset.area; render();
        }));
        return;
      }
      if (precisaEmpresa) {
        root().innerHTML = `
          <div class="login-wrap"><div class="login-card">
            ${cabecalho}
            <button class="login-voltar" id="lg-voltar">‹ trocar sistema</button>
            <p class="login-sub">Qual empresa?</p>
            <div class="login-opcoes">
              ${LOGIN_EMPRESAS.map((e) => `<button class="card login-op" data-emp="${e.modo}"><b>${esc(e.nome)}</b><small>${esc(e.sub)}</small></button>`).join('')}
            </div>
          </div><p class="rodape muted center">${esc(APP_VERSION)}</p></div>`;
        document.getElementById('lg-voltar').onclick = () => { escolha.area = null; render(); };
        root().querySelectorAll('[data-emp]').forEach((b) => (b.onclick = () => { escolha.empresaModo = b.dataset.emp; render(); }));
        return;
      }
      // Passo 3: formulário de login, com resumo da escolha.
      const empTxt = escolha.empresaModo ? (LOGIN_EMPRESAS.find((e) => e.modo === escolha.empresaModo) || {}).nome : '';
      const resumo = escolha.area === 'os' ? 'Sistema de OS' : 'Vistorias' + (empTxt ? ' · ' + empTxt : '');
      root().innerHTML = `
        <div class="login-wrap"><div class="login-card">
          ${cabecalho}
          <div class="login-chip">${esc(resumo)} <button class="login-voltar" id="lg-voltar">trocar</button></div>
          <p class="muted center">Entre com sua conta para continuar</p>
          <label class="field"><span>E-mail</span>
            <input id="lg-email" type="email" autocomplete="username" placeholder="voce@empresa.com">
          </label>
          <label class="field"><span>Senha</span>
            <input id="lg-senha" type="password" autocomplete="current-password" placeholder="••••••••">
          </label>
          <button class="btn btn-primary btn-block btn-lg" id="lg-entrar">Entrar</button>
          <p class="login-erro" id="lg-erro"></p>
        </div><p class="rodape muted center">Funciona offline após o 1º login · ${esc(APP_VERSION)}</p></div>`;
      document.getElementById('lg-voltar').onclick = () => { escolha.area = null; escolha.empresaModo = null; render(); };
      ligarLogin();
    };

    const ligarLogin = () => {
    const erro = document.getElementById('lg-erro');
    const entrar = async () => {
      const email = document.getElementById('lg-email').value.trim();
      const senha = document.getElementById('lg-senha').value;
      erro.textContent = '';
      if (!email || !senha) { erro.textContent = 'Informe e-mail e senha.'; return; }
      const btn = document.getElementById('lg-entrar');
      btn.disabled = true;
      btn.textContent = 'Entrando...';
      try {
        await Auth.entrar(email, senha);
        const r = await aplicarDestinoLogin(escolha);
        if (!r.ok) {
          await Auth.sair();
          erro.textContent = r.erro;
          btn.disabled = false; btn.textContent = 'Entrar';
          return;
        }
        router();
      } catch (e) {
        const msg = (e && (e.message || e.error_description)) || '';
        const code = (e && e.code) || '';
        const status = (e && e.status) || 0;
        const nome = (e && e.name) || '';
        // Serviço de autenticação fora do ar (Supabase down / 5xx / falha de rede
        // do fetch) — não é a senha do usuário.
        const servidorFora = status >= 500 || status === 0 && /fetch|network|retryable/i.test(nome + ' ' + msg);
        if (code === 'conta_desativada') {
          erro.textContent = 'Sua conta foi desativada. Fale com o administrador.';
        } else if (code === 'email_not_confirmed' || /not confirmed/i.test(msg)) {
          erro.textContent = 'E-mail ainda não confirmado. Peça ao administrador para confirmar/recriar sua conta.';
        } else if (code === 'invalid_credentials' || /invalid login/i.test(msg)) {
          erro.textContent = 'E-mail ou senha incorretos.';
        } else if (!navigator.onLine) {
          erro.textContent = 'Sem internet. O primeiro login precisa de conexão.';
        } else if (servidorFora) {
          erro.textContent = 'Servidor de login temporariamente fora do ar (não é sua senha). Tente novamente em alguns minutos.';
        } else {
          erro.textContent = 'Não foi possível entrar: ' + (msg || 'erro desconhecido');
        }
        btn.disabled = false;
        btn.textContent = 'Entrar';
      }
    };
    document.getElementById('lg-entrar').onclick = entrar;
    document.getElementById('lg-senha').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') entrar();
    });
    };

    render();
  }

  /* --------------------------- SELETOR DE SISTEMA ----------------------- */
  /* Tela de entrada: a pessoa escolhe a área (Vistorias / Sistema de OS /
   * Painel). A OS segue conectada às vistorias (Gerar OS da vistoria,
   * vínculo vistoriaId); aqui só separamos a navegação. */
  // Acesso ao módulo de Vistorias (qualquer permissão de vistoria). Usuário
  // "somente OS" não tem nenhuma delas e, portanto, não abre o de vistorias.
  function temAcessoVistorias() {
    return Auth.pode('criar_vistorias') || Auth.pode('ver_departamento') || Auth.pode('ver_todos')
      || Auth.pode('finalizar_exportar') || Auth.pode('aprovar');
  }

  function telaLauncher() {
    const u = Auth.atual() || {};
    const papelLabel = u.papel === 'dev' ? 'Desenvolvedor' : u.papel === 'admin' ? 'Administrador' : 'Vistoriador';
    const emp = (Auth.ehPlataforma() && empresaAtiva) ? empresaAtiva.nome : (u.empresaNome || '');
    const temOS = Auth.pode('abrir_os') || Auth.pode('executar_os') || Auth.pode('gerir_os');
    const temVistorias = temAcessoVistorias();
    const temPainel = Auth.pode('ver_todos') || Auth.pode('ver_departamento');
    const pend = Sync.temPendentes();
    root().innerHTML = `
      <header class="topbar topbar-user">
        ${marcaVS()}
        <button class="btn btn-ghost btn-sm" id="btn-sair">Sair</button>
      </header>
      <main class="container">
        <div class="user-chip">
          <div><b>${esc(u.nome || u.email || '')}</b><span class="muted"> · ${papelLabel}${emp ? ' · ' + esc(emp) : ''}</span></div>
        </div>
        ${pend ? `<div class="sync-banner" id="sync-banner">
             <span>⚠ <b class="sb-count">${pend}</b> vistoria(s) aguardando envio à nuvem.</span>
             <button class="btn btn-sm" id="btn-sync">Sincronizar agora</button>
           </div>` : ''}
        <h2 class="section-title">Escolha o sistema</h2>
        <div class="launcher-grid">
          ${temVistorias ? `<button class="card launcher-tile" data-go="/vistorias">🏢<span>Vistorias</span><small>Termos, laudos e relatórios</small></button>` : ''}
          ${temOS ? `<button class="card launcher-tile" data-go="/os">🧰<span>Ordens de Serviço</span><small>Abrir, executar e acompanhar</small></button>` : ''}
          ${temPainel ? `<button class="card launcher-tile" data-go="/painel">📊<span>Painel do gestor</span><small>Visão geral e exportações</small></button>` : ''}
        </div>
      </main>
      <footer class="rodape muted center">${esc(APP_VERSION)}</footer>`;
    bindGo();
    document.getElementById('btn-sair').onclick = async () => {
      if (!(await confirmar('Deseja sair da sua conta?', { titulo: 'Sair', okLabel: 'Sair', perigo: true }))) return;
      await Auth.sair(); location.hash = ''; telaLogin();
    };
    const bs = document.getElementById('btn-sync');
    if (bs) bs.onclick = async () => {
      bs.disabled = true; bs.textContent = 'Sincronizando...';
      const r = await Sync.sincronizarPendentes();
      toast(r && r.restantes ? 'Ainda há pendências — verifique a conexão' : 'Tudo sincronizado ✓');
      telaLauncher();
    };
    if (Auth.ehPlataforma()) ativarAcessoOcultoPlataforma();
  }

  /* Imagem-placeholder (canvas) para o exemplo de apresentação ter fotos. */
  function placeholderFoto(texto, cor) {
    try {
      const c = document.createElement('canvas'); c.width = 640; c.height = 480;
      const x = c.getContext('2d');
      x.fillStyle = cor || '#cbd5e1'; x.fillRect(0, 0, 640, 480);
      x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(0, 380, 640, 100);
      x.fillStyle = '#0B2A54'; x.font = 'bold 34px Arial'; x.textAlign = 'center';
      x.fillText('📷 ' + (texto || 'Foto'), 320, 235);
      x.fillStyle = '#334155'; x.font = '20px Arial';
      x.fillText('exemplo de apresentação', 320, 435);
      return c.toDataURL('image/jpeg', 0.7);
    } catch (e) { return ''; }
  }

  /* Exemplo de vistoria de imóvel (VRI) baseado no modelo RJM267, para o
   * usuário abrir e gerar o PDF na apresentação. */
  function criarExemploVRI() {
    const capt = new Date().toISOString();
    const geo = { latitude: -22.97086, longitude: -46.99521, precisaoM: 8 };
    const foto = (t, cor) => ({ id: uid(), url: placeholderFoto(t, cor), conformidade: 'Conforme', responsavel: '', classificacao: '', descricao: '', capturadaEm: capt, geo });
    const item = (nome, conf, resp, cls, desc, corFoto) => ({
      id: uid(), nome, conformidade: conf,
      responsavel: conf === 'NaoConforme' ? (resp || 'Proprietário') : '',
      classificacao: cls || '', descricao: desc || '',
      fotos: [Object.assign(foto(nome, corFoto), { conformidade: conf, responsavel: conf === 'NaoConforme' ? (resp || 'Proprietário') : '', classificacao: cls || '' })],
    });
    return {
      id: uid(), modo: 'imovel', empresaId: empresaAlvoId(), status: 'finalizada',
      tipoTermo: 'inicial',
      codigoImovel: 'RJM267', areaLocada: 'Kitnet 6',
      endereco: 'Rua José Milani, 267, Vila Bissoto, CEP 13270-200, Valinhos-SP',
      geoLink: '-22.97086, -46.99521',
      tipoLocacao: 'Residencial', tipoAreaLocada: 'Kitnet', tipologia: 'Kitnet',
      areaConstruida: '30m2', areaTerreno: '30m2',
      locadora: 'VRI Negócios e Participações Ltda', locataria: 'Fabiola das Graças Rodrigues de Assis', fiadora: 'Não se aplica',
      contratoNumero: 'RJM267/2026', contratoInicio: '2026-07-22', contratoFim: '2029-01-21',
      dataVistoria: '2026-08-04', dataVistoriaFim: '2026-08-04',
      vistoriador: 'Antonio Augusto Verucci (11-3912-6411 / 11-98408-3750 / averucci@serbom.com.br)',
      repLocadorAusente: true, repLocatarioAusente: true,
      empreendimento: 'RJM267', cliente: 'Fabiola das Graças Rodrigues de Assis', mesAnoRef: mesAnoDe('2026-08-04'),
      sistemas: ['GERAL'],
      ambientes: [
        { id: uid(), nome: 'Cozinha', sistema: 'GERAL', itens: [
          item('Vidro da porta', 'Conforme', '', 'Novo', '', '#94a3b8'),
          item('Janela', 'NaoConforme', 'Proprietário', 'Bom', 'Fecho da janela com folga; não trava por completo.', '#a3b1c6'),
        ] },
        { id: uid(), nome: 'Quarto', sistema: 'GERAL', itens: [
          item('Vista Geral', 'NaoConforme', 'Proprietário', 'Novo', 'Ponto de tomada sem espelho de acabamento.', '#9aa7bd'),
        ] },
        { id: uid(), nome: 'Sala', sistema: 'GERAL', itens: [
          item('Luminária', 'Conforme', '', 'Ruim', 'Funciona; luminária com desgaste aparente.', '#8f9db4'),
        ] },
      ],
      resumo: {
        chaves: [
          { id: uid(), quantidade: '1', descricao: 'Chave do portão de entrada' },
          { id: uid(), quantidade: '1', descricao: 'Chave da Kitnet' },
          { id: uid(), quantidade: '1', descricao: 'Chave da caixa dos correios' },
        ],
        medidores: [
          { id: uid(), tipo: 'energia', origem: 'concessionaria', concessionaria: 'CPFL', codigo: '4003293744', instalacao: '3002994455', numero: '23922845', leitura: '001431', classificacao: 'Bifásico B3', situacao: 'Ativo', fotos: [{ id: uid(), url: placeholderFoto('Medidor CPFL', '#b8c2d0') }] },
          { id: uid(), tipo: 'energia', origem: 'privativo', concessionaria: '', codigo: '', instalacao: '', numero: '01816632', leitura: '001450', classificacao: 'Bifásico', situacao: 'Ativo', fotos: [] },
        ],
      },
      assinaturas: {
        locadora: { nome: 'VRI Negócios e Participações Ltda', documento: '', imagemAssinatura: null, dataHora: capt },
        locataria: { nome: 'Fabiola das Graças Rodrigues de Assis', documento: '', imagemAssinatura: null, dataHora: capt },
        vistoriador: { nome: 'Antonio Augusto Verucci', documento: '', imagemAssinatura: null, dataHora: capt },
        testemunha1: { nome: 'Paulo César Carrio', documento: '322.051.458-86', imagemAssinatura: null, dataHora: capt },
        testemunha2: { nome: 'Sidney César da Silva', documento: '267.348.718-27', imagemAssinatura: null, dataHora: capt },
      },
      criadoEm: capt,
    };
  }

  /* ------------------------------- HOME --------------------------------- */
  async function telaHome() {
    // Mescla as vistorias deste aparelho (local) com as MINHAS da nuvem
    // (feitas em outro dispositivo) — assim aparecem em qualquer aparelho.
    const locaisV = (await DB.listar()).filter((v) => !v.ehCorretiva);
    const byId = {};
    locaisV.forEach((v) => (byId[v.id] = v));
    // Gestor enxerga as vistorias da EQUIPE (do seu departamento), não só as
    // próprias — assim vê as que demandou, inclusive já em andamento.
    const gestorVer = podeGerenciarDemanda() || Auth.pode('ver_departamento') || Auth.pode('ver_todos');
    try {
      if (navigator.onLine) {
        const nuvem = gestorVer ? await Sync.listarTodas(escopoEmpresaId()) : await Sync.listarMinhas();
        nuvem.forEach((n) => {
          if (!byId[n.id])
            byId[n.id] = {
              id: n.id,
              empreendimento: n.empreendimento,
              cliente: n.cliente,
              mesAnoRef: n.mes_ano_ref,
              status: n.status,
              codigo: n.codigo,
              vistoriadorNome: n.vistoriador_nome,
              _nuvem: true,
            };
          else {
            // Injeta o ID (código) e o executor nas locais cujo cache é anterior.
            if (!byId[n.id].codigo && n.codigo) byId[n.id].codigo = n.codigo;
            if (!byId[n.id].vistoriadorNome && n.vistoriador_nome) byId[n.id].vistoriadorNome = n.vistoriador_nome;
          }
        });
      }
    } catch (e) {}
    const lista = Object.values(byId);
    const cards = lista
      .map((v) => {
        const status = v.status || 'em_andamento';
        const [stLbl, stCls] = STATUS_VIS[status] || STATUS_VIS.em_andamento;
        const badge = `<span class="badge ${stCls}">${stLbl}</span>`;
        const idBadge = v.codigo ? `<span class="vist-id">ID: ${esc(v.codigo)}</span>` : '';
        const attrs = (texto) => `data-go="/v/${v.id}" data-filtro="${status}" data-busca="${esc(([v.codigo].concat([texto])).filter(Boolean).join(' ').toLowerCase())}"`;
        if (v._nuvem) {
          return `
        <button class="card vist-card" ${attrs([v.empreendimento, v.cliente, v.mesAnoRef, v.vistoriadorNome].filter(Boolean).join(' '))}>
          <div class="vist-card-top">
            <strong>${esc(v.cliente || v.empreendimento || 'Sem nome')}</strong>${badge}
          </div>
          <div class="muted">${idBadge}${[v.empreendimento, v.mesAnoRef ? 'Ref. ' + v.mesAnoRef : ''].filter(Boolean).map(esc).join(' · ')}</div>
          ${gestorVer && v.vistoriadorNome ? `<div class="muted">👤 Executor: ${esc(v.vistoriadorNome)}</div>` : ''}
          <div class="vist-card-stats"><span>☁ na nuvem — toque para abrir</span></div>
        </button>`;
        }
        if (v.modo === 'imovel') {
          const titulo = [v.codigoImovel, v.areaLocada].filter(Boolean).join(' · ') || v.endereco || v.empreendimento || 'Imóvel';
          return `
        <button class="card vist-card" ${attrs([titulo, v.locataria, v.cliente, TERMO_LABEL_DE(v)].filter(Boolean).join(' '))}>
          <div class="vist-card-top">
            <strong>${esc(titulo)}</strong>${badge}
          </div>
          <div class="muted">${idBadge}${esc(v.locataria || v.cliente || '')} · ${esc(TERMO_LABEL_DE(v))}</div>
          <div class="vist-card-stats"><span>${(v.ambientes || []).length} ambientes</span><span>${(v.ambientes || []).reduce((n, a) => n + (a.itens || []).length, 0)} itens</span></div>
        </button>`;
        }
        const st = estatisticas(v);
        return `
        <button class="card vist-card" ${attrs([v.empreendimento, v.cliente, v.mesAnoRef].filter(Boolean).join(' '))}>
          <div class="vist-card-top">
            <strong>${esc(v.cliente || v.empreendimento || 'Sem nome')}</strong>${badge}
          </div>
          <div class="muted">${idBadge}${[v.empreendimento, v.mesAnoRef ? 'Ref. ' + v.mesAnoRef : ''].filter(Boolean).map(esc).join(' · ')}</div>
          <div class="vist-card-stats">
            <span>${st.total} itens</span>
            <span class="dot dot-crit">${st.risco.Critico} críticos</span>
            <span>${st.naoConforme} não conf.</span>
          </div>
        </button>`;
      })
      .join('');

    const u = Auth.atual() || {};
    const papelLabel =
      u.papel === 'dev' ? 'Desenvolvedor' : u.papel === 'admin' ? 'Administrador' : 'Vistoriador';
    root().innerHTML = `
      <header class="topbar topbar-user">
        <button class="back-btn" data-back="/">‹</button>
        ${marcaVS()}
        <button class="btn btn-ghost btn-sm" id="btn-sair">Sair</button>
      </header>
      <main class="container">
        <div class="user-chip">
          <div><b>${esc(u.nome || u.email || '')}</b><span class="muted"> · ${papelLabel}</span></div>
        </div>
        ${
          Sync.temPendentes()
            ? `<div class="sync-banner" id="sync-banner">
                 <span>⚠ <b class="sb-count">${Sync.temPendentes()}</b> vistoria(s) aguardando envio à nuvem.</span>
                 <button class="btn btn-sm" id="btn-sync">Sincronizar agora</button>
               </div>`
            : ''
        }
        ${
          Auth.pode('criar_vistorias')
            ? `<button class="btn btn-primary btn-block btn-lg" data-go="/nova">+ Nova vistoria</button>
               <button class="btn btn-outline btn-block" data-go="/demandas">📋 ${podeGerenciarDemanda() ? 'Demandar vistoria (trabalho de mesa)' : 'Minhas demandas'}</button>
               <div class="admin-grid">
                 <button class="card hub-tile" data-go="/corretivas">🔁<span>Corretivas</span></button>
               </div>`
            : ''
        }
        ${
          (() => {
            const tiles = [];
            if (Auth.pode('ver_todos') || Auth.pode('ver_departamento'))
              tiles.push(`<button class="card hub-tile" data-go="/todas">🗂️<span>Todas as vistorias</span></button>`);
            if (Auth.pode('gerenciar_usuarios')) {
              tiles.push(`<button class="card hub-tile" data-go="/usuarios">👥<span>Usuários</span></button>`);
              tiles.push(`<button class="card hub-tile" data-go="/departamentos">🏢<span>Departamentos</span></button>`);
            } else if (Auth.pode('gestor_departamento') && u.departamentoId) {
              tiles.push(`<button class="card hub-tile" data-go="/departamento/${u.departamentoId}">🏢<span>Meu departamento</span></button>`);
            }
            if (Auth.ehPlataforma() || Auth.ehAdmin())
              tiles.push(`<button class="card hub-tile" data-go="/empresas">🏭<span>Criar empresa</span></button>`);
            return tiles.length ? `<div class="admin-grid">${tiles.join('')}</div>` : '';
          })()
        }
        <h2 class="section-title">${gestorVer ? 'Vistorias (minhas e da equipe)' : 'Minhas vistorias'}</h2>
        ${lista.length > 4 ? barraBusca('busca-home', 'Buscar por imóvel, cliente, código...', [{ label: 'Em andamento', valor: 'em_andamento' }, { label: 'Finalizado', valor: 'finalizada' }, { label: 'Assinado', valor: 'assinada' }, { label: 'Aprovado', valor: 'aprovada' }]) : ''}
        ${lista.length ? cards : '<p class="muted center">Nenhuma vistoria ainda. Crie a primeira.</p>'}
        <button class="btn btn-outline btn-block" id="btn-sync-tudo" style="margin-top:10px">🔄 Sincronizar tudo (celular ↔ computador)</button>
        <div class="home-actions">
          <button class="btn btn-ghost" data-go="/locais">📍 Locais</button>
          <button class="btn btn-ghost" data-go="/config">⚙️ Configurações</button>
        </div>
      </main>
      <footer class="rodape muted center">Salvo no aparelho e sincronizado na nuvem · ${esc(APP_VERSION)}</footer>`;

    bindGo();
    bindBack();
    wireBusca('busca-home', '.vist-card');
    const bs = document.getElementById('btn-sync');
    if (bs)
      bs.onclick = async () => {
        bs.disabled = true;
        bs.textContent = 'Sincronizando...';
        const r = await Sync.sincronizarPendentes();
        toast(r && r.restantes ? 'Ainda há pendências — verifique a conexão' : 'Tudo sincronizado ✓');
        telaHome();
      };
    const bst = document.getElementById('btn-sync-tudo');
    if (bst) bst.onclick = () => sincronizarTudo();
    document.getElementById('btn-sair').onclick = async () => {
      if (!(await confirmar('Deseja sair da sua conta?', { titulo: 'Sair', okLabel: 'Sair', perigo: true }))) return;
      await Auth.sair();
      location.hash = '';
      telaLogin();
    };
    // Acesso OCULTO ao painel de empresas (só dono da plataforma): segurar a
    // marca "VS INSPECTA" por ~1s. Sem botão visível — seguro em apresentações.
    if (Auth.ehPlataforma()) ativarAcessoOcultoPlataforma();
  }

  // Sincronização completa sob demanda (nos dois sentidos, via nuvem):
  // 1) ENVIA as vistorias pendentes deste aparelho; 2) BAIXA da nuvem as que
  // estão mais novas ou que ainda não existem aqui (ex.: feitas no outro aparelho).
  async function sincronizarTudo() {
    if (!navigator.onLine) return toast('Sem conexão — conecte à internet para sincronizar');
    const bst = document.getElementById('btn-sync-tudo');
    const rotulo = bst ? bst.textContent : '';
    if (bst) { bst.disabled = true; bst.textContent = '🔄 Sincronizando...'; }
    let enviadas = 0, baixadas = 0;
    try {
      const antes = Sync.temPendentes();
      const r = await Sync.sincronizarPendentes();
      enviadas = Math.max(0, antes - ((r && r.restantes) || 0));
    } catch (e) {}
    try {
      const verTodos = Auth.pode('ver_todos') || Auth.pode('ver_departamento');
      const nuvem = (verTodos ? await Sync.listarTodas(escopoEmpresaId()) : await Sync.listarMinhas()) || [];
      const locais = {}; try { (await DB.listar()).forEach((v) => (locais[v.id] = v)); } catch (e) {}
      let i = 0;
      for (const n of nuvem) {
        i++;
        const loc = locais[n.id];
        const tN = Date.parse(n.atualizado_em || '') || 0;
        const tL = loc ? (Date.parse(loc.atualizadoEm || '') || 0) : -1;
        if (!loc || tN > tL) { // falta aqui ou a nuvem está mais nova
          if (bst) bst.textContent = '🔄 Baixando ' + i + '/' + nuvem.length + '...';
          try { const full = await Sync.obter(n.id); if (full) { full._cloudAt = n.atualizado_em; await DB.salvar(full); baixadas++; } } catch (e) {}
        }
      }
    } catch (e) {}
    if (bst) { bst.disabled = false; bst.textContent = rotulo || '🔄 Sincronizar tudo (celular ↔ computador)'; }
    toast('Sincronizado ✓' + (enviadas ? ' · ' + enviadas + ' enviada(s)' : '') + (baixadas ? ' · ' + baixadas + ' baixada(s)' : (!enviadas ? ' · tudo em dia' : '')));
    telaHome();
  }

  function ativarAcessoOcultoPlataforma() {
    const alvo = root().querySelector('.topbar-user .marca');
    if (!alvo) return;
    alvo.style.cursor = 'default';
    alvo.style.userSelect = 'none';
    alvo.style.webkitUserSelect = 'none';
    let timer = null;
    const abrir = () => { limpar(); nav('/empresas'); };
    const limpar = () => { if (timer) { clearTimeout(timer); timer = null; } };
    const segurar = (e) => { limpar(); timer = setTimeout(abrir, 900); };
    alvo.addEventListener('pointerdown', segurar);
    alvo.addEventListener('pointerup', limpar);
    alvo.addEventListener('pointerleave', limpar);
    alvo.addEventListener('pointercancel', limpar);
    // atalho no desktop: duplo clique também abre
    alvo.addEventListener('dblclick', abrir);
  }

  /* --------------------- FORM VISTORIA (cabeçalho) ---------------------- */
  function campo(id, label, valor, tipo = 'text', placeholder = '', attrs = '') {
    return `
      <label class="field">
        <span>${label}</span>
        <input id="${id}" type="${tipo}" value="${esc(valor)}" placeholder="${esc(placeholder)}" ${attrs}>
      </label>`;
  }
  // Unidade da leitura por tipo de medidor (P4 da revisão).
  const unidadeMedidor = (tipo) => (tipo === 'energia' ? 'kWh' : (tipo === 'agua' || tipo === 'gas') ? 'm³' : '');

  // Máscara de documento — CPF (até 11 dígitos) ou CNPJ (12+). Reunião 29/09.
  function fmtDocBR(v) {
    const d = (v || '').replace(/\D/g, '').slice(0, 14);
    if (d.length <= 11) {
      if (d.length > 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
      if (d.length > 6) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
      if (d.length > 3) return `${d.slice(0, 3)}.${d.slice(3)}`;
      return d;
    }
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  }
  function ligarMascaraDoc(scope) {
    (scope || document).querySelectorAll('[data-doc]').forEach((el) => {
      el.oninput = () => { el.value = fmtDocBR(el.value); };
      if (el.value) el.value = fmtDocBR(el.value);
    });
  }
  // Cola/arrasta imagem num alvo → chama onArquivos(FileList-like). Reunião 29/09.
  function ligarColarArrastar(el, onArquivos) {
    if (!el) return;
    const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
    ['dragenter', 'dragover'].forEach((ev) => el.addEventListener(ev, (e) => { stop(e); el.classList.add('drop-ativo'); }));
    ['dragleave', 'dragend'].forEach((ev) => el.addEventListener(ev, (e) => { stop(e); el.classList.remove('drop-ativo'); }));
    el.addEventListener('drop', (e) => {
      stop(e); el.classList.remove('drop-ativo');
      const fs = (e.dataTransfer && e.dataTransfer.files) || [];
      if (fs.length) onArquivos(fs);
    });
    el.addEventListener('paste', (e) => {
      const items = (e.clipboardData && e.clipboardData.files) || [];
      if (items.length) { stop(e); onArquivos(items); }
    });
  }

  async function telaFormVistoria(v) {
    const editando = !!v;
    v = v || {};
    const locais = await ensureLocais();
    let localPadrao = '';
    try { localPadrao = localStorage.getItem('vs_local_padrao') || ''; } catch (e) {}
    const localAtual = v.localId || localPadrao || (locais[0] && locais[0].id) || '';
    const localObj = locais.find((l) => l.id === localAtual) || {};
    // Novas vistorias vêm com os dados do local selecionado pré-preenchidos.
    const empVal = editando ? v.empreendimento : (v.empreendimento || localObj.nome || PADRAO_VS.empreendimento);
    const locVal = editando ? v.localizacao : (v.localizacao || localObj.endereco || PADRAO_VS.localizacao);
    const tipoImovelVal = editando ? v.tipoImovel : (v.tipoImovel || localObj.tipoImovel || PADRAO_VS.tipoImovel);
    const tipoAtual = v.tipoVistoria || TIPOS_VISTORIA[0].v;
    root().innerHTML = `
      ${barra(editando ? 'Editar cabeçalho' : 'Nova vistoria', editando ? `/v/${v.id}` : '/')}
      <main class="container">
        <label class="field">
          <span>Local (define planta e mapa do relatório)</span>
          <select id="f-local">
            ${locais
              .map((l) => `<option value="${l.id}" ${l.id === localAtual ? 'selected' : ''}>${esc(l.nome)}</option>`)
              .join('')}
          </select>
        </label>
        <button class="btn btn-ghost btn-sm btn-block" id="f-gerenciar-locais" style="margin:-6px 0 14px">⚙️ Gerenciar locais (adicionar G3, G2…)</button>

        <label class="field">
          <span>Tipo de vistoria</span>
          <select id="f-tipovist">
            ${TIPOS_VISTORIA.map(
              (t) => `<option value="${t.v}" ${t.v === tipoAtual ? 'selected' : ''}>${esc(t.label)}</option>`
            ).join('')}
          </select>
        </label>
        <label class="field">
          <span>Movimento</span>
          <select id="f-mov">
            ${[['', '— não se aplica —'], ['entrada', 'Entrada'], ['saida', 'Saída']]
              .map(([mv, lb]) => `<option value="${mv}" ${(v.movimento || '') === mv ? 'selected' : ''}>${esc(lb)}</option>`)
              .join('')}
          </select>
        </label>
        ${campo('f-emp', 'Empreendimento', empVal, 'text', 'Ex.: Swift | G3')}
        ${campo('f-loc', 'Localização / endereço', locVal)}
        ${campo('f-tipo', 'Tipo do imóvel', tipoImovelVal, 'text', 'Ex.: Logístico')}
        <div class="row">
          ${campo('f-ini', 'Período - início', v.periodoInicio, 'date')}
          ${campo('f-fim', 'Período - fim', v.periodoFim, 'date')}
        </div>
        <p class="muted" style="margin:-4px 0 12px">O mês/ano de referência é preenchido automaticamente pela data de início.</p>
        ${campo('f-vist', 'Vistoriador', editando ? v.vistoriador : (v.vistoriador || (Auth.atual() && Auth.atual().nome) || ''))}
        ${campo('f-cli', 'Cliente / locatário', v.cliente, 'text', 'Ex.: Swift (JBS)')}
        <button class="btn btn-primary btn-block btn-lg" id="f-salvar">
          ${editando ? 'Salvar alterações' : 'Criar e iniciar vistoria'}
        </button>
      </main>`;
    bindBack();

    const locSel = document.getElementById('f-local');
    locSel.onchange = () => {
      const l = locais.find((x) => x.id === locSel.value);
      if (!l) return;
      document.getElementById('f-emp').value = l.nome || '';
      document.getElementById('f-loc').value = l.endereco || '';
      if (l.tipoImovel) document.getElementById('f-tipo').value = l.tipoImovel;
    };
    document.getElementById('f-gerenciar-locais').onclick = () => nav('/locais');

    document.getElementById('f-salvar').onclick = async () => {
      const get = (id) => document.getElementById(id).value.trim();
      const emp = get('f-emp');
      if (!emp) return toast('Informe o empreendimento');
      const ini = get('f-ini');
      const fim = get('f-fim');
      const ref = mesAnoDe(ini) || mesAnoDe(fim);
      const tipoVistoria = document.getElementById('f-tipovist').value;
      const movimento = document.getElementById('f-mov').value;
      const localId = locSel.value || null;
      if (editando) {
        Object.assign(atual, {
          localId,
          tipoVistoria,
          movimento,
          empreendimento: emp,
          localizacao: get('f-loc'),
          tipoImovel: get('f-tipo'),
          periodoInicio: ini,
          periodoFim: fim,
          vistoriador: get('f-vist'),
          cliente: get('f-cli'),
          mesAnoRef: ref,
        });
        await persistir();
        toast('Cabeçalho atualizado');
        return nav('/v/' + atual.id);
      }
      const nova = {
        id: uid(),
        empresaId: empresaAlvoId(),
        localId,
        tipoVistoria,
        movimento,
        empreendimento: emp,
        localizacao: get('f-loc'),
        tipoImovel: get('f-tipo'),
        periodoInicio: ini,
        periodoFim: fim,
        vistoriador: get('f-vist'),
        cliente: get('f-cli'),
        mesAnoRef: ref,
        status: 'em_andamento',
        itens: [],
        consideracoesFinais: '',
        assinaturas: { responsavel: null, locador: null, vistoriador: null },
        subareasCustom: {},
        criadoEm: new Date().toISOString(),
      };
      await DB.salvar(nova);
      atual = nova;
      toast('Vistoria criada');
      nav('/v/' + nova.id + '/item');
    };
  }

  /* ------------------------------ LOCAIS -------------------------------- */
  async function telaLocais() {
    const locais = await ensureLocais();
    const cards = locais
      .map((l) => {
        const temPlanta = l.planta || l.padrao;
        const temMapa = l.mapa || l.padrao;
        return `
        <div class="card vist-card">
          <div class="vist-card-top">
            <strong>${esc(l.nome)}</strong>
            ${l.padrao ? '<span class="badge badge-ok">Padrão</span>' : ''}
          </div>
          <div class="muted">${esc(l.endereco || '')}</div>
          <div class="vist-card-stats">
            <span>${temPlanta ? '🗺️ planta' : '— sem planta'}</span>
            <span>${temMapa ? '📍 mapa' : '— sem mapa'}</span>
          </div>
          <div class="hub-actions" style="margin-top:8px">
            <button class="btn btn-ghost btn-sm" data-go="/local/${l.id}">Editar</button>
            ${l.padrao ? '' : `<button class="btn btn-danger-ghost btn-sm" data-del-local="${l.id}">Excluir</button>`}
          </div>
        </div>`;
      })
      .join('');
    root().innerHTML = `
      ${barra('Locais', '/vistorias')}
      <main class="container">
        <p class="muted">Cada local define a planta e o mapa que aparecem no relatório. Adicione G3, G2, G1 e outros conforme necessário.</p>
        <button class="btn btn-primary btn-block btn-lg" data-go="/local">+ Novo local</button>
        ${cards}
      </main>`;
    bindGo();
    bindBack();
    root()
      .querySelectorAll('[data-del-local]')
      .forEach((b) => {
        b.onclick = async () => {
          if (!(await confirmar('Excluir este local?', { titulo: 'Excluir local', okLabel: 'Excluir', perigo: true }))) return;
          await DB.excluirLocal(b.dataset.delLocal);
          toast('Local excluído');
          router();
        };
      });
  }

  async function telaLocalForm(id) {
    const l = id ? (await DB.obterLocal(id)) || {} : {};
    const editando = !!id;
    let plantaData = l.planta || null;
    let mapaData = l.mapa || null;
    const previa = (data, padrao) =>
      data
        ? `<div class="sign-prev"><img src="${data}" style="max-height:120px"></div>`
        : padrao
        ? '<p class="muted">Usando a imagem padrão embutida.</p>'
        : '<p class="muted">Nenhuma imagem selecionada.</p>';

    root().innerHTML = `
      ${barra(editando ? 'Editar local' : 'Novo local', '/locais')}
      <main class="container">
        ${campo('l-nome', 'Nome do local', l.nome, 'text', 'Ex.: Centro Logístico VSA — G3')}
        ${campo('l-end', 'Endereço', l.endereco, 'text', 'Ex.: SP-330, s/nº - São Simão/SP')}
        ${campo('l-tipo', 'Tipo do imóvel', l.tipoImovel || 'Logístico', 'text', 'Ex.: Logístico')}

        <span class="field-label">Planta baixa</span>
        <div id="l-planta-prev">${previa(plantaData, l.padrao)}</div>
        <label class="btn btn-ghost btn-block">📄 Selecionar planta
          <input type="file" id="l-planta" accept="image/*" hidden>
        </label>

        <span class="field-label" style="margin-top:10px">Mapa</span>
        <div id="l-mapa-prev">${previa(mapaData, l.padrao)}</div>
        <label class="btn btn-ghost btn-block">📍 Selecionar mapa
          <input type="file" id="l-mapa" accept="image/*" hidden>
        </label>

        <button class="btn btn-primary btn-block btn-lg" id="l-salvar" style="margin-top:16px">
          ${editando ? 'Salvar local' : 'Criar local'}
        </button>
      </main>`;
    bindBack();

    async function carregarImg(inputId, previewId, setter) {
      const inp = document.getElementById(inputId);
      inp.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        toast('Processando imagem...');
        try {
          const data = await ImageUtil.comprimir(file, 1800, 0.82);
          setter(data);
          document.getElementById(previewId).innerHTML =
            `<div class="sign-prev"><img src="${data}" style="max-height:120px"></div>`;
        } catch (err) {
          toast('Erro ao processar imagem');
        }
        e.target.value = '';
      };
    }
    carregarImg('l-planta', 'l-planta-prev', (d) => (plantaData = d));
    carregarImg('l-mapa', 'l-mapa-prev', (d) => (mapaData = d));

    document.getElementById('l-salvar').onclick = async () => {
      const nome = document.getElementById('l-nome').value.trim();
      if (!nome) return toast('Informe o nome do local');
      const local = {
        id: l.id || uid(),
        nome,
        endereco: document.getElementById('l-end').value.trim(),
        tipoImovel: document.getElementById('l-tipo').value.trim(),
        planta: plantaData,
        mapa: mapaData,
        padrao: !!l.padrao,
      };
      await DB.salvarLocal(local);
      toast('Local salvo');
      nav('/locais');
    };
  }

  /* -------------------------------- HUB --------------------------------- */
  function telaHub() {
    const st = estatisticas(atual);
    const finalizada = atual.status === 'finalizada';
    const eu = (Auth.atual() || {}).id;
    const jaAprovei = (atual.aprovacoes || []).some((a) => a.por === eu);
    root().innerHTML = `
      ${barra(atual.empreendimento, '/vistorias')}
      <main class="container">
        <div class="hub-head">
          <div class="muted">${atual.codigo ? '<span class="vist-id">ID: ' + esc(atual.codigo) + '</span> ' : ''}${esc(atual.cliente || '')} · Ref. ${esc(atual.mesAnoRef || '')}</div>
          <span class="badge ${finalizada ? 'badge-ok' : 'badge-prog'}">
            ${finalizada ? 'Finalizada' : 'Em andamento'}</span>
        </div>
        ${(atual.aprovacoes || []).length ? `<div class="aprovado-box">✔ Documento aprovado por ${esc((atual.aprovacoes || []).map((a) => a.nome).join(', '))}</div>` : ''}

        <div class="resumo-mini">
          <div><b>${st.total}</b><span>itens</span></div>
          <div class="crit"><b>${st.risco.Critico}</b><span>críticos</span></div>
          <div><b>${st.naoConforme}</b><span>não conf.</span></div>
          <div><b>${st.conforme}</b><span>conformes</span></div>
        </div>

        ${
          atual.demanda && atual.demanda.checklist && atual.demanda.checklist.length
            ? `<div class="card"><b>📋 Checklist da demanda</b><ul style="margin:6px 0 0 18px;padding:0">${atual.demanda.checklist.map((c) => `<li style="margin:2px 0">${esc(c)}</li>`).join('')}</ul></div>`
            : ''
        }
        <button class="btn btn-primary btn-block btn-xl" data-go="/v/${atual.id}/item">
          + Registrar item
        </button>

        <div class="hub-grid">
          <button class="card hub-tile" data-go="/v/${atual.id}/itens">📋<span>Itens (${st.total})</span></button>
          <button class="card hub-tile" data-go="/v/${atual.id}/dashboard">📊<span>Resumo</span></button>
          <button class="card hub-tile" data-go="/v/${atual.id}/consideracoes">📝<span>Considerações</span></button>
          <button class="card hub-tile" data-go="/v/${atual.id}/assinaturas">✍️<span>Assinaturas</span></button>
          <button class="card hub-tile" data-go="/v/${atual.id}/historico">📅<span>Histórico</span></button>
          <button class="card hub-tile" data-go="/v/${atual.id}/cabecalho">⚙️<span>Cabeçalho</span></button>
          ${Auth.pode('finalizar_exportar') ? `<button class="card hub-tile" id="tile-pdf">📄<span>Gerar PDF</span></button>` : ''}
          ${(Auth.pode('abrir_os') || Auth.pode('gerir_os')) && st.naoConforme ? `<button class="card hub-tile" id="tile-gerar-os">🧰<span>Gerar OS (${st.naoConforme})</span></button>` : ''}
        </div>

        <div class="hub-actions">
          ${finalizada && st.naoConforme && Auth.pode('demandar_corretiva') ? `<button class="btn btn-ok" id="btn-demandar-corr">📤 Demandar corretiva</button>` : ''}
          ${Auth.pode('finalizar_exportar') ? `<button class="btn btn-ghost" id="btn-excel">📊 Cronograma (Excel)</button>` : ''}
          ${Auth.pode('finalizar_exportar') ? `<button class="btn btn-ghost" id="btn-finalizar">${finalizada ? 'Reabrir vistoria' : 'Finalizar vistoria'}</button>` : ''}
          ${finalizada && Auth.pode('aprovar') ? `<button class="btn btn-ok" id="btn-aprovar">${jaAprovei ? 'Retirar aprovação' : 'Aprovar documento'}</button>` : ''}
          <button class="btn btn-danger-ghost" id="btn-excluir">Excluir</button>
        </div>
      </main>`;
    bindGo();
    bindBack();
    const btnAprovar = document.getElementById('btn-aprovar');
    if (btnAprovar) btnAprovar.onclick = async () => {
      const u = Auth.atual() || {};
      atual.aprovacoes = atual.aprovacoes || [];
      if (jaAprovei) {
        if (!(await confirmar('Retirar sua aprovação deste documento?', { titulo: 'Retirar aprovação', okLabel: 'Retirar' }))) return;
        atual.aprovacoes = atual.aprovacoes.filter((a) => a.por !== u.id);
      } else {
        if (!(await confirmar('Aprovar este documento oficialmente?\n\nSeu nome e a data ficarão registrados.', { titulo: 'Aprovar documento', okLabel: 'Aprovar' }))) return;
        atual.aprovacoes.push({ por: u.id, nome: u.nome || u.email || 'Aprovador', em: new Date().toISOString() });
      }
      await persistir();
      router();
    };
    const tilePdf = document.getElementById('tile-pdf');
    if (tilePdf) tilePdf.onclick = () => gerarPDF();
    const tileGos = document.getElementById('tile-gerar-os');
    if (tileGos) tileGos.onclick = () => gerarOSDaVistoria(atual);
    const btnDemCorr = document.getElementById('btn-demandar-corr');
    if (btnDemCorr) btnDemCorr.onclick = () => demandarCorretiva(atual);
    const btnExcel = document.getElementById('btn-excel');
    if (btnExcel) btnExcel.onclick = () => exportarExcel(atual);
    const btnFinalizar = document.getElementById('btn-finalizar');
    if (btnFinalizar)
      btnFinalizar.onclick = async () => {
        atual.status = finalizada ? 'em_andamento' : 'finalizada';
        await persistir();
        // se veio de uma demanda, marca a demanda como concluída ao finalizar
        if (!finalizada && atual.demanda && atual.demanda.id) {
          try { await Auth.client().from('demandas').update({ status: 'concluida' }).eq('id', atual.demanda.id); } catch (e) {}
        }
        router();
      };
    document.getElementById('btn-excluir').onclick = async () => {
      if (!(await confirmar('Excluir esta vistoria definitivamente?', { titulo: 'Excluir vistoria', okLabel: 'Excluir', perigo: true }))) return;
      const r = await Sync.excluirNuvem(atual.id);
      if (r && r.ok === false && r.erro) return toast('Não foi possível excluir na nuvem (sem permissão?).');
      await DB.excluir(atual.id);
      atual = null;
      nav('/vistorias');
    };
  }

  /* -------------------------- CORRETIVAS ------------------------------- */
  const CORR_LABEL = { corrigido: 'Corrigido', parcial: 'Parcial', nao: 'Não corrigido' };
  const CORR_COR = { corrigido: '#16a34a', parcial: '#d97706', nao: '#dc2626' };
  const temNaoConf = (v) => (v.itens || []).some((i) => i.situacao !== 'Conforme');
  // Status do item derivado dos status por foto/grupo (para hub/resumo/PDF).
  function statusCorretiva(it) {
    const gs = it.gruposAntes || [];
    if (!gs.length) return null;
    if (gs.some((g) => !g.statusDepois)) return null; // ainda pendente
    if (gs.every((g) => g.statusDepois === 'corrigido')) return 'corrigido';
    if (gs.every((g) => g.statusDepois === 'nao')) return 'nao';
    return 'parcial';
  }

  // Painel: vistorias concluídas com não conformidades → fazer/abrir corretiva.
  async function telaCorretivas() {
    root().innerHTML = `${barra('Corretivas', '/vistorias')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    let todas = [];
    try { todas = await DB.listar(); } catch (e) {}
    // NUVEM (LEVE, só metadados — sem baixar fotos): lista as corretivas da
    // empresa para aparecerem em qualquer aparelho, sem puxar megabytes.
    let corrNuvem = [];
    try { if (navigator.onLine) corrNuvem = await Sync.listarCorretivasEmpresa(escopoEmpresaId()); } catch (e) {}

    // Demandas de corretiva (direcionadas a um depto; gestor encaminha a um executor; aceite/recusa).
    let demCorr = [];
    let perfisC = [];
    try {
      if (navigator.onLine) {
        const { data } = await Auth.client().from('demandas').select('*').eq('tipo', 'corretiva').order('criado_em', { ascending: false });
        demCorr = data || [];
        if (demCorr.length) {
          let qp = Auth.client().from('perfis').select('id,nome,email,departamento_id').order('nome');
          const esc2 = escopoEmpresaId(); if (esc2) qp = qp.eq('empresa_id', esc2);
          const { data: pp } = await qp; perfisC = pp || [];
        }
      }
    } catch (e) {}

    // Corretivas = nuvem (leve) + locais, deduplicadas por id.
    const corrById = {};
    corrNuvem.forEach((c) => { corrById[c.id] = { id: c.id, codigo: c.codigo || null, empreendimento: c.empreendimento, cliente: c.cliente, mesAnoRef: c.mes_ano_ref, status: c.status, origem: c.origem || null, local: null }; });
    todas.filter((v) => v.ehCorretiva).forEach((v) => { corrById[v.id] = { id: v.id, codigo: v.codigo || (corrById[v.id] && corrById[v.id].codigo) || null, empreendimento: v.empreendimento, cliente: v.cliente, mesAnoRef: v.mesAnoRef, status: v.status, origem: v.origemId || null, local: v }; });
    // Dedupe por origem: uma corretiva por vistoria de origem — some a cópia
    // vazia criada por engano com "Fazer corretiva". Prefere a da NUVEM
    // (autoritativa, com as fotos) quando há duas para a mesma origem.
    const porOrigem = {};
    const semOrigem = [];
    Object.values(corrById).forEach((c) => {
      if (!c.origem) { semOrigem.push(c); return; }
      const cur = porOrigem[c.origem];
      if (!cur) { porOrigem[c.origem] = c; return; }
      if (cur.local && !c.local) porOrigem[c.origem] = c; // nuvem vence a local
    });
    const corretivas = [...Object.values(porOrigem), ...semOrigem]
      .sort((a, b) => (b.mesAnoRef || '').localeCompare(a.mesAnoRef || ''));

    const cardCorr = (c) => {
      let prog = '';
      if (c.local && Array.isArray(c.local.itens)) {
        const tot = c.local.itens.length;
        const ok = c.local.itens.filter((i) => statusCorretiva(i) === 'corrigido').length;
        prog = `<div class="muted">${ok}/${tot} corrigidos</div>`;
      }
      const badge = c.status === 'finalizada' ? '<span class="badge badge-ok">Finalizada</span>' : '<span class="badge badge-prog">Em andamento</span>';
      return `
      <div class="card user-row">
        <div class="ur-info"><b>${esc(c.empreendimento || 'Corretiva')}</b>
          <div class="muted">${c.codigo ? '<span class="vist-id">ID: ' + esc(c.codigo) + '</span> ' : ''}${esc(c.cliente || '')}${c.mesAnoRef ? ' · Ref. ' + esc(c.mesAnoRef) : ''}</div>
          ${prog}
        </div>
        <div class="ur-acoes">${badge} <button class="btn btn-primary btn-sm" data-abrir="${esc(c.id)}">Abrir ›</button></div>
      </div>`;
    };
    const filtrarCorr = (termo) => {
      const t = (termo || '').trim().toLowerCase();
      if (!t) return corretivas;
      return corretivas.filter((c) => [c.codigo, c.empreendimento, c.cliente, c.mesAnoRef].filter(Boolean).join(' ').toLowerCase().includes(t));
    };

    // Fazer nova: vistorias finalizadas com NC (locais) que ainda não têm corretiva.
    const origensComCorr = new Set(corretivas.map((c) => c.origem).filter(Boolean));
    const origens = todas
      .filter((v) => !v.ehCorretiva && v.status === 'finalizada' && temNaoConf(v) && !origensComCorr.has(v.id))
      .sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || ''));
    const cardsNova = origens.map((v) => {
      const nc = v.itens.filter((i) => i.situacao !== 'Conforme').length;
      return `
      <div class="card user-row">
        <div class="ur-info"><b>${esc(v.empreendimento || '—')}</b>
          <div class="muted">${esc(v.cliente || '')} · Ref. ${esc(v.mesAnoRef || '')} · ${nc} não conf.</div>
        </div>
        <div class="ur-acoes"><button class="btn btn-ghost btn-sm" data-nova="${v.id}">Fazer corretiva</button></div>
      </div>`;
    }).join('');

    // Demandas de corretiva — cadeia: quem demanda → gestor do depto → executor.
    const meuC = Auth.atual() || {};
    const fmtDt = (s) => (s ? fmtData(s) : '');
    const areaLabel = (d) => (d.sistema ? ((typeof SISTEMAS !== 'undefined' && SISTEMAS[d.sistema] && SISTEMAS[d.sistema].label) || d.sistema) : 'Todas as áreas');
    const nomeC = (id) => { const p = perfisC.find((x) => x.id === id); return p ? (p.nome || p.email || '') : ''; };
    // Triagem do gestor: pendentes do depto, ainda SEM executor (e que não fui eu que demandei).
    const triagem = demCorr.filter((d) => d.status === 'pendente' && !d.atribuido_a && d.criado_por !== meuC.id);
    // Para EU executar: pendentes atribuídas a mim.
    const paraExecutar = demCorr.filter((d) => d.status === 'pendente' && d.atribuido_a === meuC.id);
    // Encaminhadas por mim / do meu depto, aguardando o executor (só leitura).
    const aguardando = demCorr.filter((d) => d.status === 'pendente' && d.atribuido_a && d.atribuido_a !== meuC.id && d.criado_por !== meuC.id);
    const minhasEnviadas = demCorr.filter((d) => d.criado_por === meuC.id);

    const linhaMeta = (d) => `🗂️ ${esc(areaLabel(d))}${d.cliente ? ' · ' + esc(d.cliente) : ''}${d.localizacao ? ' · ' + esc(d.localizacao) : ''}${d.prazo ? ' · prazo ' + fmtDt(d.prazo) : ''}`;
    // Card da triagem (gestor): encaminhar a um executor, aceitar (fazer eu) ou recusar.
    const cardTriagem = (d) => `
      <div class="card">
        <div class="vist-card-top"><strong>${esc(d.empreendimento || d.cliente || 'Corretiva')}</strong><span class="tag" style="--c:#2563eb">Pendente</span></div>
        <div class="muted">${linhaMeta(d)}</div>
        ${d.observacao ? `<div class="muted" style="margin-top:4px">${esc(d.observacao)}</div>` : ''}
        <div class="ur-acoes" style="margin-top:8px">
          <button class="btn btn-primary btn-sm" data-encam="${d.id}">Encaminhar a executor</button>
          <button class="btn btn-ok btn-sm" data-aceita="${d.id}">Aceitar (fazer eu)</button>
          <button class="btn btn-danger-ghost btn-sm" data-recusa="${d.id}">Recusar</button>
        </div>
      </div>`;
    // Card do executor: aceitar (cria a corretiva) ou recusar.
    const cardExecutar = (d) => `
      <div class="card">
        <div class="vist-card-top"><strong>${esc(d.empreendimento || d.cliente || 'Corretiva')}</strong><span class="tag" style="--c:#d97706">Para você</span></div>
        <div class="muted">${linhaMeta(d)}</div>
        ${d.observacao ? `<div class="muted" style="margin-top:4px">${esc(d.observacao)}</div>` : ''}
        <div class="ur-acoes" style="margin-top:8px">
          <button class="btn btn-ok btn-sm" data-aceita="${d.id}">Aceitar e fazer</button>
          <button class="btn btn-danger-ghost btn-sm" data-recusa="${d.id}">Recusar</button>
        </div>
      </div>`;
    const cardAguardando = (d) => `
      <div class="card">
        <div class="vist-card-top"><strong>${esc(d.empreendimento || d.cliente || 'Corretiva')}</strong><span class="tag" style="--c:#6b7280">Aguardando executor</span></div>
        <div class="muted">${linhaMeta(d)}${d.atribuido_a ? ' · 👷 ' + esc(nomeC(d.atribuido_a)) : ''}</div>
      </div>`;
    const stTag = (d) => (d.status === 'aceita' ? '<span class="tag" style="--c:#16a34a">Aceita</span>' : d.status === 'recusada' ? '<span class="tag" style="--c:#dc2626">Recusada</span>' : d.atribuido_a ? '<span class="tag" style="--c:#d97706">Com executor</span>' : '<span class="tag" style="--c:#2563eb">Pendente</span>');
    const cardEnviada = (d) => `
      <div class="card">
        <div class="vist-card-top"><strong>${esc(d.empreendimento || d.cliente || 'Corretiva')}</strong>${stTag(d)}</div>
        <div class="muted">${linhaMeta(d)}${d.atribuido_a ? ' · 👷 ' + esc(nomeC(d.atribuido_a)) : ''}</div>
        ${d.status === 'recusada' && d.motivo ? `<div class="muted" style="margin-top:4px;color:#dc2626">✖ Motivo: ${esc(d.motivo)}</div>` : ''}
        ${d.status === 'aceita' && d.vistoria_id ? `<div class="ur-acoes" style="margin-top:8px"><button class="btn btn-ghost btn-sm" data-abrir="${esc(d.vistoria_id)}">Abrir corretiva</button></div>` : ''}
      </div>`;

    root().querySelector('main').innerHTML = `
      ${triagem.length ? `<h3 class="section-title">📥 Direcionadas a você (${triagem.length})</h3>${triagem.map(cardTriagem).join('')}` : ''}
      ${paraExecutar.length ? `<h3 class="section-title">👷 Para você fazer (${paraExecutar.length})</h3>${paraExecutar.map(cardExecutar).join('')}` : ''}
      ${aguardando.length ? `<h3 class="section-title">⏳ Aguardando executor (${aguardando.length})</h3>${aguardando.map(cardAguardando).join('')}` : ''}
      ${minhasEnviadas.length ? `<h3 class="section-title">📤 Corretivas que você demandou (${minhasEnviadas.length})</h3>${minhasEnviadas.map(cardEnviada).join('')}` : ''}
      <p class="muted">Registre o que foi corrigido (antes × depois) nas não conformidades.</p>
      <h3 class="section-title">Corretivas (${corretivas.length})</h3>
      ${corretivas.length ? `<div class="busca-wrap"><input id="corr-busca" class="busca-input" type="search" placeholder="Buscar por ID, empreendimento ou cliente..." autocomplete="off"></div>` : ''}
      <div id="corr-lista">${corretivas.length ? corretivas.map(cardCorr).join('') : '<p class="muted center">Nenhuma corretiva ainda.</p>'}</div>
      ${origens.length ? `<h3 class="section-title">Fazer nova corretiva</h3>${cardsNova}` : ''}`;
    const buscaCorr = document.getElementById('corr-busca');
    const listaCorr = document.getElementById('corr-lista');
    const ligarAbrir = () => root().querySelectorAll('#corr-lista [data-abrir]').forEach((b) => (b.onclick = () => nav('/v/' + b.dataset.abrir)));
    if (buscaCorr && listaCorr) {
      buscaCorr.oninput = () => {
        const r = filtrarCorr(buscaCorr.value);
        listaCorr.innerHTML = r.length ? r.map(cardCorr).join('') : '<p class="muted center">Nenhuma corretiva encontrada.</p>';
        ligarAbrir();
      };
    }
    root().querySelectorAll('[data-nova]').forEach((b) => (b.onclick = () => fazerCorretiva(b.dataset.nova)));
    root().querySelectorAll('[data-abrir]').forEach((b) => (b.onclick = () => nav('/v/' + b.dataset.abrir)));
    root().querySelectorAll('[data-aceita]').forEach((b) => (b.onclick = () => aceitarDemandaCorretiva(demCorr.find((d) => d.id === b.dataset.aceita))));
    root().querySelectorAll('[data-recusa]').forEach((b) => (b.onclick = () => recusarDemandaCorretiva(demCorr.find((d) => d.id === b.dataset.recusa))));
    root().querySelectorAll('[data-encam]').forEach((b) => (b.onclick = () => encaminharDemandaCorretiva(demCorr.find((d) => d.id === b.dataset.encam), perfisC)));
  }

  async function fazerCorretiva(origemId) {
    const origem = await DB.obter(origemId);
    if (!origem) return toast('Vistoria de origem não encontrada');
    const hoje = new Date().toISOString().slice(0, 10);
    const itens = origem.itens
      .filter((i) => i.situacao !== 'Conforme')
      .map((it) => ({
        id: uid(),
        origemItemId: it.id,
        sistema: it.sistema,
        area: it.area,
        subarea: it.subarea,
        grauRisco: it.grauRisco,
        // cada entrada "antes" ganha o seu "depois" próprio (status/fotos/nota)
        gruposAntes: gruposDeItem(it).map((g) => ({
          ...g,
          statusDepois: null,
          fotosDepois: [],
          notaDepois: '',
        })),
      }));
    const nova = {
      id: uid(),
      ehCorretiva: true,
      origemId: origem.id,
      empresaId: origem.empresaId || empresaAlvoId(),
      empreendimento: origem.empreendimento,
      cliente: origem.cliente,
      localId: origem.localId,
      localizacao: origem.localizacao,
      tipoImovel: origem.tipoImovel,
      tipoVistoria: origem.tipoVistoria,
      movimento: origem.movimento,
      vistoriador: (Auth.atual() && Auth.atual().nome) || origem.vistoriador || '',
      periodoInicio: hoje,
      mesAnoRef: mesAnoDe(hoje),
      status: 'em_andamento',
      itens,
      consideracoesFinais: '',
      assinaturas: { responsavel: null, locador: null, vistoriador: null },
      subareasCustom: origem.subareasCustom || {},
      criadoEm: new Date().toISOString(),
    };
    await DB.salvar(nova);
    atual = nova;
    try { Sync.push(nova); } catch (e) {}
    toast('Corretiva criada');
    nav('/v/' + nova.id);
  }

  // Monta o objeto de corretiva a partir de uma vistoria de origem (só as NC).
  // extra.vistoriador define o responsável; extra.demandaId amarra à demanda.
  function montarCorretiva(origem, extra = {}) {
    const hoje = new Date().toISOString().slice(0, 10);
    const itens = (origem.itens || [])
      .filter((i) => i.situacao !== 'Conforme' && (!extra.sistema || i.sistema === extra.sistema))
      .map((it) => ({
        id: uid(), origemItemId: it.id, sistema: it.sistema, area: it.area, subarea: it.subarea, grauRisco: it.grauRisco,
        gruposAntes: gruposDeItem(it).map((g) => ({ ...g, statusDepois: null, fotosDepois: [], notaDepois: '' })),
      }));
    const sufArea = (extra.sistema && typeof SISTEMAS !== 'undefined' && SISTEMAS[extra.sistema]) ? ' · ' + SISTEMAS[extra.sistema].label : '';
    const nova = {
      id: uid(), ehCorretiva: true, origemId: origem.id,
      empresaId: origem.empresaId || empresaAlvoId(),
      empreendimento: (origem.empreendimento || '') + sufArea, cliente: origem.cliente, localId: origem.localId,
      localizacao: origem.localizacao, tipoImovel: origem.tipoImovel, tipoVistoria: origem.tipoVistoria, movimento: origem.movimento,
      vistoriador: extra.vistoriador || (Auth.atual() && Auth.atual().nome) || origem.vistoriador || '',
      periodoInicio: hoje, mesAnoRef: mesAnoDe(hoje), status: 'em_andamento', itens,
      consideracoesFinais: '', assinaturas: { responsavel: null, locador: null, vistoriador: null },
      subareasCustom: origem.subareasCustom || {}, criadoEm: new Date().toISOString(),
    };
    if (extra.demandaId) nova.demandaCorretivaId = extra.demandaId;
    if (extra.sistema) nova.sistemaCorretiva = extra.sistema;
    return nova;
  }

  // Da vistoria finalizada com NC: direciona a corretiva a um departamento
  // (pedido pendente que o gestor do depto aceita ou recusa). Flag 'demandar_corretiva'.
  async function demandarCorretiva(v) {
    if (!v || !v.id) return;
    let deptos = [];
    try {
      let q = Auth.client().from('departamentos').select('id,nome').order('nome');
      const emp = escopoEmpresaId(); if (emp) q = q.eq('empresa_id', emp);
      const { data } = await q; deptos = data || [];
    } catch (e) {}
    if (!deptos.length) return alerta('Nenhum departamento cadastrado para direcionar.', { titulo: 'Demandar corretiva' });
    // Áreas (sistemas) que têm não conformidade nesta vistoria.
    const ordem = (typeof ORDEM_SISTEMAS !== 'undefined' && ORDEM_SISTEMAS) || [];
    const labelSis = (s) => (typeof SISTEMAS !== 'undefined' && SISTEMAS[s] && SISTEMAS[s].label) || s;
    const sistemasNC = [...new Set((v.itens || []).filter((i) => i.situacao !== 'Conforme').map((i) => i.sistema).filter(Boolean))]
      .sort((a, b) => (ordem.indexOf(a) + 1 || 99) - (ordem.indexOf(b) + 1 || 99));
    const back = _abrirModal(`
      <h3 class="modal-titulo">Demandar corretiva</h3>
      <p class="modal-msg">Escolha a área a corrigir (vão só as não conformidades dela) e o departamento que recebe. O gestor aceita ou recusa.</p>
      <label class="field"><span>Área a corrigir</span>
        <select id="dc-area">
          <option value="">Todas as áreas (${(v.itens || []).filter((i) => i.situacao !== 'Conforme').length} NC)</option>
          ${sistemasNC.map((s) => {
            const n = (v.itens || []).filter((i) => i.situacao !== 'Conforme' && i.sistema === s).length;
            return `<option value="${esc(s)}">${esc(labelSis(s))} (${n} NC)</option>`;
          }).join('')}
        </select>
      </label>
      <label class="field"><span>Departamento</span>
        <select id="dc-dept">${deptos.map((d) => `<option value="${d.id}">${esc(d.nome)}</option>`).join('')}</select>
      </label>
      <label class="field"><span>Prazo (opcional)</span><input type="date" id="dc-prazo"></label>
      <label class="field"><span>Observação (opcional)</span><textarea id="dc-obs" rows="2" placeholder="O que priorizar, contexto..."></textarea></label>
      <p class="login-erro" id="dc-erro"></p>
      <div class="modal-acoes">
        <button class="btn btn-ghost" data-m="cancel">Cancelar</button>
        <button class="btn btn-primary" data-m="ok">Demandar</button>
      </div>`);
    back.querySelector('[data-m="cancel"]').onclick = () => _fecharModal(back);
    back.querySelector('[data-m="ok"]').onclick = async () => {
      const meu = Auth.atual() || {};
      const btn = back.querySelector('[data-m="ok"]'); btn.disabled = true;
      const reg = {
        empresa_id: escopoEmpresaId() || meu.empresaId || null,
        departamento_id: back.querySelector('#dc-dept').value || null,
        criado_por: meu.id, atribuido_a: null,
        tipo: 'corretiva', origem_vistoria_id: v.id,
        sistema: back.querySelector('#dc-area').value || null,
        empreendimento: v.empreendimento || null, cliente: v.cliente || null, localizacao: v.localizacao || null,
        prazo: back.querySelector('#dc-prazo').value || null,
        observacao: back.querySelector('#dc-obs').value.trim() || null,
        status: 'pendente',
      };
      try {
        const { error } = await Auth.client().from('demandas').insert(reg);
        if (error) throw error;
        _fecharModal(back);
        toast('Corretiva demandada ao departamento');
      } catch (e) {
        btn.disabled = false;
        back.querySelector('#dc-erro').textContent = 'Erro ao demandar (sem permissão?): ' + ((e && e.message) || '');
      }
    };
  }

  // Gestor do depto ACEITA: cria a corretiva (busca a origem local ou na nuvem) e abre.
  async function aceitarDemandaCorretiva(d) {
    if (!d || !d.origem_vistoria_id) return;
    const meu = Auth.atual() || {};
    let origem = null;
    try { origem = await DB.obter(d.origem_vistoria_id); } catch (e) {}
    if (!origem && navigator.onLine) { try { origem = await Sync.obter(d.origem_vistoria_id); } catch (e) {} }
    if (!origem) return toast('Não foi possível carregar a vistoria de origem.');
    const nova = montarCorretiva(origem, { vistoriador: meu.nome || meu.email || origem.vistoriador || '', demandaId: d.id, sistema: d.sistema || null });
    await DB.salvar(nova);
    try { Sync.push(nova); } catch (e) {}
    try {
      await Auth.client().from('demandas')
        .update({ status: 'aceita', vistoria_id: nova.id, respondido_por: meu.id, respondido_em: new Date().toISOString() })
        .eq('id', d.id);
    } catch (e) {}
    atual = nova;
    toast('Corretiva aceita e criada');
    nav('/v/' + nova.id);
  }

  // Gestor ENCAMINHA a corretiva a um executor (pessoa) do departamento.
  // Mantém status 'pendente', agora com atribuido_a = executor (ele aceita/recusa).
  async function encaminharDemandaCorretiva(d, perfis) {
    if (!d) return;
    let lista = (perfis || []).filter((p) => !d.departamento_id || p.departamento_id === d.departamento_id);
    if (!lista.length) lista = perfis || []; // sem ninguém no depto: mostra a empresa toda
    if (!lista.length) return toast('Nenhum usuário disponível para encaminhar.');
    const back = _abrirModal(`
      <h3 class="modal-titulo">Encaminhar a executor</h3>
      <p class="modal-msg">Escolha quem vai fazer a corretiva. A pessoa recebe como tarefa dela.</p>
      <label class="field"><span>Executor</span>
        <select id="ec-pessoa">${lista.map((p) => `<option value="${p.id}">${esc(p.nome || p.email)}</option>`).join('')}</select>
      </label>
      <p class="login-erro" id="ec-erro"></p>
      <div class="modal-acoes">
        <button class="btn btn-ghost" data-m="cancel">Cancelar</button>
        <button class="btn btn-primary" data-m="ok">Encaminhar</button>
      </div>`);
    back.querySelector('[data-m="cancel"]').onclick = () => _fecharModal(back);
    back.querySelector('[data-m="ok"]').onclick = async () => {
      const pessoa = back.querySelector('#ec-pessoa').value;
      const btn = back.querySelector('[data-m="ok"]'); btn.disabled = true;
      try {
        const { error } = await Auth.client().from('demandas')
          .update({ atribuido_a: pessoa, respondido_por: (Auth.atual() || {}).id, respondido_em: new Date().toISOString() })
          .eq('id', d.id);
        if (error) throw error;
        _fecharModal(back);
        toast('Encaminhada ao executor');
        telaCorretivas();
      } catch (e) {
        btn.disabled = false;
        back.querySelector('#ec-erro').textContent = 'Erro ao encaminhar (sem permissão?): ' + ((e && e.message) || '');
      }
    };
  }

  // Gestor do depto RECUSA com motivo (volta para quem demandou).
  async function recusarDemandaCorretiva(d) {
    if (!d) return;
    const motivo = await pedirTexto('Motivo da recusa (volta para quem demandou):', { titulo: 'Recusar corretiva', placeholder: 'Ex.: não é do nosso escopo' });
    if (motivo === null) return;
    const meu = Auth.atual() || {};
    try {
      const { error } = await Auth.client().from('demandas')
        .update({ status: 'recusada', motivo: motivo || null, respondido_por: meu.id, respondido_em: new Date().toISOString() })
        .eq('id', d.id);
      if (error) throw error;
      toast('Corretiva recusada');
      telaCorretivas();
    } catch (e) { toast('Erro ao recusar'); }
  }

  function telaCorretivaHub() {
    const itens = atual.itens || [];
    const cont = { corrigido: 0, parcial: 0, nao: 0, pend: 0 };
    itens.forEach((i) => (cont[statusCorretiva(i) || 'pend']++));
    const linhas = itens
      .map((it) => {
        const st = statusCorretiva(it);
        const badge = st
          ? `<span class="tag" style="--c:${CORR_COR[st]}">${CORR_LABEL[st]}</span>`
          : '<span class="tag" style="--c:#9aa5b1">Pendente</span>';
        const g = GRAUS_RISCO[it.grauRisco] || {};
        const areaSub = it.area && it.subarea ? it.area + ' — ' + it.subarea : it.area || it.subarea || '';
        const foto = (it.gruposAntes && it.gruposAntes[0] && it.gruposAntes[0].fotos[0]) || '';
        return `
      <div class="sub-row" data-go="/v/${atual.id}/corr/${it.id}">
        ${foto ? `<img class="ir-foto" src="${foto}">` : '<div class="ir-foto vazio">—</div>'}
        <div class="ir-info">
          <div class="ir-sub">${esc((SISTEMAS[it.sistema] && SISTEMAS[it.sistema].label) || '')} · ${esc(areaSub)}</div>
          <div class="muted">Risco original: ${esc(g.label || '—')}</div>
        </div>
        ${badge}
      </div>`;
      })
      .join('');
    root().innerHTML = `${barra('Corretiva · ' + (atual.empreendimento || ''), '/corretivas')}
      <main class="container">
        <div class="hub-head">
          <div class="muted">${esc(atual.cliente || '')} · Revistoria ${esc(atual.mesAnoRef || '')}</div>
          <span class="badge ${atual.status === 'finalizada' ? 'badge-ok' : 'badge-prog'}">${atual.status === 'finalizada' ? 'Finalizada' : 'Em andamento'}</span>
        </div>
        <div class="resumo-mini">
          <div><b>${cont.corrigido}</b><span>corrigidos</span></div>
          <div><b>${cont.parcial}</b><span>parciais</span></div>
          <div class="crit"><b>${cont.nao}</b><span>não corr.</span></div>
          <div><b>${cont.pend}</b><span>pendentes</span></div>
        </div>
        <h2 class="section-title">Não conformidades a verificar (${itens.length})</h2>
        ${itens.length ? linhas : '<p class="muted center">Sem itens.</p>'}
        <div class="hub-actions">
          <button class="btn btn-primary btn-block btn-lg" id="c-pdf">📄 PDF antes × depois</button>
          <button class="btn btn-ghost" id="c-finalizar">${atual.status === 'finalizada' ? 'Reabrir' : 'Finalizar corretiva'}</button>
          <button class="btn btn-danger-ghost" id="c-excluir">Excluir corretiva</button>
        </div>
      </main>`;
    bindGo();
    bindBack();
    document.getElementById('c-pdf').onclick = () => gerarPDFCorretiva();
    document.getElementById('c-finalizar').onclick = async () => {
      atual.status = atual.status === 'finalizada' ? 'em_andamento' : 'finalizada';
      await persistir();
      router();
    };
    document.getElementById('c-excluir').onclick = async () => {
      if (!(await confirmar('Excluir esta corretiva?', { titulo: 'Excluir corretiva', okLabel: 'Excluir', perigo: true }))) return;
      const r = await Sync.excluirNuvem(atual.id);
      if (r && r.ok === false && r.erro) return toast('Não foi possível excluir na nuvem (sem permissão?).');
      await DB.excluir(atual.id);
      atual = null;
      nav('/corretivas');
    };
  }

  let corrGrupoAlvo = null; // índice do grupo ao adicionar foto do depois

  function telaCorretivaItem(itemId) {
    const it = (atual.itens || []).find((i) => i.id === itemId);
    if (!it) { toast('Item não encontrado'); return nav('/v/' + atual.id); }
    const areaSub = it.area && it.subarea ? it.area + ' — ' + it.subarea : it.area || it.subarea || '';
    const grupos = it.gruposAntes || [];
    const blocos = grupos
      .map((g, gi) => {
        const cor = g.risco ? GRAUS_RISCO[g.risco].cor : '';
        const antesThumbs =
          g.fotos.map((u) => `<div class="foto-thumb"><img loading="lazy" decoding="async" src="${fotoThumb(u)}">${g.risco ? `<span class="foto-risco" style="background:${cor}"></span>` : ''}</div>`).join('') ||
          '<span class="muted">—</span>';
        const depoisThumbs =
          (g.fotosDepois || []).map((u, fi) => `<div class="foto-thumb"><img loading="lazy" decoding="async" src="${fotoThumb(u)}"><button class="foto-del" data-deldep="${gi}:${fi}">✕</button></div>`).join('') ||
          '<span class="muted">Sem foto do depois.</span>';
        const chips = ['corrigido', 'parcial', 'nao']
          .map((s) => `<button class="chip ${g.statusDepois === s ? 'sel' : ''}" data-status="${gi}:${s}" style="--c:${CORR_COR[s]}">${CORR_LABEL[s]}</button>`)
          .join('');
        return `
      <div class="grupo-foto">
        <div class="gf-head"><span class="gf-tag">${grupos.length > 1 ? 'Foto ' + (gi + 1) : 'Foto'}</span>${g.risco ? `<span class="gf-risco" style="background:${cor}">${GRAUS_RISCO[g.risco].label}</span>` : ''}</div>
        <div class="corr-cols">
          <div class="corr-col">
            <div class="corr-lbl">ANTES</div>
            <div class="fotos-row">${antesThumbs}</div>
            ${g.descricao ? `<div class="muted" style="padding:2px">${esc(g.descricao)}</div>` : ''}
          </div>
          <div class="corr-col">
            <div class="corr-lbl">DEPOIS</div>
            <div class="fotos-row">${depoisThumbs}</div>
            <div class="row" style="gap:8px">
              <button type="button" class="btn btn-foto btn-sm" style="flex:1" data-adddep="cam:${gi}">📷 Câmera</button>
              <button type="button" class="btn btn-ghost btn-sm" style="flex:1" data-adddep="gal:${gi}">🖼️ Galeria</button>
            </div>
          </div>
        </div>
        <div class="chips" style="margin-top:8px">${chips}</div>
        <label class="field" style="margin-top:8px"><span>Observação do depois</span>
          <textarea class="c-nota" data-nota="${gi}" rows="2" placeholder="Ex.: corrigido conforme projeto">${esc(g.notaDepois || '')}</textarea>
        </label>
      </div>`;
      })
      .join('') || '<p class="muted">Sem foto no original.</p>';
    root().innerHTML = `${barra('Corretiva do item', '/v/' + atual.id)}
      <main class="container form-item">
        <section class="bloco"><h3>${esc((SISTEMAS[it.sistema] && SISTEMAS[it.sistema].label) || '')} · ${esc(areaSub)}</h3>
          <p class="muted">Em cada foto: marque a situação e anexe a foto do <b>depois</b>.</p>
        </section>
        ${blocos}
        <input type="file" id="c-inp" accept="image/*" multiple hidden>
        <div class="acoes-fixas"><button class="btn btn-ok btn-lg" id="c-salvar">Salvar</button></div>
      </main>`;
    bindBack();
    const capNotas = () => {
      root().querySelectorAll('.c-nota').forEach((n) => {
        const g = grupos[Number(n.dataset.nota)];
        if (g) g.notaDepois = n.value;
      });
    };
    root().querySelectorAll('[data-status]').forEach((c) => {
      c.onclick = () => {
        capNotas();
        const [gi, s] = c.dataset.status.split(':');
        const g = grupos[Number(gi)];
        g.statusDepois = g.statusDepois === s ? null : s;
        telaCorretivaItem(itemId);
      };
    });
    root().querySelectorAll('[data-deldep]').forEach((b) => {
      b.onclick = () => {
        capNotas();
        const [gi, fi] = b.dataset.deldep.split(':').map(Number);
        grupos[gi].fotosDepois.splice(fi, 1);
        telaCorretivaItem(itemId);
      };
    });
    root().querySelectorAll('[data-adddep]').forEach((b) => {
      b.onclick = () => { capNotas(); const [modo, gi] = b.dataset.adddep.split(':'); corrGrupoAlvo = Number(gi); const inp = document.getElementById('c-inp'); if (modo === 'cam') inp.setAttribute('capture', 'environment'); else inp.removeAttribute('capture'); inp.click(); };
    });
    document.getElementById('c-inp').onchange = async (e) => {
      if (!e.target.files.length) return;
      const g = grupos[corrGrupoAlvo];
      if (!g) return;
      toast('Processando foto...');
      try {
        const urls = await ImageUtil.comprimirVarios(e.target.files);
        g.fotosDepois = (g.fotosDepois || []).concat(urls);
        telaCorretivaItem(itemId);
      } catch (err) { toast('Erro ao processar foto'); }
      corrGrupoAlvo = null;
      e.target.value = '';
    };
    document.getElementById('c-salvar').onclick = async () => {
      capNotas();
      await persistir();
      toast('Salvo');
      nav('/v/' + atual.id);
    };
  }

  async function gerarPDFCorretiva() {
    toast('Gerando PDF...');
    try {
      await PDFLaudo.gerarCorretiva(atual, { CORR_LABEL, ...brandingEmpresa() });
    } catch (e) {
      console.error(e);
      toast('Erro ao gerar PDF: ' + ((e && e.message) || ''));
    }
  }

  /* ======================= MODO IMÓVEL (VRI) ========================= */
  const MV = () => (typeof MODELO_VRI !== 'undefined' ? MODELO_VRI : null);
  const ITENS_SUG = ['Piso', 'Rodapé', 'Parede', 'Pintura', 'Teto / forro', 'Porta', 'Fechadura', 'Janela', 'Vidro', 'Tomada', 'Interruptor', 'Luminária', 'Lâmpada', 'Pia', 'Torneira', 'Vaso sanitário', 'Box', 'Chuveiro', 'Armário', 'Bancada', 'Telhado', 'Muro', 'Portão', 'Grade', 'Vista Geral'];
  const TIPOS_AREA_LOCADA = ['Kitnet', 'Casa', 'Apartamento', 'Sobrado', 'Sala comercial', 'Loja', 'Balcão', 'Indústria', 'Galpão', 'Barracão', 'Terreno', 'Vaga de garagem'];
  const MAX_FOTOS_ITEM = 5; // até 5 fotos por item, lado a lado no relatório

  // Anexos de imagem do termo: [chave, título, texto de ajuda, ícone].
  const ANEXOS_IMOVEL = [
    ['fotoCapa', 'Foto de capa', 'Sem foto de capa. Se não anexar, o termo usa a primeira foto da vistoria.', '🏠'],
    ['mapaImagem', 'Mapa da localização', 'Sem imagem do mapa. Opcional — entra junto do link do Google Maps.', '🗺️'],
    ['plantaBaixa', 'Planta baixa / croqui do imóvel', 'Sem planta. Anexe a planta ou desenhe um croqui à mão nomeando os ambientes.', '📐'],
  ];

  // Editor de croqui em modal (para quem não tem planta): desenho à mão, fundo
  // branco. Chama onPronto(dataURL) ao confirmar. Não substitui a tela do form.
  function abrirCroqui(onPronto) {
    const back = _abrirModal(`
      <h3 class="modal-titulo">Croqui do imóvel</h3>
      <p class="muted">Desenhe as áreas e escreva os nomes (Sala 1, Cozinha...). As fotos referenciam esses ambientes.</p>
      <div class="croqui-wrap"><canvas id="cv-croqui" class="croqui-canvas"></canvas></div>
      <div class="modal-acoes">
        <button class="btn btn-ghost btn-sm" data-c="desfazer">↶ Desfazer</button>
        <button class="btn btn-ghost btn-sm" data-c="limpar">Limpar</button>
        <button class="btn btn-ghost" data-c="cancel">Cancelar</button>
        <button class="btn btn-primary" data-c="ok">Usar croqui</button>
      </div>`);
    const canvas = back.querySelector('#cv-croqui');
    const pad = SignaturePad(canvas);
    back.querySelector('[data-c="desfazer"]').onclick = () => pad.desfazer();
    back.querySelector('[data-c="limpar"]').onclick = () => pad.limpar();
    back.querySelector('[data-c="cancel"]').onclick = () => _fecharModal(back);
    back.querySelector('[data-c="ok"]').onclick = () => {
      if (pad.vazio) return toast('Desenhe o croqui antes');
      // Compõe fundo branco (o traço da assinatura é transparente).
      const tmp = document.createElement('canvas');
      tmp.width = canvas.width; tmp.height = canvas.height;
      const ctx = tmp.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, tmp.width, tmp.height);
      ctx.drawImage(canvas, 0, 0);
      _fecharModal(back);
      onPronto(tmp.toDataURL('image/jpeg', 0.85));
    };
  }

  /* Editor simples de foto (#3): caneta/marcação (cores), desfazer e recorte.
   * Recebe um dataURL e devolve o dataURL editado em onPronto. */
  function abrirEditorFoto(dataURL, onPronto) {
    const CORES = [['#e11d2a', 'Vermelho'], ['#f5c518', 'Amarelo'], ['#1C4F9A', 'Azul'], ['#111', 'Preto'], ['#16a34a', 'Verde']];
    const ESP = [['Fino', 3], ['Médio', 6], ['Grosso', 11]];
    const back = _abrirModal(`
      <h3 class="modal-titulo">Editar foto</h3>
      <div class="edf-bar">
        ${CORES.map((c, i) => `<button type="button" class="edf-cor${i === 0 ? ' sel' : ''}" data-cor="${c[0]}" title="${c[1]}" style="background:${c[0]}"></button>`).join('')}
        <span class="edf-sep"></span>
        ${ESP.map((e, i) => `<button type="button" class="edf-esp${i === 1 ? ' sel' : ''}" data-esp="${e[1]}">${e[0]}</button>`).join('')}
      </div>
      <div class="edf-wrap"><canvas id="edf-cv" class="edf-canvas"></canvas></div>
      <div class="modal-acoes" style="flex-wrap:wrap;gap:6px">
        <button class="btn btn-ghost btn-sm" data-c="desfazer">↶ Desfazer</button>
        <button class="btn btn-ghost btn-sm" data-c="recortar">✂️ Recortar</button>
        <button class="btn btn-ghost" data-c="cancel">Cancelar</button>
        <button class="btn btn-primary" data-c="ok">Salvar foto</button>
      </div>`);
    const canvas = back.querySelector('#edf-cv');
    const ctx = canvas.getContext('2d');
    let cor = CORES[0][0], esp = ESP[1][1];
    let desenhando = false, ultimo = null;
    let modoCrop = false, cropIni = null, cropSnap = null, cropSel = null;
    const historico = [];
    const snap = () => { try { historico.push(ctx.getImageData(0, 0, canvas.width, canvas.height)); if (historico.length > 30) historico.shift(); } catch (_) {} };

    const img = new Image();
    img.onload = () => {
      const MAX = 1280;
      let w = img.naturalWidth || 1000, h = img.naturalHeight || 750;
      const k = Math.min(1, MAX / Math.max(w, h));
      canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = dataURL;

    const pt = (e) => {
      const r = canvas.getBoundingClientRect(); const t = e.touches ? e.touches[0] : e;
      return { x: (t.clientX - r.left) * (canvas.width / r.width), y: (t.clientY - r.top) * (canvas.height / r.height) };
    };
    const down = (e) => {
      e.preventDefault(); const p = pt(e);
      if (modoCrop) { cropIni = p; cropSnap = ctx.getImageData(0, 0, canvas.width, canvas.height); return; }
      snap(); desenhando = true; ultimo = p;
      ctx.strokeStyle = cor; ctx.lineWidth = esp; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    };
    const move = (e) => {
      if (modoCrop && cropIni) {
        e.preventDefault(); const p = pt(e);
        ctx.putImageData(cropSnap, 0, 0);
        const x = Math.min(cropIni.x, p.x), y = Math.min(cropIni.y, p.y), w = Math.abs(p.x - cropIni.x), h = Math.abs(p.y - cropIni.y);
        cropSel = { x, y, w, h };
        ctx.save(); ctx.strokeStyle = '#1C4F9A'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = 'rgba(28,79,154,0.12)'; ctx.fillRect(x, y, w, h); ctx.restore();
        return;
      }
      if (!desenhando) return;
      e.preventDefault(); const p = pt(e);
      ctx.beginPath(); ctx.moveTo(ultimo.x, ultimo.y); ctx.lineTo(p.x, p.y); ctx.stroke(); ultimo = p;
    };
    const up = () => { desenhando = false; };
    canvas.addEventListener('mousedown', down); canvas.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
    canvas.addEventListener('touchstart', down, { passive: false }); canvas.addEventListener('touchmove', move, { passive: false }); canvas.addEventListener('touchend', up, { passive: false });

    back.querySelectorAll('[data-cor]').forEach((b) => (b.onclick = () => { cor = b.dataset.cor; back.querySelectorAll('.edf-cor').forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); }));
    back.querySelectorAll('[data-esp]').forEach((b) => (b.onclick = () => { esp = Number(b.dataset.esp); back.querySelectorAll('.edf-esp').forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); }));
    back.querySelector('[data-c="desfazer"]').onclick = () => { if (historico.length) { try { ctx.putImageData(historico.pop(), 0, 0); } catch (_) {} } };
    const btnCrop = back.querySelector('[data-c="recortar"]');
    btnCrop.onclick = () => {
      if (!modoCrop) { modoCrop = true; cropSel = null; cropIni = null; btnCrop.textContent = '✓ Aplicar recorte'; btnCrop.classList.add('btn-primary'); toast('Arraste para selecionar a área'); return; }
      // aplicar
      if (cropSel && cropSel.w > 8 && cropSel.h > 8) {
        if (cropSnap) { try { ctx.putImageData(cropSnap, 0, 0); } catch (_) {} } // tira o retângulo antes de cortar
        const sx = Math.round(cropSel.x), sy = Math.round(cropSel.y), sw = Math.round(cropSel.w), sh = Math.round(cropSel.h);
        const corte = ctx.getImageData(sx, sy, sw, sh);
        canvas.width = sw; canvas.height = sh; ctx.putImageData(corte, 0, 0);
        historico.length = 0;
      } else if (cropSnap) { try { ctx.putImageData(cropSnap, 0, 0); } catch (_) {} }
      modoCrop = false; cropIni = null; cropSel = null; cropSnap = null;
      btnCrop.textContent = '✂️ Recortar'; btnCrop.classList.remove('btn-primary');
    };
    back.querySelector('[data-c="cancel"]').onclick = () => _fecharModal(back);
    back.querySelector('[data-c="ok"]').onclick = () => {
      // compõe fundo branco (JPEG não tem transparência) e exporta
      const tmp = document.createElement('canvas'); tmp.width = canvas.width; tmp.height = canvas.height;
      const tctx = tmp.getContext('2d'); tctx.fillStyle = '#fff'; tctx.fillRect(0, 0, tmp.width, tmp.height); tctx.drawImage(canvas, 0, 0);
      _fecharModal(back);
      onPronto(tmp.toDataURL('image/jpeg', 0.82));
    };
  }

  const MEDIDOR_TIPOS = [['energia', 'Energia', '⚡'], ['agua', 'Água', '💧'], ['gas', 'Gás', '🔥']];
  // Campos de um medidor. 'concessionaria' e 'codigo' só se aplicam quando o
  // medidor é da concessionária — em medidor privativo eles nem aparecem.
  const MEDIDOR_CAMPOS = [['concessionaria', 'Concessionária', 'conc'], ['codigo', 'Código do cliente', 'conc'],
    ['numero', 'Nº do medidor', 'sempre'], ['leitura', 'Leitura na data da vistoria', 'sempre'],
    ['classificacao', 'Classificação', 'sempre'], ['situacao', 'Situação', 'sempre']];
  // Reunião 29/09: Classificação e Situação são escolha (não texto livre).
  // Energia depende da origem: concessionária (CPFL) × medidor interno. Lista do Paulo.
  const MED_CLASSIF = {
    energia_concessionaria: [
      'B1 Residencial - Monofásico', 'B1 Residencial - Bifásico', 'B1 Residencial - Trifásico',
      'B2 Rural - Monofásico', 'B2 Rural - Bifásico', 'B2 Rural - Trifásico',
      'B3 Comercial - Monofásico', 'B3 Comercial - Bifásico', 'B3 Comercial - Trifásico',
    ],
    energia_privativo: ['Monofásico', 'Bifásico', 'Trifásico'],
    agua: ['Individual', 'Coletivo', 'Cavalete'],
    gas: ['Individual', 'Coletivo', 'Encanado', 'Botijão (P13)', 'Botijão (P45)'],
  };
  function medClassifOpts(m) {
    if (m.tipo === 'energia') return MED_CLASSIF[m.origem === 'privativo' ? 'energia_privativo' : 'energia_concessionaria'];
    return MED_CLASSIF[m.tipo] || [];
  }
  // Situação: suspenso = sem cobrança, com relógio; cortado = sem relógio.
  const MED_SITUACAO = ['Ativo', 'Inativo', 'Cortado', 'Suspenso'];

  /* -------------------- tipos de vistoria e escalas -------------------- */
  // Normaliza o tipo gravado na vistoria (aceita os nomes antigos).
  function tipoChave(v) {
    const bruto = (v && (v.tipoTermo || v.tipo)) || 'inicial';
    const mv = MV();
    if (mv && mv.tiposTermo[bruto]) return bruto;
    const alias = mv && mv.aliasTipos && mv.aliasTipos[bruto];
    return alias || 'inicial';
  }
  const TIPOS_VRI = () => {
    const mv = MV();
    if (!mv) return [];
    return Object.keys(mv.tiposTermo)
      .map((k) => ({ chave: k, ...mv.tiposTermo[k] }))
      .sort((a, b) => a.ordem - b.ordem);
  };
  const TERMO_LABEL_DE = (chaveOuVistoria) => {
    const k = typeof chaveOuVistoria === 'string' ? tipoChave({ tipoTermo: chaveOuVistoria }) : tipoChave(chaveOuVistoria);
    const mv = MV();
    return (mv && mv.tiposTermo[k] && ('Termo de Vistoria ' + mv.tiposTermo[k].nome)) || 'Termo de Vistoria';
  };

  /* Configuração do termo por empresa: sobrepõe o padrão do MODELO_VRI.
   * Guardada em empresas.config_vistoria (Supabase) e espelhada no aparelho
   * para funcionar offline. */
  let configVRI = null;
  const chaveCfgLocal = () => 'vs_cfg_termo_' + (empresaAlvoId() || 'default');
  function cfgVRI() {
    if (configVRI) return configVRI;
    try { configVRI = JSON.parse(localStorage.getItem(chaveCfgLocal()) || '{}'); }
    catch (e) { configVRI = {}; }
    return configVRI;
  }
  function setCfgVRI(cfg) {
    configVRI = cfg || {};
    try { localStorage.setItem(chaveCfgLocal(), JSON.stringify(configVRI)); } catch (e) {}
  }
  async function carregarCfgVRI() {
    const id = empresaAlvoId();
    if (!id || !navigator.onLine) return cfgVRI();
    try {
      const { data } = await Auth.client().from('empresas').select('config_vistoria').eq('id', id).single();
      if (data && data.config_vistoria) setCfgVRI(data.config_vistoria);
    } catch (e) { /* offline ou coluna ainda não criada: segue com o padrão */ }
    return cfgVRI();
  }
  async function salvarCfgVRI(cfg) {
    setCfgVRI(cfg);
    try { await Auth.client().from('empresas').update({ config_vistoria: cfg }).eq('id', empresaAlvoId()); }
    catch (e) { toast('Salvo neste aparelho; sincroniza quando a nuvem responder'); }
  }

  /* Modelos de termo nomeados (reunião 29/09): a empresa pode ter vários
   * modelos (VRI, Anhanguera 1..6…). Cada modelo guarda os overrides por tipo
   * (escala, subtítulo, objetivo) e as cláusulas. Retrocompatível: config
   * antiga { tipos, textoFinal } vira um modelo "Padrão". */
  function modelosVRI() {
    const c = cfgVRI();
    if (Array.isArray(c.modelos) && c.modelos.length) return c.modelos;
    return [{ id: 'padrao', nome: 'Padrão', tipos: c.tipos || {}, textoFinal: c.textoFinal || {} }];
  }
  function modeloPadraoId() {
    const c = cfgVRI();
    const mods = modelosVRI();
    return (c.modeloPadrao && mods.some((m) => m.id === c.modeloPadrao)) ? c.modeloPadrao : mods[0].id;
  }
  function modeloDe(vOuChave) {
    const mods = modelosVRI();
    const id = (vOuChave && typeof vOuChave === 'object' && vOuChave.modeloTermoId) || modeloPadraoId();
    return mods.find((m) => m.id === id) || mods[0];
  }

  // Tipo com a configuração da empresa (do modelo escolhido) já aplicada.
  function infoTipo(vOuChave) {
    const k = typeof vOuChave === 'string' ? vOuChave : tipoChave(vOuChave);
    const mv = MV();
    const base = (mv && mv.tiposTermo[k]) || {};
    const over = (modeloDe(vOuChave).tipos || {})[k] || {};
    return { chave: k, ...base, ...over };
  }
  // Escala em vigor para a vistoria: lista de {nome, chave, cor, desc}.
  function escalaDe(vOuChave) {
    const mv = MV();
    const info = infoTipo(vOuChave);
    const esc = (mv && mv.escalas[info.escala]) || { rotulo: '', valores: [] };
    return { id: info.escala, rotulo: esc.rotulo, titulo: esc.titulo, valores: esc.valores || [] };
  }
  const corClassificacao = (vOuChave, chave) => {
    const v = escalaDe(vOuChave).valores.find((x) => x.chave === chave);
    return (v && v.cor) || '#9aa5b1';
  };
  const rotuloClassificacao = (vOuChave, chave) => {
    const v = escalaDe(vOuChave).valores.find((x) => x.chave === chave);
    return (v && v.nome) || chave || '';
  };
  const responsaveisDe = (vOuChave) => infoTipo(vOuChave).responsaveis || ['Proprietário', 'Locatário'];
  // Sistemas construtivos escolhidos na abertura da vistoria.
  const sistemasDaVistoria = (v) => (v && v.sistemas && v.sistemas.length) ? v.sistemas : ['GERAL'];
  const TODOS_SISTEMAS = () => ((MV() && MV().sistemas) || [{ nome: 'GERAL' }]).map((x) => x.nome);
  // Texto final (cláusulas) do tipo, já considerando a configuração da empresa.
  function textoFinalDe(vOuChave) {
    const k = typeof vOuChave === 'string' ? vOuChave : tipoChave(vOuChave);
    const over = (modeloDe(vOuChave).textoFinal || {})[k];
    if (Array.isArray(over)) return over;
    return ((MV() && MV().textoFinal) || {})[k] || [];
  }

  /* Vistoria FINAL comparativa: acha as vistorias anteriores do mesmo imóvel
   * (mesma empresa) de um tipo (inicial/intermediaria), no aparelho e, se
   * online, na nuvem. Retorna a lista já ordenada da mais recente para a mais
   * antiga. */
  async function acharVistoriasImovel(codigoImovel, empresaId, excluirId, tipo) {
    const cod = String(codigoImovel || '').trim().toLowerCase();
    if (!cod) return [];
    const candidatas = [];
    const vistas = new Set();
    const casa = (v) => v && v.modo === 'imovel' && tipoChave(v) === tipo
      && String(v.codigoImovel || v.empreendimento || '').trim().toLowerCase() === cod;
    try {
      (await DB.listar()).forEach((v) => {
        if (v.id === excluirId || (v.empresaId || null) !== (empresaId || null)) return;
        if (casa(v)) { candidatas.push(v); vistas.add(v.id); }
      });
    } catch (e) {}
    if (navigator.onLine) {
      try {
        const nuvem = await Sync.listarTodas(escopoEmpresaId());
        for (const meta of (nuvem || [])) {
          if (meta.id === excluirId || vistas.has(meta.id)) continue;
          if (String(meta.empreendimento || '').trim().toLowerCase() !== cod) continue;
          const full = await Sync.obter(meta.id);
          if (casa(full)) { migrarImovel(full); candidatas.push(full); vistas.add(full.id); }
        }
      } catch (e) {}
    }
    candidatas.sort((a, b) => (b.dataVistoria || b.criadoEm || '').localeCompare(a.dataVistoria || a.criadoEm || ''));
    return candidatas.map(migrarImovel);
  }

  // Inicial mais recente (base do comparativo).
  async function acharInicialDe(codigoImovel, empresaId, excluirId) {
    return (await acharVistoriasImovel(codigoImovel, empresaId, excluirId, 'inicial'))[0] || null;
  }

  /* Acha, em uma lista de vistorias, o item equivalente (mesmo ambiente + mesmo
   * nome de item) com pelo menos uma foto. Serve para o fallback: quando a
   * Inicial não tem foto do item, procura na Intermediária mais recente. */
  function acharFotoAnterior(vistorias, ambNome, itemNome) {
    const norm = (s) => (s || '').trim().toLowerCase();
    const na = norm(ambNome), ni = norm(itemNome);
    for (const v of vistorias) {
      for (const amb of (v.ambientes || [])) {
        if (norm(amb.nome) !== na) continue;
        for (const it of (amb.itens || [])) {
          if (norm(it.nome) !== ni) continue;
          const f = (it.fotos || [])[0];
          if (f && f.url) return { url: f.url, descricao: f.descricao || '', classificacao: it.classificacao || '', origem: tipoChave(v) };
        }
      }
    }
    return null;
  }

  /* Copia a estrutura da Inicial para a Final: mesmos ambientes/itens, e a
   * primeira foto de cada item da inicial vira a referência "antes" (fotoRef).
   * Quando a Inicial não tem foto do item, cai para a Intermediária mais
   * recente que tiver. As fotos do "depois" começam vazias. */
  function importarComparativo(final, inicial, intermediarias) {
    const info = infoTipo(final);
    const inters = intermediarias || [];
    final.sistemas = (inicial.sistemas && inicial.sistemas.length) ? inicial.sistemas.slice() : final.sistemas;
    final.ambientes = (inicial.ambientes || []).map((amb) => ({
      id: uid(), nome: amb.nome, sistema: amb.sistema || 'GERAL',
      itens: (amb.itens || []).map((it) => {
        const f0 = (it.fotos || [])[0];
        // "antes": foto da inicial; se não houver, a da intermediária mais recente.
        let fotoRef = f0 ? { url: f0.url, descricao: f0.descricao || '', classificacao: it.classificacao || '', origem: 'inicial' } : null;
        if (!fotoRef && inters.length) fotoRef = acharFotoAnterior(inters, amb.nome, it.nome);
        return {
          id: uid(), nome: it.nome,
          conformidade: info.conformidadePadrao || 'NaoConforme',
          responsavel: info.conformidadePadrao === 'NaoConforme' ? (info.responsavelPadrao || '') : '',
          classificacao: '', descricao: '', fotos: [],
          fotoRef,
          refItemId: it.id, revisitar: it.conformidade === 'NaoConforme',
        };
      }),
    }));
  }

  /* Normaliza uma vistoria de imóvel para o formato atual. Roda ao abrir,
   * sem perder nada do que já foi coletado nas versões anteriores. */
  function migrarImovel(v) {
    if (!v || v.modo !== 'imovel') return v;
    v.resumo = v.resumo || {};
    const r = v.resumo;
    // tipo: nomes antigos (entrada/saida/pontual) -> inicial/final/intermediaria
    v.tipoTermo = tipoChave(v);
    const info = infoTipo(v);
    // sistemas construtivos escolhidos na abertura
    if (!Array.isArray(v.sistemas) || !v.sistemas.length) {
      const usados = [];
      (v.ambientes || []).forEach((a) => { const sx = a.sistema || 'GERAL'; if (!usados.includes(sx)) usados.push(sx); });
      v.sistemas = usados.length ? usados : ['GERAL'];
    }
    // chaves: texto livre ("1 - Portão social") -> lista {quantidade, descricao}
    if (!Array.isArray(r.chaves)) {
      r.chaves = (r.chavesTexto || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
        const m = l.match(/^(\d+)\s*[-–—x×]\s*(.+)$/i);
        return m ? { id: uid(), quantidade: m[1], descricao: m[2].trim() } : { id: uid(), quantidade: '1', descricao: l };
      });
    }
    // medidores: 3 objetos fixos -> lista (permite 2 medidores de energia, etc.)
    if (!Array.isArray(r.medidores)) {
      r.medidores = [];
      MEDIDOR_TIPOS.forEach(([k]) => {
        const o = r[k] || {};
        const temDado = Object.keys(o).some((x) => String(o[x] == null ? '' : o[x]).trim());
        if (temDado) {
          r.medidores.push({
            id: uid(), tipo: k, origem: 'concessionaria',
            concessionaria: o.concessionaria || '', codigo: o.codigo || '', numero: o.relogio || '',
            leitura: o.leitura || '', classificacao: o.classificacao || '', situacao: o.situacao || '',
          });
        }
      });
    }
    (v.ambientes || []).forEach((a) => {
      if (!a.sistema) a.sistema = v.sistemas[0] || 'GERAL';
      (a.itens || []).forEach((it) => {
        if (!it.conformidade) it.conformidade = info.conformidadePadrao || 'Conforme';
        if (it.conformidade === 'NaoConforme' && !it.responsavel) it.responsavel = info.responsavelPadrao || 'Proprietário';
        // 'estado' (Novo/Bom/...) passou a ser 'classificacao', para caber
        // também o grau de risco das vistorias intermediárias.
        if (!it.classificacao) it.classificacao = it.estado || '';
        // fotos: lista de dataURL -> lista de objetos com avaliação própria
        it.fotos = (it.fotos || []).map((f) => (typeof f === 'string'
          ? { id: uid(), url: f, conformidade: it.conformidade, responsavel: it.responsavel || '', classificacao: it.classificacao || '', descricao: '' }
          : f));
      });
    });
    return v;
  }

  // Numeração 1.1.1 = sistema . ambiente (dentro do sistema) . item.
  function numerarImovel(v) {
    const mapa = {};
    const sistemasUsados = [];
    (v.ambientes || []).forEach((a) => {
      const s = a.sistema || 'GERAL';
      if (!sistemasUsados.includes(s)) sistemasUsados.push(s);
    });
    sistemasUsados.forEach((s, si) => {
      let ai = 0;
      (v.ambientes || []).forEach((a) => {
        if ((a.sistema || 'GERAL') !== s) return;
        ai++;
        (a.itens || []).forEach((it, ii) => { mapa[it.id] = `${si + 1}.${ai}.${ii + 1}`; });
      });
    });
    return { mapa, sistemas: sistemasUsados };
  }

  /* Unidades avaliadas: cada FOTO conta como um item avaliado (decisão da
   * reunião — "total de itens avaliados (item = foto)"). Item sem foto conta
   * como uma unidade, com a avaliação do próprio item. */
  function unidadesImovel(v) {
    const out = [];
    (v.ambientes || []).forEach((amb) => {
      (amb.itens || []).forEach((it) => {
        const fotos = it.fotos || [];
        if (!fotos.length) {
          out.push({ amb, it, foto: null, conformidade: it.conformidade, responsavel: it.responsavel, classificacao: it.classificacao || it.estado || '', descricao: it.descricao || '' });
          return;
        }
        fotos.forEach((f) => out.push({
          amb, it, foto: f,
          conformidade: f.conformidade || it.conformidade,
          responsavel: f.responsavel || it.responsavel,
          classificacao: f.classificacao || it.classificacao || it.estado || '',
          descricao: f.descricao || '',
        }));
      });
    });
    return out;
  }

  // Estatísticas do termo: conformidade e distribuição pela escala do tipo.
  function estatisticasImovel(v) {
    const uni = unidadesImovel(v);
    const st = { total: uni.length, conforme: 0, naoConforme: 0, porClasse: {}, escala: escalaDe(v) };
    st.escala.valores.forEach((x) => { st.porClasse[x.chave] = 0; });
    uni.forEach((u) => {
      if (u.conformidade === 'NaoConforme') st.naoConforme++; else st.conforme++;
      if (st.porClasse[u.classificacao] !== undefined) st.porClasse[u.classificacao]++;
    });
    return st;
  }

  // Resumo em uma linha de como o tipo escolhido se comporta.
  function regraDoTipo(chave) {
    const info = infoTipo(chave);
    const esc2 = escalaDe(chave);
    const conf = info.conformidadePadrao === 'NaoConforme' ? 'Não conforme' : 'Conforme';
    const partes = [`Itens nascem como ${conf}`, `responsabilidade padrão ${info.responsavelPadrao}`];
    partes.push(esc2.valores.length ? `escala ${esc2.rotulo.toLowerCase()}` : 'sem escala de classificação');
    return partes.join(' · ') + '.';
  }

  // Bloco de representante: "Ausente" (padrão) ou nome com contato.
  function blocoRepresentante(chave, titulo, ausente, obj) {
    obj = obj || {};
    return `<span class="field-label">${titulo}</span>
      <div class="chips" style="margin-bottom:10px">
        <button type="button" class="chip ${ausente ? 'sel' : ''}" data-rep-ausente="${chave}" data-valor="1" style="--c:#64748b">Ausente</button>
        <button type="button" class="chip ${ausente ? '' : 'sel'}" data-rep-ausente="${chave}" data-valor="0" style="--c:#1C4F9A">Presente</button>
      </div>
      ${ausente ? '' : `
      <p class="muted" style="margin:-4px 0 6px">Se presente, estes dados vão para a página de assinaturas.</p>
      <div class="row">
        ${campo('im-rep' + chave + '-nome', 'Nome', obj.nome)}
        ${campo('im-rep' + chave + '-doc', 'CPF', obj.doc, 'text', '000.000.000-00', 'data-doc="1" inputmode="numeric" maxlength="18"')}
      </div>
      <div class="row">
        ${campo('im-rep' + chave + '-cel', 'Celular', obj.cel, 'text', '(11) 90000-0000')}
        ${campo('im-rep' + chave + '-mail', 'E-mail', obj.mail, 'text', 'email@exemplo.com')}
      </div>`}`;
  }

  /* Helpers de formulário do modo imóvel (textarea, select e input com sugestões). */
  function campoArea(id, label, valor, rows, ph) {
    return `<label class="field"><span>${label}</span>
      <textarea id="${id}" rows="${rows || 3}" placeholder="${esc(ph || '')}">${esc(valor || '')}</textarea></label>`;
  }
  function campoSel(id, label, valor, opcoes) {
    const ops = opcoes.map((o) => {
      const [val, lb] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(val)}" ${String(valor || '') === String(val) ? 'selected' : ''}>${esc(lb)}</option>`;
    }).join('');
    return `<label class="field"><span>${label}</span><select id="${id}">${ops}</select></label>`;
  }
  function campoLista(id, label, valor, lista, ph) {
    return `<label class="field"><span>${label}</span>
      <input id="${id}" list="${id}-dl" value="${esc(valor || '')}" placeholder="${esc(ph || '')}">
      <datalist id="${id}-dl">${lista.map((o) => `<option value="${esc(o)}">`).join('')}</datalist></label>`;
  }

  async function telaFormImovel(v) {
    const editando = !!v;
    v = v || {};
    // Imagens anexadas ao termo: capa, mapa da localizacao e planta baixa.
    const imgs = { fotoCapa: v.fotoCapa || null, mapaImagem: v.mapaImagem || null, plantaBaixa: v.plantaBaixa || null };
    let tt = tipoChave(v);
    let sistemas = (v.sistemas && v.sistemas.length) ? v.sistemas.slice() : ['GERAL'];
    const meu = Auth.atual() || {};
    // Representante ausente é o caso mais comum — guardamos o "ausente" à parte
    // do nome/contato para o relatório sair como o modelo pede.
    const repAusente = { locador: v.repLocadorAusente !== false, locataria: v.repLocatarioAusente !== false };
    if ((v.repLocadorObj && v.repLocadorObj.nome) || (v.repLocador && v.repLocador.trim() && v.repLocador.trim().toLowerCase() !== 'ausente')) repAusente.locador = false;
    if ((v.repLocatarioObj && v.repLocatarioObj.nome) || (v.repLocatario && v.repLocatario.trim() && v.repLocatario.trim().toLowerCase() !== 'ausente')) repAusente.locataria = false;
    // Objeto do representante (novo formato) com retrocompat do texto antigo.
    const repObjDe = (obj, str) => obj || (str && str.toLowerCase() !== 'ausente' ? { nome: str } : {});
    const repObj = { locador: repObjDe(v.repLocadorObj, v.repLocador), locataria: repObjDe(v.repLocatarioObj, v.repLocatario) };

    const render = () => {
    root().innerHTML = `${barra(editando ? 'Editar cabeçalho' : 'Nova vistoria de imóvel', editando ? `/v/${v.id}` : '/')}
      <main class="container form-item">
        <section class="bloco"><h3>Identificação</h3>
          ${campoSel('im-tipo', 'Tipo de vistoria', tt, TIPOS_VRI().map((t) => [t.chave, t.rotuloApp]))}
          <p class="muted regra-tipo" id="im-regra">${esc(regraDoTipo(tt))}</p>
          ${modelosVRI().length > 1 ? campoSel('im-modelo', 'Modelo de termo', v.modeloTermoId || modeloPadraoId(), modelosVRI().map((mm) => [mm.id, mm.nome])) : ''}
          <div class="row">
            ${campo('im-codigo', 'Código do imóvel', v.codigoImovel, 'text', 'Ex.: RJM267')}
            ${campo('im-arealocada', 'Área locada', v.areaLocada, 'text', 'Ex.: Kitnet 6')}
          </div>
          ${campo('im-end', 'Endereço do imóvel', v.endereco, 'text', 'Rua, nº, bairro, CEP, cidade/UF')}
          ${campo('im-geo', 'Link do Google Maps ou latitude/longitude', v.geoLink, 'text', 'Cole o link ou -22.97, -46.99')}
        </section>

        <section class="bloco"><h3>Sistemas construtivos a vistoriar</h3>
          <p class="muted">O relatório traz apenas os sistemas marcados. O 1º dígito do código do item vem daqui.</p>
          <div class="chips" id="im-sistemas">
            ${TODOS_SISTEMAS().map((n) => `<button type="button" class="chip ${sistemas.includes(n) ? 'sel' : ''}" data-sis="${esc(n)}" style="--c:#1C4F9A">${esc(n)}</button>`).join('')}
          </div>
        </section>

        <section class="bloco"><h3>Área locada</h3>
          ${campoSel('im-locacao', 'Tipo de locação', v.tipoLocacao || 'Residencial', ['Residencial', 'Comercial'])}
          ${campoLista('im-tipoarea', 'Tipo da área locada', v.tipoAreaLocada || v.tipologia, TIPOS_AREA_LOCADA, 'Ex.: Kitnet')}
          <div class="row">
            ${campo('im-area', 'Construção (m²)', v.areaConstruida, 'text', 'Ex.: 30m²')}
            ${campo('im-terreno', 'Terreno (m²)', v.areaTerreno, 'text', 'Ex.: 30m²')}
          </div>
        </section>

        <section class="bloco"><h3>Contrato e partes</h3>
          ${campo('im-locadora', 'Locadora', v.locadora || 'VRI')}
          ${campo('im-locataria', 'Locatária(o)', v.locataria)}
          ${campo('im-fiadora', 'Fiador(a)', v.fiadora, 'text', 'Não se aplica')}
          ${campo('im-cnum', 'Nº do contrato de locação', v.contratoNumero)}
          <div class="row">
            ${campo('im-cini', 'Início do contrato', v.contratoInicio, 'date')}
            ${campo('im-cfim', 'Final do contrato', v.contratoFim, 'date')}
          </div>
        </section>

        <section class="bloco"><h3>Vistoria</h3>
          <div class="row">
            ${campo('im-data', 'Data da vistoria (de)', v.dataVistoria, 'date')}
            ${campo('im-datafim', 'Data da vistoria (até)', v.dataVistoriaFim, 'date')}
          </div>
          ${campo('im-vist', 'Vistoriador', editando ? v.vistoriador : (v.vistoriador || meu.nome || ''))}
          <div class="row">
            ${campo('im-vtel', 'Telefone', v.vistoriadorTel, 'text', '11-3912-6411')}
            ${campo('im-vcel', 'Celular', v.vistoriadorCel, 'text', '11-98408-3750')}
          </div>
          ${campo('im-vmail', 'E-mail do vistoriador', editando ? v.vistoriadorEmail : (v.vistoriadorEmail || meu.email || ''), 'text')}
          ${blocoRepresentante('locador', 'Representante do locador(a) na vistoria', repAusente.locador, repObj.locador)}
          ${blocoRepresentante('locataria', 'Representante do locatário(a) na vistoria', repAusente.locataria, repObj.locataria)}
          <div class="row">
            ${campo('im-cidade', 'Cidade (fecho do documento)', v.cidadeAssinatura, 'text', 'Ex.: Valinhos')}
            ${campo('im-datafecho', 'Data do fecho (assinaturas)', v.dataAssinatura, 'date')}
          </div>
          <p class="muted" style="margin:-4px 0 8px">A data do fecho aparece na frase final do termo. Em branco, usa a data da vistoria.</p>
          ${campoArea('im-obs', 'Observações', v.observacoes, 3, 'Texto livre que aparece no resumo do termo')}
        </section>

        ${ANEXOS_IMOVEL.map(([chave, tit, ajuda, icone]) => `
        <section class="bloco dropzone" data-img-drop="${chave}"><h3>${tit}</h3>
          ${imgs[chave] ? `<div class="planta-prev"><img src="${imgs[chave]}"><button type="button" class="btn btn-danger-ghost btn-sm" data-img-del="${chave}">Remover</button></div>`
                        : `<p class="muted">${ajuda}</p>`}
          <input type="file" data-img-inp="${chave}" accept="image/*" hidden>
          <p class="muted" style="font-size:.8rem;margin:2px 0 6px">Dica: clique para escolher, ou <b>cole (Ctrl+V)</b> / <b>arraste</b> a imagem aqui.</p>
          <button type="button" class="btn btn-ghost btn-block" data-img-add="${chave}">${icone} ${imgs[chave] ? 'Trocar imagem' : 'Anexar imagem'}</button>
          ${chave === 'plantaBaixa' ? `<button type="button" class="btn btn-ghost btn-block" data-croqui="1">✏️ Desenhar croqui</button>` : ''}
        </section>`).join('')}

        <button class="btn btn-primary btn-block btn-lg" id="im-salvar">${editando ? 'Salvar alterações' : 'Criar e iniciar'}</button>
      </main>`;
    bindBack();
    ligarMascaraDoc(root()); // máscara CPF nos campos do representante

    document.getElementById('im-tipo').onchange = (e) => {
      capturar(); tt = e.target.value; render();
    };
    root().querySelectorAll('#im-sistemas .chip').forEach((c) => {
      c.onclick = () => {
        capturar();
        const n = c.dataset.sis;
        if (sistemas.includes(n)) {
          if (sistemas.length === 1) return toast('Escolha ao menos um sistema');
          sistemas = sistemas.filter((x) => x !== n);
        } else sistemas.push(n);
        render();
      };
    });
    root().querySelectorAll('[data-rep-ausente]').forEach((b) => {
      b.onclick = () => { capturar(); repAusente[b.dataset.repAusente] = b.dataset.valor === '1'; render(); };
    });
    root().querySelectorAll('[data-img-add]').forEach((b) => {
      b.onclick = () => root().querySelector(`[data-img-inp="${b.dataset.imgAdd}"]`).click();
    });
    root().querySelectorAll('[data-img-inp]').forEach((inp) => {
      inp.onchange = async (e) => {
        if (!e.target.files.length) return;
        capturar(); toast('Processando imagem...');
        try { const urls = await ImageUtil.comprimirVarios([e.target.files[0]]); imgs[inp.dataset.imgInp] = urls[0]; render(); }
        catch (err) { toast('Erro ao processar imagem'); }
        e.target.value = '';
      };
    });
    root().querySelectorAll('[data-img-del]').forEach((b) => {
      b.onclick = () => { capturar(); imgs[b.dataset.imgDel] = null; render(); };
    });
    // Colar (Ctrl+V) / arrastar imagem nos anexos (reunião 29/09).
    root().querySelectorAll('[data-img-drop]').forEach((zona) => {
      ligarColarArrastar(zona, async (files) => {
        const img = Array.from(files).find((f) => /^image\//.test(f.type));
        if (!img) return;
        capturar(); toast('Processando imagem...');
        try { const urls = await ImageUtil.comprimirVarios([img]); imgs[zona.dataset.imgDrop] = urls[0]; render(); }
        catch (err) { toast('Erro ao processar imagem'); }
      });
    });
    const croq = root().querySelector('[data-croqui]');
    if (croq) croq.onclick = () => { capturar(); abrirCroqui((dataURL) => { imgs.plantaBaixa = dataURL; render(); }); };

    document.getElementById('im-salvar').onclick = async () => {
      const campos = capturar();
      // Reunião: permite iniciar/salvar como rascunho — endereço pode vir depois.
      if (!campos.endereco) toast('Dica: você pode preencher o endereço depois');
      if (editando) { if (travadoAviso()) return; Object.assign(atual, campos); await persistir(); toast('Cabeçalho atualizado'); return nav('/v/' + atual.id); }
      const nova = {
        id: uid(), modo: 'imovel', empresaId: empresaAlvoId(), ...campos, status: 'em_andamento',
        ambientes: [], resumo: { chaves: [], medidores: [] }, sistemas: sistemas.slice(),
        assinaturas: { locadora: null, locataria: null, vistoriador: null, testemunha1: null, testemunha2: null },
        criadoEm: new Date().toISOString(),
      };
      // Vistoria FINAL comparativa: acha a Inicial do mesmo imóvel e traz os
      // itens como base (foto da inicial vira o "antes"). BLOCO 1.
      if (tipoChave(nova) === 'final' && nova.codigoImovel) {
        const ref = await acharInicialDe(nova.codigoImovel, nova.empresaId, nova.id);
        if (ref) {
          const trazer = await confirmar(
            `Encontrei a vistoria inicial de ${esc(nova.codigoImovel)} (${fmtData(ref.dataVistoria) || '—'}). Trazer os itens dela para comparar (antes × depois)?`,
            { titulo: 'Vistoria Final', okLabel: 'Trazer itens' });
          if (trazer) {
            // Intermediárias servem de fallback do "antes" quando a inicial não
            // tiver foto de algum item.
            const inters = await acharVistoriasImovel(nova.codigoImovel, nova.empresaId, nova.id, 'intermediaria');
            importarComparativo(nova, ref, inters);
            nova.comparaVistoriaId = ref.id;
          }
        }
      }
      await DB.salvar(nova); atual = nova; try { Sync.push(nova); } catch (e) {}
      toast('Vistoria criada'); nav('/v/' + nova.id + '/amb');
    };

    // Lê o formulário inteiro. Também é usado antes de re-renderizar (planta),
    // para não perder o que já foi digitado.
    function capturar() {
      const g = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
      const dataV = g('im-data');
      const tipoArea = g('im-tipoarea');
      const c = {
        tipoTermo: g('im-tipo'),
        modeloTermoId: (document.getElementById('im-modelo') && document.getElementById('im-modelo').value) || v.modeloTermoId || modeloPadraoId(),
        sistemas: sistemas.slice(),
        repLocadorAusente: repAusente.locador, repLocatarioAusente: repAusente.locataria,
        codigoImovel: g('im-codigo'), areaLocada: g('im-arealocada'),
        endereco: g('im-end'), geoLink: g('im-geo'),
        tipoLocacao: g('im-locacao'), tipoAreaLocada: tipoArea, tipologia: tipoArea,
        areaConstruida: g('im-area'), areaTerreno: g('im-terreno'),
        locadora: g('im-locadora') || 'VRI', locataria: g('im-locataria'), fiadora: g('im-fiadora'),
        contratoNumero: g('im-cnum'),
        contratoInicio: g('im-cini'), contratoFim: g('im-cfim'),
        dataVistoria: dataV, dataVistoriaFim: g('im-datafim'),
        vistoriador: g('im-vist'), vistoriadorTel: g('im-vtel'), vistoriadorCel: g('im-vcel'), vistoriadorEmail: g('im-vmail'),
        repLocadorObj: repAusente.locador ? null : { nome: g('im-replocador-nome'), doc: g('im-replocador-doc'), cel: g('im-replocador-cel'), mail: g('im-replocador-mail') },
        repLocatarioObj: repAusente.locataria ? null : { nome: g('im-replocataria-nome'), doc: g('im-replocataria-doc'), cel: g('im-replocataria-cel'), mail: g('im-replocataria-mail') },
        repLocador: repAusente.locador ? 'ausente' : [g('im-replocador-nome'), g('im-replocador-doc') && '(' + g('im-replocador-doc') + ')', g('im-replocador-cel'), g('im-replocador-mail')].filter(Boolean).join(' '),
        repLocatario: repAusente.locataria ? 'ausente' : [g('im-replocataria-nome'), g('im-replocataria-doc') && '(' + g('im-replocataria-doc') + ')', g('im-replocataria-cel'), g('im-replocataria-mail')].filter(Boolean).join(' '),
        cidadeAssinatura: g('im-cidade'), dataAssinatura: g('im-datafecho'), observacoes: g('im-obs'),
        fotoCapa: imgs.fotoCapa, mapaImagem: imgs.mapaImagem, plantaBaixa: imgs.plantaBaixa,
        empreendimento: g('im-codigo') || g('im-end'), cliente: g('im-locataria'), mesAnoRef: mesAnoDe(dataV),
      };
      Object.assign(v, c);
      return c;
    }
    };
    render();
  }

  /* Pendências de qualidade de uma vistoria de imóvel — usadas para AVISAR
   * (não travar) antes de finalizar/aprovar. Um laudo com NC sem foto é
   * evidência fraca; melhor o vistoriador saber antes de bater o martelo. */
  /* Ciclo de vida da vistoria de imóvel:
   *   em_andamento → finalizada → assinada → aprovada
   * A partir de "assinada" a vistoria fica TRAVADA (somente leitura); para
   * iniciar outra usa-se o botão "espelho" (nova vistoria, numeração nova). */
  function statusVis(v) { return (v && v.status) || 'em_andamento'; }
  function imovelTravada(v) { const s = statusVis(v); return s === 'assinada' || s === 'aprovada'; }
  const STATUS_VIS = {
    em_andamento: ['Em andamento', 'badge-prog'],
    finalizada: ['Finalizado', 'badge-warn'],
    assinada: ['Assinado', 'badge-info'],
    aprovada: ['Aprovado', 'badge-ok'],
  };
  // Guarda usada nos handlers de edição: bloqueia salvar quando travada.
  function travadoAviso() {
    if (imovelTravada(atual)) {
      const s = statusVis(atual);
      toast('Vistoria ' + (STATUS_VIS[s] ? STATUS_VIS[s][0].toLowerCase() : s) + ' — somente leitura');
      return true;
    }
    return false;
  }
  // Espelho: cria uma NOVA vistoria a partir desta (mesmos dados do imóvel e
  // estrutura), com numeração/registro novos, status "em andamento" e sem
  // assinaturas/aprovações. Usado depois que a vistoria foi assinada/aprovada.
  async function espelhoImovel() {
    if (!(await confirmar(
      'Criar uma NOVA vistoria a partir desta (mesmo imóvel e estrutura)?\n\n'
      + 'A nova entra como "Em andamento", com numeração nova e sem assinaturas.',
      { titulo: 'Nova vistoria (espelho)', okLabel: 'Criar' }))) return;
    const base = JSON.parse(JSON.stringify(atual));
    const novo = {
      ...base,
      id: uid(),
      status: 'em_andamento',
      assinaturas: { locadora: null, locataria: null, vistoriador: null, testemunha1: null, testemunha2: null },
      aprovacoes: [],
      criadoEm: new Date().toISOString(),
      espelhoDe: atual.id,
    };
    delete novo.comparaVistoriaId;
    delete novo.demanda;
    await DB.salvar(novo);
    atual = novo;
    toast('Nova vistoria criada — numeração nova');
    nav('/v/' + novo.id);
  }

  function pendenciasImovel(v) {
    const p = [];
    if (!(v.codigoImovel || '').trim() && !(v.endereco || '').trim()) p.push('Código/endereço do imóvel não informado');
    if (!(v.dataVistoria || '').trim()) p.push('Data da vistoria não informada');
    const ambs = v.ambientes || [];
    if (!ambs.length) p.push('Nenhum ambiente lançado');
    let semFoto = 0, ncSemFoto = 0, semResp = 0;
    ambs.forEach((a) => (a.itens || []).forEach((it) => {
      const temFoto = (it.fotos || []).length > 0;
      if (!temFoto) semFoto++;
      if (it.conformidade === 'NaoConforme') {
        if (!temFoto) ncSemFoto++;
        if (!(it.responsavel || '').trim()) semResp++;
      }
    }));
    if (ncSemFoto) p.push(ncSemFoto + ' não conformidade(s) sem foto');
    if (semResp) p.push(semResp + ' não conformidade(s) sem responsável');
    if (semFoto) p.push(semFoto + ' item(ns) sem foto');
    const meds = (v.resumo && v.resumo.medidores) || [];
    const medSemFoto = meds.filter((m) => !((m.fotos || []).length)).length;
    if (medSemFoto) p.push(medSemFoto + ' medidor(es) sem foto');
    return p;
  }

  function telaHubImovel() {
    const ambs = atual.ambientes || [];
    const nItens = ambs.reduce((s, a) => s + (a.itens || []).length, 0);
    const status = statusVis(atual);
    const travada = imovelTravada(atual);
    const eu = (Auth.atual() || {}).id;
    const jaAprovei = (atual.aprovacoes || []).some((a) => a.por === eu);
    const podeFin = Auth.pode('finalizar_exportar');
    const [stLabel, stClass] = STATUS_VIS[status] || STATUS_VIS.em_andamento;
    const tipoLabel = TERMO_LABEL_DE(atual);
    const stI = estatisticasImovel(atual);
    const titulo = [atual.codigoImovel, atual.areaLocada].filter(Boolean).join(' · ') || atual.endereco || 'Vistoria de imóvel';
    root().innerHTML = `${barra(titulo, '/vistorias')}
      <main class="container">
        <div class="hub-head"><div class="muted">${esc(atual.locataria || '')} · ${esc(tipoLabel)}</div>
          <span class="badge ${stClass}">${stLabel}</span></div>
        ${travada ? `<div class="aprovado-box">🔒 Vistoria ${esc(stLabel.toLowerCase())} — somente leitura. Use <b>Nova vistoria (espelho)</b> para iniciar outra.</div>` : ''}
        ${(atual.aprovacoes || []).length ? `<div class="aprovado-box">✔ Documento aprovado por ${esc((atual.aprovacoes || []).map((a) => a.nome).join(', '))}</div>` : ''}
        <div class="resumo-mini"><div><b>${ambs.length}</b><span>ambientes</span></div><div><b>${nItens}</b><span>itens</span></div>
          <div><b>${stI.conforme}</b><span>conformes</span></div><div><b>${stI.naoConforme}</b><span>não conf.</span></div></div>
        <button class="btn btn-primary btn-block btn-xl" data-go="/v/${atual.id}/amb">🏠 Ambientes</button>
        <div class="hub-grid">
          <button class="card hub-tile" data-go="/v/${atual.id}/resumo">🔑<span>Chaves e Medidores</span></button>
          <button class="card hub-tile" data-go="/v/${atual.id}/galeria">🖼️<span>Galeria</span></button>
          <button class="card hub-tile" data-go="/v/${atual.id}/midia">📎<span>Mídia extra</span></button>
          <button class="card hub-tile" data-go="/v/${atual.id}/assinaturas">✍️<span>Assinaturas</span></button>
          <button class="card hub-tile" data-go="/v/${atual.id}/cabecalho">⚙️<span>Cabeçalho</span></button>
          ${Auth.pode('gerenciar_usuarios') ? '<button class="card hub-tile" data-go="/config-termo">📐<span>Config. do termo</span></button>' : ''}
          ${podeFin ? `<button class="card hub-tile" id="im-pdf">📄<span>Gerar PDF</span></button>` : ''}
          ${(Auth.pode('abrir_os') || Auth.pode('gerir_os')) && stI.naoConforme ? `<button class="card hub-tile" id="im-gerar-os">🧰<span>Gerar OS (${stI.naoConforme})</span></button>` : ''}
        </div>
        <div class="hub-actions">
          ${status === 'em_andamento' && podeFin ? `<button class="btn btn-ghost" id="im-finalizar">Finalizar</button>` : ''}
          ${status === 'finalizada' && podeFin ? `<button class="btn btn-primary" id="im-assinar">Marcar como assinada</button>` : ''}
          ${(status === 'finalizada' || status === 'assinada') && podeFin ? `<button class="btn btn-ghost" id="im-reabrir">Reabrir</button>` : ''}
          ${status === 'assinada' && Auth.pode('aprovar') ? `<button class="btn btn-ok" id="im-aprovar">Aprovar documento</button>` : ''}
          ${status === 'aprovada' && jaAprovei ? `<button class="btn btn-ghost" id="im-retirar">Retirar aprovação</button>` : ''}
          ${travada && podeFin ? `<button class="btn btn-primary" id="im-espelho">🪞 Nova vistoria (espelho)</button>` : ''}
          <button class="btn btn-danger-ghost" id="im-excluir">Excluir</button>
        </div>
      </main>`;
    bindGo();
    bindBack();
    const pdf = document.getElementById('im-pdf');
    if (pdf) pdf.onclick = () => gerarPDFImovel();
    const gos = document.getElementById('im-gerar-os');
    if (gos) gos.onclick = () => gerarOSDaVistoria(atual);
    const fin = document.getElementById('im-finalizar');
    if (fin) fin.onclick = async () => {
      const pend = pendenciasImovel(atual);
      if (pend.length && !(await confirmar(
        'Antes de finalizar, confira as pendências:\n\n• ' + pend.join('\n• ') + '\n\nFinalizar mesmo assim?',
        { titulo: 'Pendências da vistoria', okLabel: 'Finalizar assim mesmo' }))) return;
      atual.status = 'finalizada';
      await persistir();
      // Veio de uma demanda? Ao finalizar, conclui a demanda (igual ao predial).
      if (atual.demanda && atual.demanda.id) {
        try { await Auth.client().from('demandas').update({ status: 'concluida' }).eq('id', atual.demanda.id); } catch (e) {}
      }
      router();
    };
    const ass = document.getElementById('im-assinar');
    if (ass) ass.onclick = async () => {
      const a = atual.assinaturas || {};
      const temAlguma = ['locadora', 'locataria', 'vistoriador', 'testemunha1', 'testemunha2']
        .some((k) => a[k] && (a[k].imagemAssinatura || (a[k].nome || '').trim()));
      const aviso = temAlguma ? '' : '\n\n⚠ Nenhuma assinatura foi registrada ainda.';
      if (!(await confirmar(
        'Marcar a vistoria como ASSINADA?' + aviso + '\n\nDepois de assinada ela fica travada (somente leitura).',
        { titulo: 'Marcar como assinada', okLabel: 'Marcar assinada' }))) return;
      atual.status = 'assinada';
      await persistir();
      router();
    };
    const reab = document.getElementById('im-reabrir');
    if (reab) reab.onclick = async () => {
      if (!(await confirmar('Reabrir a vistoria para edição? Ela volta para "Em andamento".',
        { titulo: 'Reabrir vistoria', okLabel: 'Reabrir' }))) return;
      atual.status = 'em_andamento';
      await persistir();
      router();
    };
    const apr = document.getElementById('im-aprovar');
    if (apr) apr.onclick = async () => {
      const u = Auth.atual() || {};
      atual.aprovacoes = atual.aprovacoes || [];
      const pend = pendenciasImovel(atual);
      const resumo = `Itens: ${stI.total} · Não conformes: ${stI.naoConforme}`;
      const aviso = pend.length ? `\n\n⚠ Pendências:\n• ${pend.join('\n• ')}` : '';
      if (!(await confirmar(
        `Aprovar este documento oficialmente?\n\n${resumo}${aviso}\n\nSeu nome e a data ficarão registrados no relatório. Depois de aprovado, tudo fica travado.`,
        { titulo: 'Aprovar documento', okLabel: 'Aprovar' }))) return;
      atual.aprovacoes.push({ por: u.id, nome: u.nome || u.email || 'Aprovador', em: new Date().toISOString() });
      atual.status = 'aprovada';
      await persistir();
      router();
    };
    const ret = document.getElementById('im-retirar');
    if (ret) ret.onclick = async () => {
      const u = Auth.atual() || {};
      if (!(await confirmar('Retirar sua aprovação deste documento?', { titulo: 'Retirar aprovação', okLabel: 'Retirar' }))) return;
      atual.aprovacoes = (atual.aprovacoes || []).filter((a) => a.por !== u.id);
      // Sem aprovações restantes, volta para "assinada".
      if (!atual.aprovacoes.length) atual.status = 'assinada';
      await persistir();
      router();
    };
    const esp = document.getElementById('im-espelho');
    if (esp) esp.onclick = () => espelhoImovel();
    document.getElementById('im-excluir').onclick = async () => {
      if (!(await confirmar('Excluir esta vistoria?', { titulo: 'Excluir vistoria', okLabel: 'Excluir', perigo: true }))) return;
      const r = await Sync.excluirNuvem(atual.id);
      if (r && r.ok === false && r.erro) return toast('Não foi possível excluir na nuvem (sem permissão?).');
      await DB.excluir(atual.id); atual = null; nav('/vistorias');
    };
  }

  function telaAmbientes() {
    const ambs = atual.ambientes || [];
    const num = numerarImovel(atual);
    const cards = ambs
      .map((a) => {
        const si = num.sistemas.indexOf(a.sistema || 'GERAL') + 1;
        const ai = ambs.filter((x) => (x.sistema || 'GERAL') === (a.sistema || 'GERAL')).indexOf(a) + 1;
        return `
      <div class="card user-row" data-go="/v/${atual.id}/amb/${a.id}">
        <div class="ur-info"><b>🏠 ${si}.${ai} ${esc(a.nome)}</b>
          <div class="muted">${esc(a.sistema || 'GERAL')} · ${(a.itens || []).length} item(ns) · ${(a.itens || []).reduce((s, it) => s + ((it.fotos || []).length || 1), 0)} registro(s)</div></div>
        <span class="tag" style="--c:#1C4F9A">Abrir ›</span>
      </div>`;
      })
      .join('');
    root().innerHTML = `${barra('Ambientes', `/v/${atual.id}`)}
      <main class="container">
        <p class="muted">Cada ambiente pertence a um sistema construtivo e tem seus itens (piso, parede, etc.) com grau, conformidade e fotos.</p>
        <button class="btn btn-primary btn-block btn-lg" id="novo-amb">+ Novo ambiente</button>
        ${ambs.length ? cards : '<p class="muted center">Nenhum ambiente ainda.</p>'}
      </main>`;
    bindGo();
    bindBack();
    document.getElementById('novo-amb').onclick = async () => {
      if (travadoAviso()) return;
      const nome = await pedirTexto('Nome do ambiente:', { titulo: 'Novo ambiente', placeholder: 'Ex.: Sala, Cozinha, Quarto 1' });
      if (!nome) return;
      atual.ambientes = atual.ambientes || [];
      // Herda o sistema do último ambiente criado (quase sempre GERAL).
      const ult = atual.ambientes[atual.ambientes.length - 1];
      const a = { id: uid(), nome, sistema: (ult && ult.sistema) || 'GERAL', itens: [] };
      atual.ambientes.push(a);
      await persistir();
      nav('/v/' + atual.id + '/amb/' + a.id);
    };
  }

  function telaAmbiente(ambId) {
    const amb = (atual.ambientes || []).find((a) => a.id === ambId);
    if (!amb) { toast('Ambiente não encontrado'); return nav('/v/' + atual.id + '/amb'); }
    const num = numerarImovel(atual);
    const opcoesSis = sistemasDaVistoria(atual);
    const linhas = (amb.itens || [])
      .map((it) => {
        const foto = fotoThumb(it.fotos && it.fotos[0]) || '';
        const nc = it.conformidade === 'NaoConforme';
        const nf = (it.fotos || []).length;
        return `
      <div class="sub-row" data-go="/v/${atual.id}/amb/${ambId}/item/${it.id}">
        ${foto ? `<img class="ir-foto" loading="lazy" decoding="async" src="${foto}">` : '<div class="ir-foto vazio">—</div>'}
        <div class="ir-info"><div class="ir-sub">${esc(num.mapa[it.id] || '')} ${esc(it.nome)}</div>
          <div class="muted">${nc ? '✕ Não conforme' + (it.responsavel ? ' · ' + esc(it.responsavel) : '') : '✓ Conforme'}${nf ? ' · ' + nf + ' foto(s)' : ''}</div></div>
        ${it.classificacao ? `<span class="tag" style="--c:${corClassificacao(atual, it.classificacao)}">${esc(rotuloClassificacao(atual, it.classificacao))}</span>` : ''}
      </div>`;
      })
      .join('');
    root().innerHTML = `${barra(amb.nome, `/v/${atual.id}/amb`)}
      <main class="container">
        ${opcoesSis.length > 1 ? campoSel('amb-sistema', 'Sistema construtivo', amb.sistema || opcoesSis[0], opcoesSis) : ''}
        ${amb.duplicadoDe ? '<p class="muted" style="background:#fff7e6;border:1px solid #f0c674;border-radius:8px;padding:8px">⚠️ Ambiente duplicado — revise os itens e tire as fotos (as fotos não são copiadas).</p>' : ''}
        <div class="hub-actions" style="margin-top:4px">
          <button class="btn btn-ghost btn-sm" id="amb-ren">Renomear</button>
          <button class="btn btn-ghost btn-sm" id="amb-dup">Duplicar</button>
          <button class="btn btn-danger-ghost btn-sm" id="amb-del">Excluir ambiente</button>
        </div>
        <button class="btn btn-primary btn-block btn-lg" data-go="/v/${atual.id}/amb/${ambId}/item">+ Novo item</button>
        <h2 class="section-title">Itens (${(amb.itens || []).length})</h2>
        ${(amb.itens || []).length ? linhas : '<p class="muted center">Nenhum item ainda.</p>'}
      </main>`;
    bindGo();
    bindBack();
    const selSis = document.getElementById('amb-sistema');
    if (selSis) selSis.onchange = async (e) => { amb.sistema = e.target.value; await persistir(); telaAmbiente(ambId); };
    document.getElementById('amb-ren').onclick = async () => {
      const n = await pedirTexto('Nome do ambiente:', { titulo: 'Renomear', valor: amb.nome });
      if (!n) return;
      amb.nome = n; await persistir(); telaAmbiente(ambId);
    };
    // Duplicar ambiente com os itens (SEM as fotos), p/ ambientes parecidos (#2).
    document.getElementById('amb-dup').onclick = async () => {
      if (travadoAviso && travadoAviso()) return;
      const nome = await pedirTexto('Nome do novo ambiente:', { titulo: 'Duplicar ambiente', valor: amb.nome + ' (cópia)' });
      if (!nome) return;
      const novo = {
        id: uid(), nome, sistema: amb.sistema, duplicadoDe: amb.nome,
        itens: (amb.itens || []).map((it) => ({ ...JSON.parse(JSON.stringify(it)), id: uid(), fotos: [] })),
      };
      atual.ambientes = atual.ambientes || [];
      const idx = atual.ambientes.findIndex((a) => a.id === ambId);
      atual.ambientes.splice(idx + 1, 0, novo);
      await persistir();
      toast('Ambiente duplicado (sem as fotos)');
      nav('/v/' + atual.id + '/amb/' + novo.id);
    };
    document.getElementById('amb-del').onclick = async () => {
      if (!(await confirmar('Excluir este ambiente e seus itens?', { titulo: 'Excluir ambiente', okLabel: 'Excluir', perigo: true }))) return;
      atual.ambientes = (atual.ambientes || []).filter((a) => a.id !== ambId);
      await persistir(); nav('/v/' + atual.id + '/amb');
    };
  }

  function telaItemImovel(ambId, itemId) {
    const amb = (atual.ambientes || []).find((a) => a.id === ambId);
    if (!amb) { toast('Ambiente não encontrado'); return nav('/v/' + atual.id + '/amb'); }
    const info = infoTipo(atual);
    const escala = escalaDe(atual);
    const resps = responsaveisDe(atual);
    const existente = itemId ? (amb.itens || []).find((i) => i.id === itemId) : null;
    const it = existente ? JSON.parse(JSON.stringify(existente)) : {
      id: uid(), nome: '',
      conformidade: info.conformidadePadrao || 'Conforme',
      responsavel: info.conformidadePadrao === 'NaoConforme' ? (info.responsavelPadrao || '') : '',
      classificacao: '', descricao: '', fotos: [],
    };
    let aberta = null; // id da foto com o painel de avaliação aberto

    // Chips reutilizáveis: conformidade, escala e responsabilidade.
    const chipsConf = (val, attr) => `
      <div class="chips" ${attr}>
        <button type="button" class="chip ${val !== 'NaoConforme' ? 'sel' : ''}" data-c="Conforme" style="--c:#16a34a">✓ Conforme</button>
        <button type="button" class="chip ${val === 'NaoConforme' ? 'sel' : ''}" data-c="NaoConforme" style="--c:#dc2626">✕ Não Conforme</button>
      </div>`;
    const chipsEscala = (val, attr) => (!escala.valores.length ? '' : `
      <span class="field-label">${escala.rotulo}</span>
      <div class="chips" ${attr}>
        ${escala.valores.map((e) => `<button type="button" class="chip ${val === e.chave ? 'sel' : ''}" data-e="${esc(e.chave)}" style="--c:${e.cor}">${esc(e.nome)}</button>`).join('')}
      </div>`);
    const chipsResp = (val, attr) => `
      <span class="field-label">Responsabilidade <b class="obrig">obrigatória</b></span>
      <div class="chips" ${attr}>
        ${resps.map((rr) => `<button type="button" class="chip ${val === rr ? 'sel' : ''}" data-r="${esc(rr)}" style="--c:#1C4F9A">${esc(rr)}</button>`).join('')}
      </div>`;

    const render = () => {
      const nc = it.conformidade === 'NaoConforme';
      const fotos = it.fotos || [];
      const blocosFoto = fotos.map((f, i) => {
        const fnc = (f.conformidade || it.conformidade) === 'NaoConforme';
        const ab = aberta === f.id;
        return `
        <div class="foto-card ${ab ? 'aberta' : ''}">
          <div class="foto-card-top" data-abrir="${f.id}">
            <img loading="lazy" decoding="async" src="${fotoThumb(f)}">
            <div class="foto-card-info">
              <b>Foto ${i + 1}</b>
              <div class="muted">${fnc ? '✕ Não conforme' + ((f.responsavel || it.responsavel) ? ' · ' + esc(f.responsavel || it.responsavel) : '') : '✓ Conforme'}${f.classificacao ? ' · ' + esc(rotuloClassificacao(atual, f.classificacao)) : ''}</div>
              ${carimboFoto(f) ? `<div class="muted foto-carimbo">${esc(carimboFoto(f))}</div>` : ''}
              ${f.descricao ? `<div class="muted">${esc(f.descricao.slice(0, 50))}</div>` : ''}
            </div>
            <span class="foto-card-seta">${ab ? '▾' : '›'}</span>
          </div>
          ${ab ? `
          <div class="foto-card-corpo">
            ${chipsConf(f.conformidade || it.conformidade, `data-fconf="${f.id}"`)}
            ${fnc ? chipsResp(f.responsavel || it.responsavel, `data-fresp="${f.id}"`) : ''}
            ${chipsEscala(f.classificacao, `data-fesc="${f.id}"`)}
            <span class="field-label">Descrição desta foto</span>
            <textarea data-fdesc="${f.id}" rows="2" placeholder="Escreva só o que a foto não mostra">${esc(f.descricao || '')}</textarea>
            <button type="button" class="btn btn-ghost btn-sm btn-block" data-fedit="${f.id}">✏️ Editar / marcar foto</button>
            <button type="button" class="btn btn-danger-ghost btn-sm btn-block" data-fdel="${f.id}">Remover foto</button>
          </div>` : ''}
        </div>`;
      }).join('');

      root().innerHTML = `${barra(existente ? 'Editar item' : 'Novo item', `/v/${atual.id}/amb/${ambId}`)}
      <main class="container form-item">
        <section class="bloco"><h3>${esc(amb.sistema || 'GERAL')} / ${esc(amb.nome)}</h3></section>
        <section class="bloco"><h3>Item</h3>
          <input class="modal-input" id="im-item-nome" list="itens-sug" value="${esc(it.nome)}" placeholder="Ex.: Piso, Parede, Tomada...">
          <datalist id="itens-sug">${ITENS_SUG.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        </section>

        ${it.fotoRef ? `<section class="bloco comparativo-antes"><h3>Antes (${it.fotoRef.origem === 'intermediaria' ? 'vistoria intermediária' : 'vistoria inicial'})${it.revisitar ? ' · <b class="obrig">revisitar</b>' : ''}</h3>
          <div class="fotos-row"><div class="foto-thumb"><img loading="lazy" decoding="async" src="${fotoThumb(it.fotoRef)}"></div></div>
          <p class="muted">Tire a mesma foto agora (mesmo enquadramento) e registre em "Fotos" abaixo.</p></section>`
        : (atual.comparaVistoriaId && existente ? `<section class="bloco comparativo-antes"><h3>Item novo (não constava na inicial)</h3>
          <p class="muted">Registrado apenas na vistoria final.</p></section>` : '')}

        <section class="bloco"><h3>${it.fotoRef ? 'Avaliação (depois)' : 'Avaliação do item'}</h3>
          <p class="muted">${fotos.length ? 'Vale para as fotos que não tiverem avaliação própria.' : 'Item sem foto conta como uma avaliação.'}</p>
          ${chipsConf(it.conformidade, 'id="im-conf"')}
          ${nc ? chipsResp(it.responsavel, 'id="im-resp"') : ''}
          ${chipsEscala(it.classificacao, 'id="im-escala"')}
        </section>

        <section class="bloco"><h3>Observação do item</h3>
          <textarea id="im-desc" rows="3" placeholder="Escreva só o que as fotos não mostram">${esc(it.descricao || '')}</textarea>
        </section>

        <section class="bloco"><h3>Fotos (${fotos.length}/${MAX_FOTOS_ITEM})</h3>
          <p class="muted">Saem lado a lado no relatório, com o mesmo código. Toque numa foto para avaliá-la.</p>
          ${blocosFoto || '<p class="muted center">Sem foto.</p>'}
          <input type="file" id="im-inp" accept="image/*" multiple hidden>
          ${fotos.length < MAX_FOTOS_ITEM ? '<div class="row" style="gap:8px"><button type="button" class="btn btn-foto btn-lg" style="flex:1" id="im-addfoto">📷 Câmera</button><button type="button" class="btn btn-ghost btn-lg" style="flex:1" id="im-galfoto">🖼️ Galeria</button></div>' : '<p class="muted center">Limite de 5 fotos atingido.</p>'}
        </section>

        <div class="acoes-fixas">
          ${existente ? '<button class="btn btn-danger-ghost btn-lg" id="im-del">Excluir</button>' : ''}
          <button class="btn btn-ok btn-lg" id="im-salvar-item">Salvar</button>
        </div>
      </main>`;
      bindBack();

      // Lê os campos livres antes de qualquer re-render.
      const capturar = () => {
        const n = document.getElementById('im-item-nome'); if (n) it.nome = n.value.trim();
        const d = document.getElementById('im-desc'); if (d) it.descricao = d.value;
        (it.fotos || []).forEach((f) => {
          const t = root().querySelector(`[data-fdesc="${f.id}"]`);
          if (t) f.descricao = t.value;
        });
      };
      const foto = (id) => (it.fotos || []).find((f) => f.id === id);

      // --- avaliação do item ---
      root().querySelectorAll('#im-conf .chip').forEach((c) => {
        c.onclick = () => {
          capturar();
          it.conformidade = c.dataset.c;
          // Não conforme exige responsabilidade; já entra com o padrão do tipo.
          it.responsavel = it.conformidade === 'NaoConforme' ? (it.responsavel || info.responsavelPadrao || resps[0]) : '';
          render();
        };
      });
      root().querySelectorAll('#im-resp .chip').forEach((c) => { c.onclick = () => { capturar(); it.responsavel = c.dataset.r; render(); }; });
      root().querySelectorAll('#im-escala .chip').forEach((c) => { c.onclick = () => { capturar(); it.classificacao = it.classificacao === c.dataset.e ? '' : c.dataset.e; render(); }; });

      // --- avaliação por foto ---
      root().querySelectorAll('[data-abrir]').forEach((b) => {
        b.onclick = () => { capturar(); aberta = aberta === b.dataset.abrir ? null : b.dataset.abrir; render(); };
      });
      root().querySelectorAll('[data-fconf] .chip').forEach((c) => {
        c.onclick = () => {
          capturar();
          const f = foto(c.parentElement.dataset.fconf); if (!f) return;
          f.conformidade = c.dataset.c;
          f.responsavel = f.conformidade === 'NaoConforme' ? (f.responsavel || it.responsavel || info.responsavelPadrao || resps[0]) : '';
          render();
        };
      });
      root().querySelectorAll('[data-fresp] .chip').forEach((c) => {
        c.onclick = () => { capturar(); const f = foto(c.parentElement.dataset.fresp); if (f) f.responsavel = c.dataset.r; render(); };
      });
      root().querySelectorAll('[data-fesc] .chip').forEach((c) => {
        c.onclick = () => {
          capturar(); const f = foto(c.parentElement.dataset.fesc); if (!f) return;
          f.classificacao = f.classificacao === c.dataset.e ? '' : c.dataset.e; render();
        };
      });
      root().querySelectorAll('[data-fdel]').forEach((b) => {
        b.onclick = () => { capturar(); it.fotos = (it.fotos || []).filter((f) => f.id !== b.dataset.fdel); aberta = null; render(); };
      });
      // Editor de foto (caneta/marcação, recorte) — #3.
      root().querySelectorAll('[data-fedit]').forEach((b) => {
        b.onclick = () => {
          capturar();
          const f = (it.fotos || []).find((x) => x.id === b.dataset.fedit);
          if (!f) return;
          abrirEditorFoto(f.url, (novoURL) => { f.url = novoURL; aberta = f.id; render(); });
        };
      });

      // --- fotos ---
      const add = document.getElementById('im-addfoto');
      if (add) add.onclick = () => { const inp = document.getElementById('im-inp'); inp.setAttribute('capture', 'environment'); inp.click(); };
      const galBtn = document.getElementById('im-galfoto');
      if (galBtn) galBtn.onclick = () => { const inp = document.getElementById('im-inp'); inp.removeAttribute('capture'); inp.click(); }; // galeria
      document.getElementById('im-inp').onchange = async (e) => {
        if (!e.target.files.length) return;
        capturar(); toast('Processando foto...');
        try {
          const urls = await ImageUtil.comprimirVarios(e.target.files);
          // Rastreabilidade: carimba data/hora e GPS (best-effort) na hora do registro.
          const capturadaEm = new Date().toISOString();
          const geo = await capturarGeo();
          const espaco = MAX_FOTOS_ITEM - (it.fotos || []).length;
          if (urls.length > espaco) toast(`Só cabem mais ${espaco} foto(s) neste item`);
          urls.slice(0, espaco).forEach((u) => it.fotos.push({
            id: uid(), url: u,
            conformidade: it.conformidade,
            responsavel: it.conformidade === 'NaoConforme' ? (it.responsavel || info.responsavelPadrao || '') : '',
            classificacao: it.classificacao || '', descricao: '',
            capturadaEm, geo: geo ? { latitude: geo.latitude, longitude: geo.longitude, precisaoM: geo.precisaoM } : null,
          }));
          render();
        } catch (err) { toast('Erro ao processar foto'); }
        e.target.value = '';
      };

      const del = document.getElementById('im-del');
      if (del) del.onclick = async () => {
        if (!(await confirmar('Excluir este item?', { titulo: 'Excluir item', okLabel: 'Excluir', perigo: true }))) return;
        amb.itens = (amb.itens || []).filter((i) => i.id !== it.id);
        await persistir(); nav('/v/' + atual.id + '/amb/' + ambId);
      };

      document.getElementById('im-salvar-item').onclick = async (ev) => {
        if (travadoAviso()) return;
        const btn = ev.currentTarget;
        if (btn.dataset.salvando === '1') return; // evita duplo toque (duplicidade) — #5
        capturar();
        if (!it.nome) return toast('Informe o item');
        // Responsabilidade é obrigatória sempre que houver não conformidade.
        if (it.conformidade === 'NaoConforme' && !it.responsavel) return toast('Escolha a responsabilidade da não conformidade');
        const semResp = (it.fotos || []).find((f) => (f.conformidade || it.conformidade) === 'NaoConforme' && !(f.responsavel || it.responsavel));
        if (semResp) { aberta = semResp.id; render(); return toast('Escolha a responsabilidade da foto não conforme'); }
        // Feedback imediato: trava o botão e mostra "Salvando..." enquanto grava.
        btn.dataset.salvando = '1'; btn.disabled = true; btn.textContent = 'Salvando...';
        amb.itens = amb.itens || [];
        const idx = amb.itens.findIndex((i) => i.id === it.id);
        if (idx >= 0) amb.itens[idx] = it; else amb.itens.push(it);
        try { await persistir(); } catch (e) { btn.dataset.salvando = ''; btn.disabled = false; btn.textContent = 'Salvar'; return toast('Erro ao salvar'); }
        toast('Item salvo'); nav('/v/' + atual.id + '/amb/' + ambId);
      };
    };
    render();
  }

  function telaResumoImovel() {
    atual.resumo = atual.resumo || {};
    const r = atual.resumo;
    let chaves = JSON.parse(JSON.stringify(r.chaves || []));
    let medidores = JSON.parse(JSON.stringify(r.medidores || []));

    const labelTipo = (t) => (MEDIDOR_TIPOS.find((x) => x[0] === t) || [, 'Medidor', '•'])[1];
    const iconeTipo = (t) => (MEDIDOR_TIPOS.find((x) => x[0] === t) || [, , '•'])[2];
    // Nº do medidor dentro do seu tipo (Energia 1, Energia 2, Água 1...).
    const ordemNoTipo = (m, i) => medidores.slice(0, i + 1).filter((x) => x.tipo === m.tipo).length;

    const render = () => {
      const linhasChaves = chaves.map((c, i) => `
        <div class="chave-bloco">
          <div class="chave-row">
            <input class="chave-qtd" data-ch-qtd="${i}" value="${esc(c.quantidade || '')}" inputmode="numeric" placeholder="1">
            <input class="chave-desc" data-ch-desc="${i}" value="${esc(c.descricao || '')}" placeholder="Ex.: Chave do portão de entrada">
            <button type="button" class="chave-del" data-ch-del="${i}">✕</button>
          </div>
          <div class="fotos-row">${(c.fotos || []).map((f, fi) => `<div class="foto-thumb"><img loading="lazy" decoding="async" src="${fotoThumb(f)}"><button type="button" class="foto-edit" data-ch-fedit="${i}:${fi}">✏️</button><button type="button" class="foto-del" data-ch-fdel="${i}:${fi}">✕</button></div>`).join('')}</div>
          <input type="file" id="ch-${i}-foto-inp" accept="image/*" multiple hidden>
          <div class="row" style="gap:8px">
            <button type="button" class="btn btn-foto btn-sm" style="flex:1" data-ch-foto="cam:${i}">📷 Foto (opcional)</button>
            <button type="button" class="btn btn-ghost btn-sm" style="flex:1" data-ch-foto="gal:${i}">🖼️ Galeria</button>
          </div>
        </div>`).join('');

      const blocosMed = medidores.map((m, i) => {
        const priv = m.origem === 'privativo';
        const un = unidadeMedidor(m.tipo);
        const optSel = (v0, arr) => {
          const base = arr.slice();
          if (v0 && !base.includes(v0)) base.unshift(v0); // preserva valor antigo (texto livre)
          return [['', '— selecione —']].concat(base.map((o) => [o, o]));
        };
        const campos = MEDIDOR_CAMPOS
          .filter(([, , escopo]) => escopo === 'sempre' || !priv) // AA1: privativo não abre concessionária/código
          .map(([k, l]) => {
            if (k === 'leitura') return campo('md-' + i + '-' + k, l + (un ? ' (' + un + ')' : ''), m[k] || '', 'text', 'Ex.: 12345' + (un ? ' ' + un : ''), 'inputmode="decimal"');
            // Reunião: Classificação e Situação viram seletor (escolha cadastrada).
            if (k === 'classificacao') return campoSel('md-' + i + '-' + k, l, m[k] || '', optSel(m[k], medClassifOpts(m)));
            if (k === 'situacao') return campoSel('md-' + i + '-' + k, l, m[k] || '', optSel(m[k], MED_SITUACAO));
            return campo('md-' + i + '-' + k, l, m[k] || '');
          }).join('');
        return `
        <section class="bloco medidor-bloco">
          <div class="medidor-top">
            <h3>${iconeTipo(m.tipo)} Medidor de ${labelTipo(m.tipo)} ${ordemNoTipo(m, i)}</h3>
            <button type="button" class="btn btn-danger-ghost btn-sm" data-md-del="${i}">Remover</button>
          </div>
          ${campoSel('md-' + i + '-origem', 'Tipo do medidor', m.origem || 'concessionaria',
            [['concessionaria', 'Concessionária'], ['privativo', 'Medidor privado interno dedicado à área locada']])}
          ${priv ? '<p class="muted" style="margin:-6px 0 12px">Medidor privativo: sem concessionária e sem código de cliente.</p>' : ''}
          ${campos}
          <span class="field-label">Foto do medidor (número e leitura)</span>
          <div class="fotos-row">${(m.fotos || []).map((f, fi) => `<div class="foto-thumb"><img loading="lazy" decoding="async" src="${fotoThumb(f)}"><button type="button" class="foto-edit" data-md-fedit="${i}:${fi}">✏️</button><button type="button" class="foto-del" data-md-fdel="${i}:${fi}">✕</button></div>`).join('') || '<span class="muted">Sem foto — recomendado registrar a leitura.</span>'}</div>
          <input type="file" id="md-${i}-foto-inp" accept="image/*" multiple hidden>
          <div class="row" style="gap:8px">
            <button type="button" class="btn btn-foto btn-sm" style="flex:1" data-md-foto="cam:${i}">📷 Câmera</button>
            <button type="button" class="btn btn-ghost btn-sm" style="flex:1" data-md-foto="gal:${i}">🖼️ Galeria</button>
          </div>
        </section>`;
      }).join('');

      root().innerHTML = `${barra('Chaves e Medidores', `/v/${atual.id}`)}
      <main class="container form-item">
        <section class="bloco"><h3>🔑 Chaves do imóvel</h3>
          <p class="muted">Quantidade e local de cada chave entregue. <b>Dica:</b> você pode lançar o <b>molho completo</b> numa linha só (ex.: quantidade + "Molho de chaves") com <b>uma foto do conjunto</b> — não precisa detalhar chave por chave.</p>
          <div class="chave-head"><span>Qtd.</span><span>Local da chave</span><span></span></div>
          ${linhasChaves || '<p class="muted center">Nenhuma chave lançada.</p>'}
          <button type="button" class="btn btn-ghost btn-block btn-sm" id="ch-add">+ Adicionar chave</button>
        </section>

        <h2 class="section-title">Medidores</h2>
        <p class="muted">Sem medidor de um tipo? Não adicione — o termo informa <b>N/A</b> automaticamente.</p>
        ${blocosMed}
        <section class="bloco"><h3>Adicionar medidor</h3>
          <div class="row">
            ${MEDIDOR_TIPOS.map(([k, l, ic]) => `<button type="button" class="btn btn-ghost btn-sm" data-md-add="${k}">${ic} ${l}</button>`).join('')}
          </div>
        </section>

        <div class="acoes-fixas"><button class="btn btn-ok btn-lg" id="rs-salvar">Salvar</button></div>
      </main>`;
      bindBack();

      // Lê o que está na tela antes de qualquer re-render, para não perder digitação.
      const capturar = () => {
        chaves.forEach((c, i) => {
          const q = document.querySelector(`[data-ch-qtd="${i}"]`);
          const d = document.querySelector(`[data-ch-desc="${i}"]`);
          if (q) c.quantidade = q.value.trim();
          if (d) c.descricao = d.value.trim();
        });
        medidores.forEach((m, i) => {
          const o = document.getElementById('md-' + i + '-origem');
          if (o) m.origem = o.value;
          MEDIDOR_CAMPOS.forEach(([k]) => {
            const el = document.getElementById('md-' + i + '-' + k);
            if (el) m[k] = el.value.trim();
          });
        });
      };

      document.getElementById('ch-add').onclick = () => { capturar(); chaves.push({ id: uid(), quantidade: '1', descricao: '', fotos: [] }); render(); };
      root().querySelectorAll('[data-ch-del]').forEach((b) => (b.onclick = () => { capturar(); chaves.splice(Number(b.dataset.chDel), 1); render(); }));
      // Foto (opcional) da chave — câmera x galeria (reunião 29/09).
      root().querySelectorAll('[data-ch-foto]').forEach((b) => (b.onclick = () => {
        const [modo, i] = b.dataset.chFoto.split(':');
        const inp = document.getElementById('ch-' + i + '-foto-inp');
        if (!inp) return;
        if (modo === 'cam') inp.setAttribute('capture', 'environment'); else inp.removeAttribute('capture');
        inp.click();
      }));
      chaves.forEach((c, i) => {
        const inp = document.getElementById('ch-' + i + '-foto-inp');
        if (inp) inp.onchange = async (e) => {
          if (!e.target.files.length) return;
          capturar(); toast('Processando foto...');
          try { const urls = await ImageUtil.comprimirVarios(e.target.files); (c.fotos = c.fotos || []).push(...urls.map((u) => ({ id: uid(), url: u }))); render(); }
          catch (err) { toast('Erro ao processar foto'); }
          e.target.value = '';
        };
      });
      root().querySelectorAll('[data-ch-fdel]').forEach((b) => (b.onclick = () => {
        capturar();
        const [ci, fi] = b.dataset.chFdel.split(':').map(Number);
        if (chaves[ci] && chaves[ci].fotos) chaves[ci].fotos.splice(fi, 1);
        render();
      }));
      root().querySelectorAll('[data-ch-fedit]').forEach((b) => (b.onclick = () => {
        capturar();
        const [ci, fi] = b.dataset.chFedit.split(':').map(Number);
        const f = chaves[ci] && chaves[ci].fotos && chaves[ci].fotos[fi];
        if (f) abrirEditorFoto(f.url, (u) => { f.url = u; render(); });
      }));
      root().querySelectorAll('[data-md-add]').forEach((b) => (b.onclick = () => {
        capturar();
        medidores.push({ id: uid(), tipo: b.dataset.mdAdd, origem: 'concessionaria', concessionaria: '', codigo: '', instalacao: '', numero: '', leitura: '', classificacao: '', situacao: '', fotos: [] });
        render();
      }));
      root().querySelectorAll('[data-md-del]').forEach((b) => (b.onclick = async () => {
        if (!(await confirmar('Remover este medidor?', { titulo: 'Remover medidor', okLabel: 'Remover', perigo: true }))) return;
        capturar(); medidores.splice(Number(b.dataset.mdDel), 1); render();
      }));
      // Trocar concessionária <-> privativo redesenha o bloco (AA1).
      medidores.forEach((m, i) => {
        const o = document.getElementById('md-' + i + '-origem');
        if (o) o.onchange = () => { capturar(); render(); };
      });
      // Foto do medidor (evidência da leitura) — câmera x galeria (reunião 29/09).
      root().querySelectorAll('[data-md-foto]').forEach((b) => (b.onclick = () => {
        const [modo, i] = b.dataset.mdFoto.split(':');
        const inp = document.getElementById('md-' + i + '-foto-inp');
        if (!inp) return;
        if (modo === 'cam') inp.setAttribute('capture', 'environment'); else inp.removeAttribute('capture');
        inp.click();
      }));
      medidores.forEach((m, i) => {
        const inp = document.getElementById('md-' + i + '-foto-inp');
        if (inp) inp.onchange = async (e) => {
          if (!e.target.files.length) return;
          capturar(); toast('Processando foto...');
          try { const urls = await ImageUtil.comprimirVarios(e.target.files); (m.fotos = m.fotos || []).push(...urls.map((u) => ({ id: uid(), url: u }))); render(); }
          catch (err) { toast('Erro ao processar foto'); }
          e.target.value = '';
        };
      });
      root().querySelectorAll('[data-md-fdel]').forEach((b) => (b.onclick = () => {
        capturar();
        const [mi, fi] = b.dataset.mdFdel.split(':').map(Number);
        if (medidores[mi] && medidores[mi].fotos) medidores[mi].fotos.splice(fi, 1);
        render();
      }));
      root().querySelectorAll('[data-md-fedit]').forEach((b) => (b.onclick = () => {
        capturar();
        const [mi, fi] = b.dataset.mdFedit.split(':').map(Number);
        const f = medidores[mi] && medidores[mi].fotos && medidores[mi].fotos[fi];
        if (f) abrirEditorFoto(f.url, (u) => { f.url = u; render(); });
      }));

      const gravarResumo = async () => {
        capturar();
        atual.resumo = {
          chaves: chaves.filter((c) => (c.descricao || '').trim() || (c.fotos || []).length),
          medidores,
          chavesTexto: chaves.filter((c) => (c.descricao || '').trim()).map((c) => `${c.quantidade || '1'} - ${c.descricao}`).join('\n'),
        };
        await persistir();
      };
      document.getElementById('rs-salvar').onclick = async () => {
        if (travadoAviso()) return;
        await gravarResumo(); toast('Salvo'); nav('/v/' + atual.id);
      };
      // Autosave: salva ao voltar (reunião 29/09 — não perder o que foi digitado).
      const bb = root().querySelector('[data-back]');
      if (bb) bb.onclick = async (ev) => { ev.preventDefault(); if (!imovelTravada(atual)) await gravarResumo(); nav('/v/' + atual.id); };
    };
    render();
  }

  function telaAssinaturasImovel() {
    atual.assinaturas = atual.assinaturas || {};
    const a = atual.assinaturas;
    const blocos = [['locadora', 'Representante da Locadora'], ['locataria', 'Representante da Locatária'], ['vistoriador', 'Vistoriador'], ['testemunha1', 'Testemunha 1'], ['testemunha2', 'Testemunha 2']];
    // Signatários do termo (assinatura FINAL/DocuSign) — lista com quantos forem.
    // Modelo (pedido do Paulo): cada bloco é a PARTE que assina (empresa OU pessoa
    // física), com um campo OPCIONAL de representante. No documento sai:
    //   NOME DA PARTE / "Representante: X" (só se houver) / Papel no contrato.
    // Assim PJ (com 1+ representantes) e PF (assina direto) usam o mesmo formato.
    const SIG_TITULOS = ['Locatária', 'Locadora', 'Locatário', 'Locador', 'Proprietário(a)', 'Fiador(a)', 'Testemunha', 'Interveniente', 'Outro'];
    // Converte papéis antigos ("Representante da Locatária" etc.) para o papel da PARTE.
    const mapPapel = (t) => { t = t || ''; if (/representante da locat/i.test(t)) return 'Locatária'; if (/representante da locad/i.test(t)) return 'Locadora'; if (/representante da empresa/i.test(t)) return ''; return t; };
    // Normaliza um signatário salvo (qualquer versão) para o modelo atual.
    const migrarSig = (s) => { s = s || {}; return s.empresa
      ? { nome: s.empresa, representante: s.representante || s.nome || '', documento: s.documento || '', titulo: mapPapel(s.titulo) }
      : { nome: s.nome || s.parte || '', representante: s.representante || '', documento: s.documento || '', titulo: mapPapel(s.titulo) }; };
    let sigs0 = (Array.isArray(atual.signatarios) && atual.signatarios.length) ? atual.signatarios.map(migrarSig) : [];
    if (!sigs0.length) {
      if (atual.locadora) sigs0.push({ nome: atual.locadora, representante: (atual.repLocadorObj && atual.repLocadorObj.nome) || '', documento: (atual.repLocadorObj && atual.repLocadorObj.doc) || '', titulo: 'Locadora' });
      if (atual.locataria) sigs0.push({ nome: atual.locataria, representante: (atual.repLocatarioObj && atual.repLocatarioObj.nome) || '', documento: (atual.repLocatarioObj && atual.repLocatarioObj.doc) || '', titulo: 'Locatária' });
    }
    const linhaSig = (s) => { s = s || {}; return `<div class="sig-row card" style="padding:10px;margin-bottom:8px">
      <input class="modal-input sig-nome" placeholder="Nome da parte (empresa OU pessoa que assina)" value="${esc(s.nome || '')}">
      <input class="modal-input sig-rep" placeholder="Representante (quem assina pela empresa) — deixe vazio se for pessoa física" value="${esc(s.representante || '')}" style="margin-top:6px">
      <input class="modal-input sig-doc" data-doc="1" inputmode="numeric" maxlength="18" placeholder="CPF / CNPJ" value="${esc(s.documento || '')}" style="margin-top:6px">
      <select class="sig-titulo" style="margin-top:6px;width:100%">${(s.titulo && !SIG_TITULOS.includes(s.titulo) ? [s.titulo].concat(SIG_TITULOS) : SIG_TITULOS).map((t) => `<option ${s.titulo === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <button type="button" class="btn btn-danger-ghost btn-sm sig-del" style="margin-top:6px">Remover</button>
    </div>`; };
    root().innerHTML = `${barra('Assinaturas', `/v/${atual.id}`)}
      <main class="container">
        <div class="os-destaque" style="background:#fff7e6;border:1px solid #f0c674;margin-bottom:10px">⚠️ A assinatura <b>in loco</b> é só um <b>visto</b> de quem acompanhou a vistoria — <b>não</b> vale como assinatura do termo. A que vale é a <b>final</b> (DocuSign/QualiSign), montada pelos <b>signatários</b> no fim desta tela.</div>
        <h2 class="section-title">1) Visto in loco (acompanhamento)</h2>
        <p class="ciencia">${esc((typeof MODELO_VRI !== 'undefined' && MODELO_VRI.cienciaInLoco) || 'As partes declaram estar cientes e assinam o presente Termo de Vistoria.')}</p>
        ${blocos.map(([k, t]) => {
          const s = a[k] || {};
          // Pré-preenche: representante (se presente) para locadora/locatária,
          // dados do vistoriador para o bloco do vistoriador.
          const rep = k === 'locadora' ? atual.repLocadorObj : k === 'locataria' ? atual.repLocatarioObj : null;
          const padraoNome = k === 'vistoriador' ? atual.vistoriador : (rep && rep.nome) || (k === 'locadora' ? atual.locadora : k === 'locataria' ? atual.locataria : '');
          const padraoDoc = (rep && rep.doc) || '';
          return `
          <h3 class="section-title">${t}</h3>
          ${campo('as-' + k + '-nome', 'Nome', s.nome || padraoNome)}
          ${campo('as-' + k + '-doc', k === 'locadora' ? 'CNPJ / CPF' : 'CPF', s.documento || padraoDoc, 'text', k === 'locadora' ? '00.000.000/0000-00' : '000.000.000-00', 'data-doc="1" inputmode="numeric" maxlength="18"')}
          <span class="field-label">Assinatura</span>
          <div class="sign-wrap"><canvas id="cv-${k}" class="sign-canvas"></canvas></div>
          <div class="row" style="gap:8px">
            <button class="btn btn-ghost btn-sm" data-desfazer="${k}">↶ Desfazer</button>
            <button class="btn btn-ghost btn-sm" data-limpar="${k}">Limpar</button>
            ${s.imagemAssinatura ? `<button class="btn btn-danger-ghost btn-sm" data-remover="${k}">Remover assinatura salva</button>` : ''}
          </div>
          ${s.imagemAssinatura ? `<div class="sign-prev"><span class="muted">Salva:</span><img src="${s.imagemAssinatura}"></div>` : ''}`;
        }).join('')}
        <h2 class="section-title">2) Signatários do termo (assinatura final — DocuSign/QualiSign)</h2>
        <p class="muted">Cada bloco é uma <b>parte</b> que assina. Se for <b>empresa</b>, ponha a razão social no nome e o <b>representante</b> no campo próprio (crie um bloco por representante — ex.: Joel e Rodrigo pela Estrutural). Se for <b>pessoa física</b>, preencha só o nome e deixe o representante vazio. No documento sai: <b>NOME DA PARTE</b> · <i>Representante: … (se houver)</i> · <b>papel</b>.</p>
        <div id="sig-list">${sigs0.map(linhaSig).join('')}</div>
        <button type="button" class="btn btn-ghost btn-block" id="sig-add">+ Adicionar signatário</button>
        <button class="btn btn-primary btn-block btn-lg" id="as-salvar" style="margin-top:12px">Salvar assinaturas</button>
      </main>`;
    bindBack();
    ligarMascaraDoc(root()); // máscara CPF/CNPJ
    // Signatários: adicionar/remover sem re-renderizar (preserva os rabiscos).
    const sigList = document.getElementById('sig-list');
    document.getElementById('sig-add').onclick = () => { sigList.insertAdjacentHTML('beforeend', linhaSig({})); ligarMascaraDoc(sigList); };
    sigList.addEventListener('click', (e) => { const b = e.target.closest('.sig-del'); if (b) b.closest('.sig-row').remove(); });
    const pads = {};
    blocos.forEach(([k]) => { pads[k] = SignaturePad(document.getElementById('cv-' + k)); });
    root().querySelectorAll('[data-desfazer]').forEach((b) => (b.onclick = () => pads[b.dataset.desfazer].desfazer()));
    root().querySelectorAll('[data-limpar]').forEach((b) => (b.onclick = () => pads[b.dataset.limpar].limpar()));
    // Remover a assinatura já salva (enquanto o termo está em conferência).
    root().querySelectorAll('[data-remover]').forEach((b) => (b.onclick = async () => {
      if (travadoAviso()) return;
      const k = b.dataset.remover;
      if (!(await confirmar('Remover a assinatura salva de "' + (blocos.find((x) => x[0] === k) || [, k])[1] + '"?', { titulo: 'Remover assinatura', okLabel: 'Remover', perigo: true }))) return;
      const prev = a[k] || {};
      a[k] = { nome: prev.nome || '', documento: prev.documento || '', imagemAssinatura: null, dataHora: null };
      await persistir();
      telaAssinaturasImovel();
    }));
    document.getElementById('as-salvar').onclick = async () => {
      if (travadoAviso()) return;
      const agora = new Date().toISOString();
      const g = (id) => document.getElementById(id).value.trim();
      blocos.forEach(([k]) => {
        const prev = a[k] || {};
        a[k] = { nome: g('as-' + k + '-nome'), documento: g('as-' + k + '-doc'), imagemAssinatura: pads[k].getDataURL() || prev.imagemAssinatura || null, dataHora: agora };
      });
      // Signatários da assinatura final (DocuSign) — lista completa.
      atual.signatarios = Array.from(document.querySelectorAll('#sig-list .sig-row')).map((row) => ({
        nome: (row.querySelector('.sig-nome').value || '').trim(),
        representante: (row.querySelector('.sig-rep').value || '').trim(),
        documento: (row.querySelector('.sig-doc').value || '').trim(),
        titulo: row.querySelector('.sig-titulo').value,
      })).filter((s) => s.nome || s.documento || s.representante);
      await persistir();
      toast('Assinaturas salvas');
      nav('/v/' + atual.id);
    };
  }

  /* Configuração do termo por empresa: escala de classificação de cada tipo
   * de vistoria, textos de objetivo/subtítulo e as cláusulas finais.
   * Existe porque a reunião e as Orientações divergiam sobre a escala da
   * vistoria Final — agora quem decide é a operação, sem mexer no código. */
  async function telaConfigTermo() {
    root().innerHTML = `${barra('Configuração do termo', '/vistorias')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    await carregarCfgVRI();
    const c0 = JSON.parse(JSON.stringify(cfgVRI()));
    // Migra config antiga { tipos, textoFinal } para a lista de modelos.
    let modelos = (Array.isArray(c0.modelos) && c0.modelos.length)
      ? c0.modelos
      : [{ id: 'padrao', nome: 'Padrão', tipos: c0.tipos || {}, textoFinal: c0.textoFinal || {} }];
    let padrao = (c0.modeloPadrao && modelos.some((m) => m.id === c0.modeloPadrao)) ? c0.modeloPadrao : modelos[0].id;
    let selId = padrao;
    const mv = MV();
    const escalasOps = Object.keys((mv && mv.escalas) || {}).map((k) => [k, (mv.escalas[k].rotulo || 'Sem escala')]);
    const g = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };

    // Lê os campos da tela para o modelo selecionado (antes de trocar/salvar).
    const capturarModelo = () => {
      const m = modelos.find((x) => x.id === selId);
      if (!m) return;
      m.tipos = {}; m.textoFinal = {};
      TIPOS_VRI().forEach((t) => {
        m.tipos[t.chave] = {
          escala: g('cf-esc-' + t.chave),
          subtitulo: g('cf-sub-' + t.chave).trim(),
          objetivo: g('cf-obj-' + t.chave).trim(),
        };
        m.textoFinal[t.chave] = g('cf-txt-' + t.chave).split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
      });
    };

    const render = () => {
      const m = modelos.find((x) => x.id === selId) || modelos[0];
      selId = m.id;
      root().innerHTML = `${barra('Configuração do termo', '/vistorias')}
      <main class="container form-item">
        <section class="bloco">
          <h3>Modelo de termo</h3>
          <p class="muted">Cada empresa pode ter vários modelos (ex.: VRI, Anhanguera 1, 2, 3…). Cada vistoria escolhe qual modelo usar, e o laudo sai conforme o modelo.</p>
          ${campoSel('cf-modelo', 'Modelo em edição', selId, modelos.map((x) => [x.id, x.nome + (x.id === padrao ? ' (padrão)' : '')]))}
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-ghost btn-sm" id="cf-novo">+ Novo modelo</button>
            <button type="button" class="btn btn-ghost btn-sm" id="cf-ren">Renomear</button>
            <button type="button" class="btn btn-ghost btn-sm" id="cf-dup">Duplicar</button>
            <button type="button" class="btn btn-ghost btn-sm" id="cf-setpadrao" ${selId === padrao ? 'disabled' : ''}>Definir como padrão</button>
            <button type="button" class="btn btn-danger-ghost btn-sm" id="cf-del" ${modelos.length <= 1 ? 'disabled' : ''}>Excluir</button>
          </div>
        </section>
        <p class="muted">Os campos em branco usam o texto padrão do modelo do sistema.</p>
        ${TIPOS_VRI().map((t) => {
          const o = (m.tipos || {})[t.chave] || {};
          const escolhida = o.escala || t.escala;
          const tf = (m.textoFinal || {})[t.chave];
          const textoAtual = Array.isArray(tf) ? tf.join('\n\n') : (((mv && mv.textoFinal) || {})[t.chave] || []).join('\n\n');
          return `
        <section class="bloco">
          <h3>${esc(t.nome)}</h3>
          <p class="muted">${esc(regraDoTipo(t.chave))}</p>
          ${campoSel('cf-esc-' + t.chave, 'Escala de classificação do item', escolhida, escalasOps)}
          ${campo('cf-sub-' + t.chave, 'Subtítulo do termo', o.subtitulo !== undefined ? o.subtitulo : t.subtitulo)}
          ${campoArea('cf-obj-' + t.chave, 'Objetivo da vistoria', o.objetivo !== undefined ? o.objetivo : t.objetivo, 3)}
          ${campoArea('cf-txt-' + t.chave, 'Cláusulas da página de assinaturas (uma por parágrafo, linha em branco entre elas)', textoAtual, 5, 'Deixe vazio para não imprimir cláusulas neste tipo')}
        </section>`;
        }).join('')}
        <div class="acoes-fixas">
          <button class="btn btn-ghost btn-lg" id="cf-reset">Restaurar este modelo</button>
          <button class="btn btn-ok btn-lg" id="cf-salvar">Salvar</button>
        </div>
      </main>`;
      bindBack();

      document.getElementById('cf-modelo').onchange = (e) => { capturarModelo(); selId = e.target.value; render(); };
      document.getElementById('cf-novo').onclick = async () => {
        const nome = await pedirTexto('Nome do novo modelo:', { titulo: 'Novo modelo', placeholder: 'Ex.: Anhanguera 1' });
        if (!nome) return;
        capturarModelo();
        const id = uid();
        modelos.push({ id, nome, tipos: {}, textoFinal: {} });
        selId = id; render();
      };
      document.getElementById('cf-dup').onclick = async () => {
        const nome = await pedirTexto('Nome do modelo duplicado:', { titulo: 'Duplicar modelo', valor: m.nome + ' (cópia)' });
        if (!nome) return;
        capturarModelo();
        const src = modelos.find((x) => x.id === selId);
        const id = uid();
        modelos.push({ id, nome, tipos: JSON.parse(JSON.stringify(src.tipos || {})), textoFinal: JSON.parse(JSON.stringify(src.textoFinal || {})) });
        selId = id; render();
      };
      document.getElementById('cf-ren').onclick = async () => {
        const nome = await pedirTexto('Nome do modelo:', { titulo: 'Renomear modelo', valor: m.nome });
        if (!nome) return;
        capturarModelo(); m.nome = nome; render();
      };
      document.getElementById('cf-setpadrao').onclick = () => { capturarModelo(); padrao = selId; render(); };
      document.getElementById('cf-del').onclick = async () => {
        if (modelos.length <= 1) return;
        if (!(await confirmar('Excluir o modelo "' + m.nome + '"?', { titulo: 'Excluir modelo', okLabel: 'Excluir', perigo: true }))) return;
        modelos = modelos.filter((x) => x.id !== selId);
        if (padrao === selId) padrao = modelos[0].id;
        selId = modelos[0].id; render();
      };

      document.getElementById('cf-salvar').onclick = async () => {
        capturarModelo();
        await salvarCfgVRI({ modelos, modeloPadrao: padrao });
        toast('Configuração salva');
        nav('/vistorias');
      };
      document.getElementById('cf-reset').onclick = async () => {
        if (!(await confirmar('Voltar este modelo ao texto e à escala padrão do sistema?', { titulo: 'Restaurar modelo', okLabel: 'Restaurar' }))) return;
        const mm = modelos.find((x) => x.id === selId);
        if (mm) { mm.tipos = {}; mm.textoFinal = {}; }
        render();
      };
    };
    render();
  }

  // Marca d'água do sistema: SVG tileável com o nome da empresa + data, usado
  // como fundo sobreposto às fotos na galeria.
  function marcaDaguaSVG() {
    const b = brandingEmpresa();
    const txt = ((b && b.empresaNome) || 'VS INSPECTA').toUpperCase() + ' · ' + new Date().toLocaleDateString('pt-BR');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180">
      <text x="0" y="100" transform="rotate(-30 160 90)" font-family="Arial, sans-serif" font-size="18"
        fill="rgba(255,255,255,0.45)" font-weight="bold">${esc(txt)}</text></svg>`;
    return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
  }

  // Galeria de fotos da vistoria (VRI) com marca d'água do sistema.
  function telaGaleriaImovel() {
    const num = numerarImovel(atual);
    const fotos = [];
    // Fachada (foto de capa) entra na galeria.
    if (atual.fotoCapa) fotos.push({ url: atual.fotoCapa, cod: '', amb: 'Fachada', item: '', desc: '', carimbo: '' });
    (atual.ambientes || []).forEach((amb) => (amb.itens || []).forEach((it) => {
      (it.fotos || []).forEach((f) => fotos.push({ url: f.url, thumb: f.thumb, cod: num.mapa[it.id] || '', amb: amb.nome, item: it.nome, desc: f.descricao || '', carimbo: carimboFoto(f) }));
    }));
    // Fotos das chaves e dos medidores (relógios) também entram na galeria.
    (atual.resumo && atual.resumo.chaves || []).forEach((c) => (c.fotos || []).forEach((f) => {
      fotos.push({ url: f.url, thumb: f.thumb, cod: '', amb: 'Chave', item: c.descricao || '', desc: '', carimbo: '' });
    }));
    const rotMed = (t) => (MEDIDOR_TIPOS.find((x) => x[0] === t) || [, 'Medidor'])[1];
    (atual.resumo && atual.resumo.medidores || []).forEach((m) => (m.fotos || []).forEach((f) => {
      fotos.push({ url: f.url, thumb: f.thumb, cod: '', amb: 'Medidor de ' + rotMed(m.tipo), item: m.numero ? 'Nº ' + m.numero : '', desc: '', carimbo: carimboFoto(f) });
    }));
    const marca = marcaDaguaSVG();
    const cards = fotos.map((f, i) => `
      <figure class="galeria-item">
        <div class="galeria-foto" data-galabrir="${i}"><img loading="lazy" decoding="async" src="${fotoThumb(f)}" alt=""><span class="galeria-marca" style="background-image:url('${marca}')"></span></div>
        <figcaption>${esc([f.cod, f.amb, f.item].filter(Boolean).join(' · '))}${f.desc ? '<br><span class="muted">' + esc(f.desc) + '</span>' : ''}${f.carimbo ? '<br><span class="muted foto-carimbo">' + esc(f.carimbo) + '</span>' : ''}</figcaption>
      </figure>`).join('');
    root().innerHTML = `${barra('Galeria de fotos', `/v/${atual.id}`)}
      <main class="container">
        <p class="muted">${fotos.length} foto(s) desta vistoria, com marca d'água do sistema. Toque para ampliar.</p>
        ${fotos.length ? `<div class="galeria-grid">${cards}</div>` : '<p class="muted center">Nenhuma foto ainda.</p>'}
      </main>`;
    bindBack();
    root().querySelectorAll('[data-galabrir]').forEach((el) => {
      el.onclick = () => { const f = fotos[Number(el.dataset.galabrir)]; if (f) abrirFotoCheia(f.url, [f.cod, f.amb, f.item].filter(Boolean).join(' · ')); };
    });
  }

  // Lightbox: ver a foto em tela cheia (reunião 29/09).
  function abrirFotoCheia(url, legenda) {
    const back = document.createElement('div');
    back.className = 'lightbox-back';
    back.innerHTML = `<div class="lightbox-inner"><img src="${url}" alt="">${legenda ? `<div class="lightbox-cap">${esc(legenda)}</div>` : ''}<button type="button" class="lightbox-fechar" aria-label="Fechar">✕</button></div>`;
    back.onclick = (e) => { if (e.target === back || e.target.classList.contains('lightbox-fechar')) back.remove(); };
    document.body.appendChild(back);
  }

  // Clique em QUALQUER foto (em qualquer tela) abre ampliada no lightbox.
  // Registrado uma única vez (delegação). Ignora logo e o próprio lightbox.
  function registrarFotoAmpliar() {
    document.addEventListener('click', (e) => {
      const img = e.target && e.target.tagName === 'IMG' ? e.target : null;
      if (!img || !img.getAttribute('src')) return;
      if (img.closest('.lightbox-back')) return;                 // já é o lightbox
      if (img.classList.contains('emp-logo') || img.classList.contains('logo')) return;
      // só dentro de contêineres de foto (thumbs, galeria, corretiva, planta, assinatura)
      if (!img.closest('.foto-thumb, .fotos-row, .foto-cap, .grupo-foto, .galeria-foto, .foto-card-corpo, .planta-prev, .sign-prev') && !img.classList.contains('ir-foto')) return;
      e.preventDefault();
      const cap = img.closest('.foto-cap');
      const leg = cap && cap.querySelector('.foto-leg') ? cap.querySelector('.foto-leg').value : (cap && cap.querySelector('.foto-legtxt') ? cap.querySelector('.foto-legtxt').textContent : (img.alt || ''));
      abrirFotoCheia(img.src, leg || '');
    }, true);
  }

  // dataURL -> Blob (p/ enviar foto comprimida ao Storage).
  function dataURLparaBlob(dataURL) {
    const [h, b] = dataURL.split(',');
    const mime = (h.match(/data:(.*?);/) || [])[1] || 'image/jpeg';
    const bin = atob(b); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: mime });
  }

  // ---- Fotos da vistoria no Storage (bucket vistoria-fotos) -------------------
  // Tira o base64 pesado de dentro do registro: a foto cheia vai pro Storage
  // (URL cacheável) e fica no registro só a URL + uma miniatura inline.
  const FOTOS_BUCKET = 'vistoria-fotos';
  async function subirStorage(bucket, key, blob, ct) {
    let token = SUPABASE_ANON_KEY;
    try { const s = await Auth.client().auth.getSession(); token = (s && s.data && s.data.session && s.data.session.access_token) || token; } catch (e) {}
    const r = await fetch(SUPABASE_URL + '/storage/v1/object/' + bucket + '/' + key, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, apikey: SUPABASE_ANON_KEY, 'x-upsert': 'true', 'cache-control': '3600', 'content-type': ct || 'application/octet-stream' },
      body: blob,
    });
    if (!r.ok) { let m = 'HTTP ' + r.status; try { const j = await r.json(); m = j.message || j.error || m; } catch (e) {} throw new Error(m); }
    return SUPABASE_URL + '/storage/v1/object/public/' + bucket + '/' + key;
  }

  // Externaliza as fotos base64 de uma vistoria (idempotente; pula o que já é URL).
  // Só mexe em arrays de FOTOS; assinaturas (PNG, noutros campos) não são tocadas.
  // Se um upload falhar, mantém o base64 (tenta de novo depois).
  async function externalizarFotos(v) {
    if (!v || !navigator.onLine) return false;
    const emp = v.empresaId || 'x';
    let mudou = false;
    const processarFoto = async (f) => {
      const ehObj = f && typeof f === 'object';
      const url = ehObj ? f.url : f;
      if (typeof url !== 'string' || !url.startsWith('data:image')) return f;
      const fid = (ehObj && f.id) || uid();
      try {
        const blob = dataURLparaBlob(url);
        const key = emp + '/' + v.id + '/' + fid + '.jpg';
        const pub = await subirStorage(FOTOS_BUCKET, key, blob, 'image/jpeg');
        mudou = true;
        if (!ehObj) return pub; // preserva o formato string (ex.: gruposAntes da corretiva)
        let th = f.thumb; if (!th) { try { th = await ImageUtil.thumb(url); } catch (e) { th = null; } }
        return { ...f, id: fid, url: pub, thumb: th || undefined };
      } catch (e) { return f; }
    };
    const processarArr = async (arr) => { if (!Array.isArray(arr)) return; for (let i = 0; i < arr.length; i++) arr[i] = await processarFoto(arr[i]); };
    for (const amb of v.ambientes || []) for (const it of amb.itens || []) await processarArr(it.fotos);
    const res = v.resumo || {};
    for (const c of res.chaves || []) await processarArr(c.fotos);
    for (const m of res.medidores || []) await processarArr(m.fotos);
    for (const g of v.gruposAntes || []) await processarArr(g.fotos);
    for (const g of v.gruposDepois || []) await processarArr(g.fotos);
    return mudou;
  }

  // Para o PDF: CÓPIA da vistoria com as fotos do Storage (URL) baixadas de volta
  // para base64 (o jsPDF embute bytes, não URLs). Online necessário p/ fotos novas.
  async function resolverFotosCheias(v) {
    const cache = {};
    const baixar = async (u) => {
      if (cache[u]) return cache[u];
      const r = await fetch(u); const b = await r.blob();
      const d = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); });
      cache[u] = d; return d;
    };
    const walk = async (node) => {
      if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) node[i] = await walk(node[i]); return node; }
      if (node && typeof node === 'object') { for (const k of Object.keys(node)) node[k] = await walk(node[k]); return node; }
      if (typeof node === 'string' && /^https?:\/\/[^ ]*\/vistoria-fotos\//.test(node)) { try { return await baixar(node); } catch (e) { return node; } }
      return node;
    };
    const copia = JSON.parse(JSON.stringify(v));
    await walk(copia);
    return copia;
  }

  // Limite por arquivo. O plano GRATUITO do Supabase barra acima de ~50 MB
  // (erro "exceeded the maximum allowed size"), independentemente do balde.
  // Ao migrar para o plano pago e subir o limite global no painel, trocar p/ 314572800 (300 MB).
  const MIDIA_MAX = 52428800; // 50 MB
  // Envia uma mídia (foto/vídeo/áudio) da vistoria ATUAL ao Storage e registra
  // em atual.midiaGaleria. Reutilizado pela tela de Mídia extra e pelo FAB.
  let _uploadXHR = null;
  // Overlay com barra de progresso real (e Cancelar).
  function progressoUpload(label) {
    const back = document.createElement('div');
    back.className = 'up-prog';
    back.innerHTML = `<div class="up-prog-box"><div class="up-prog-lbl">${esc(label)}</div>
      <div class="up-prog-bar"><i></i></div><div class="up-prog-pct">0%</div>
      <button type="button" class="up-prog-cancel">Cancelar</button></div>`;
    document.body.appendChild(back);
    const i = back.querySelector('.up-prog-bar i'); const pct = back.querySelector('.up-prog-pct');
    back.querySelector('.up-prog-cancel').onclick = () => { if (_uploadXHR) _uploadXHR.abort(); };
    return {
      set(p) { const v = Math.max(0, Math.min(100, Math.round(p * 100))); i.style.width = v + '%'; pct.textContent = v + '%'; },
      msg(t) { back.querySelector('.up-prog-lbl').textContent = t; },
      fim() { back.remove(); },
      // Erro fica VISÍVEL até o usuário fechar (pra não passar batido).
      erro(t) {
        back.querySelector('.up-prog-box').innerHTML = `<div class="up-prog-lbl" style="color:#d6281e">Falha ao enviar</div>`
          + `<div class="up-prog-err">${esc(t)}</div><button type="button" class="up-prog-cancel">OK</button>`;
        back.querySelector('.up-prog-cancel').onclick = () => back.remove();
      },
    };
  }
  // Upload ao Storage via XHR (mostra progresso). Devolve a URL pública.
  async function uploadStorageXHR(path, blob, ct, onProgress) {
    let token = SUPABASE_ANON_KEY;
    try { const s = await Auth.client().auth.getSession(); token = (s && s.data && s.data.session && s.data.session.access_token) || token; } catch (e) {}
    const url = SUPABASE_URL + '/storage/v1/object/galeria-midia/' + path;
    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.setRequestHeader('authorization', 'Bearer ' + token);
      xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);
      xhr.setRequestHeader('x-upsert', 'true');
      xhr.setRequestHeader('cache-control', '3600');
      if (ct) xhr.setRequestHeader('content-type', ct);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve();
        let m = 'HTTP ' + xhr.status;
        try { const j = JSON.parse(xhr.responseText); m = j.message || j.error || m; } catch (e) {}
        reject(new Error(m));
      };
      xhr.onerror = () => reject(new Error('Falha de rede'));
      xhr.onabort = () => reject(new Error('cancelado'));
      _uploadXHR = xhr;
      xhr.send(blob);
    });
    _uploadXHR = null;
    const { data } = Auth.client().storage.from('galeria-midia').getPublicUrl(path);
    return data.publicUrl;
  }
  async function enviarMidia(file, tipo) {
    if (!file || !atual) return null;
    if (!navigator.onLine) { toast('Precisa de internet para anexar mídia'); return null; }
    if (file.size > MIDIA_MAX) {
      progressoUpload('').erro('Este arquivo tem ' + (file.size / 1048576).toFixed(0) + ' MB. O limite atual é 50 MB (plano gratuito do Supabase). Grave um clipe mais curto — vídeos maiores exigem o plano pago.');
      return null;
    }
    const prog = progressoUpload(tipo === 'video' ? 'Enviando vídeo...' : tipo === 'audio' ? 'Enviando áudio...' : 'Enviando foto...');
    try {
      let corpo = file, ct = file.type || '';
      if (tipo === 'foto') { prog.msg('Preparando foto...'); const urls = await ImageUtil.comprimirVarios([file]); corpo = dataURLparaBlob(urls[0]); ct = 'image/jpeg'; }
      const extPadrao = tipo === 'video' ? 'mp4' : tipo === 'audio' ? 'm4a' : 'bin';
      const ext = tipo === 'foto' ? 'jpg' : (((file.name || '').split('.').pop() || extPadrao).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || extPadrao);
      const path = `${empresaAlvoId() || 'vri'}/${atual.id}/${uid()}.${ext}`;
      const url = await uploadStorageXHR(path, corpo, ct || undefined, (p) => prog.set(p));
      const media = { id: uid(), tipo, url, path, nome: file.name || (tipo + '-' + Date.now()), legenda: '' };
      atual.midiaGaleria = atual.midiaGaleria || [];
      atual.midiaGaleria.push(media);
      await persistir();
      // Sincroniza JÁ (sem esperar o debounce) para a referência da mídia não
      // se perder se a vistoria for recarregada da nuvem logo em seguida.
      try { await Sync.push(atual); } catch (e) {}
      prog.fim(); toast('Mídia anexada ✓');
      return media;
    } catch (e) {
      _uploadXHR = null;
      if (e && String(e.message) === 'cancelado') { prog.fim(); toast('Envio cancelado'); return null; }
      prog.erro((e && e.message) || String(e)); // fica na tela até fechar
      return null;
    }
  }

  // Botão flutuante para gravar vídeo durante a vistoria (vai p/ Mídia extra).
  function fabVideo(mostrar) {
    let fab = document.getElementById('fab-video');
    if (!mostrar) { if (fab) fab.remove(); return; }
    if (fab) return;
    fab = document.createElement('div');
    fab.id = 'fab-video';
    fab.innerHTML = '<input type="file" id="fab-video-inp" hidden><button type="button" class="fab-video-btn" title="Gravar vídeo">⏺️<span>Vídeo</span></button>';
    document.body.appendChild(fab);
    const inp = fab.querySelector('#fab-video-inp');
    inp.setAttribute('accept', 'video/' + '*');
    inp.setAttribute('capture', 'environment');
    fab.querySelector('.fab-video-btn').onclick = () => { if (!atual) return toast('Abra uma vistoria'); inp.click(); };
    inp.onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await enviarMidia(f, 'video'); };
  }

  // Mídia extra da galeria (fotos/vídeos/áudios) — enviada ao Supabase Storage.
  function telaMidiaGaleria() {
    atual.midiaGaleria = atual.midiaGaleria || [];
    const ICON = { foto: '🖼️', video: '🎬', audio: '🎵' };
    const render = () => {
      const lista = atual.midiaGaleria || [];
      const cards = lista.map((m, i) => `
        <div class="bloco" style="padding:10px">
          <div class="row" style="gap:10px;align-items:center">
            ${m.tipo === 'foto' ? `<img src="${m.url}" style="width:72px;height:72px;object-fit:cover;border-radius:8px">`
              : m.tipo === 'video' ? `<video src="${m.url}" style="width:72px;height:72px;object-fit:cover;border-radius:8px" muted></video>`
              : `<div style="font-size:1.8rem">🎵</div>`}
            <div style="flex:1">
              <div class="muted">${ICON[m.tipo] || ''} ${esc(m.tipo)}${m.nome ? ' · ' + esc(m.nome) : ''}</div>
              <input class="chave-desc" data-leg="${i}" value="${esc(m.legenda || '')}" placeholder="Legenda (opcional)">
            </div>
            <button type="button" class="btn btn-danger-ghost btn-sm" data-mdel="${i}">Remover</button>
          </div>
        </div>`).join('') || '<p class="muted center">Nenhuma mídia anexada.</p>';
      root().innerHTML = `${barra('Mídia extra', `/v/${atual.id}`)}
        <main class="container">
          <p class="muted">Anexe <b>fotos, vídeos e áudios</b> que vão aparecer na galeria online (fotos e vídeos saem com marca d'água). Enviado para a nuvem.</p>
          <div id="mg-lista">${cards}</div>
          <input type="file" id="mg-foto" hidden>
          <input type="file" id="mg-video" hidden>
          <input type="file" id="mg-audio" hidden>
          <div class="mg-add">
            <div class="mg-grp"><span>🖼️ Foto</span>
              <button type="button" class="btn btn-ghost btn-sm" data-mg="foto:cam">📷 Câmera</button>
              <button type="button" class="btn btn-ghost btn-sm" data-mg="foto:gal">🖼️ Galeria</button>
            </div>
            <div class="mg-grp"><span>🎬 Vídeo</span>
              <button type="button" class="btn btn-ghost btn-sm" data-mg="video:cam">⏺️ Gravar</button>
              <button type="button" class="btn btn-ghost btn-sm" data-mg="video:gal">📁 Escolher</button>
            </div>
            <div class="mg-grp"><span>🎵 Áudio</span>
              <button type="button" class="btn btn-ghost btn-sm" data-mg="audio:cam">⏺️ Gravar</button>
              <button type="button" class="btn btn-ghost btn-sm" data-mg="audio:gal">📁 Escolher</button>
            </div>
          </div>
          <p class="muted" style="font-size:.8rem;margin-top:8px">Vídeos: até <b>50 MB</b> por enquanto (limite do plano atual do Supabase) — grave <b>clipes curtos</b>. Vídeos maiores exigem o plano pago.</p>
        </main>`;
      bindBack();
      const capLeg = () => root().querySelectorAll('[data-leg]').forEach((inp) => { const m = atual.midiaGaleria[Number(inp.dataset.leg)]; if (m) m.legenda = inp.value; });
      root().querySelectorAll('[data-mdel]').forEach((b) => (b.onclick = async () => {
        capLeg();
        const i = Number(b.dataset.mdel); const m = atual.midiaGaleria[i];
        if (!(await confirmar('Remover esta mídia?', { titulo: 'Remover', okLabel: 'Remover', perigo: true }))) return;
        try { if (m && m.path) await Auth.client().storage.from('galeria-midia').remove([m.path]); } catch (e) {}
        atual.midiaGaleria.splice(i, 1); await persistir(); render();
      }));
      const aceites = { foto: 'image/' + '*', video: 'video/' + '*', audio: 'audio/' + '*' };
      ['foto', 'video', 'audio'].forEach((tp) => {
        document.getElementById('mg-' + tp).onchange = async (e) => {
          const f = e.target.files[0]; e.target.value = '';
          if (f) { capLeg(); await enviarMidia(f, tp); render(); }
        };
      });
      root().querySelectorAll('[data-mg]').forEach((b) => (b.onclick = () => {
        const [tp, modo] = b.dataset.mg.split(':');
        const inp = document.getElementById('mg-' + tp);
        inp.setAttribute('accept', aceites[tp]);
        if (modo === 'cam') inp.setAttribute('capture', tp === 'audio' ? 'microphone' : 'environment');
        else inp.removeAttribute('capture');
        inp.click();
      }));
    };
    render();
  }

  // Fotos da vistoria no formato da galeria web: [{url, legenda}].
  function coletarFotosGaleria(v) {
    const num = numerarImovel(v);
    const out = [];
    if (v.fotoCapa) out.push({ url: v.fotoCapa, legenda: 'Fachada' });
    (v.ambientes || []).forEach((amb) => (amb.itens || []).forEach((it) => {
      (it.fotos || []).forEach((f) => out.push({ url: f.url, legenda: [num.mapa[it.id] || '', amb.nome, it.nome].filter(Boolean).join(' · ') }));
    }));
    const rotMed = (t) => (MEDIDOR_TIPOS.find((x) => x[0] === t) || [, 'Medidor'])[1];
    (v.resumo && v.resumo.chaves || []).forEach((c) => (c.fotos || []).forEach((f) => out.push({ url: f.url, legenda: 'Chave · ' + (c.descricao || '') })));
    (v.resumo && v.resumo.medidores || []).forEach((m) => (m.fotos || []).forEach((f) => out.push({ url: f.url, legenda: 'Medidor de ' + rotMed(m.tipo) + (m.numero ? ' · Nº ' + m.numero : '') })));
    return out;
  }
  // Documentos (só dígitos) dos signatários, p/ autorizar o acesso à galeria.
  function coletarDocsSignatarios(v) {
    const a = v.assinaturas || {};
    const brutos = [
      a.locadora && a.locadora.documento, a.locataria && a.locataria.documento,
      a.vistoriador && a.vistoriador.documento, a.testemunha1 && a.testemunha1.documento,
      a.testemunha2 && a.testemunha2.documento,
      v.repLocadorObj && v.repLocadorObj.doc, v.repLocatarioObj && v.repLocatarioObj.doc,
    ];
    const set = {};
    brutos.forEach((d) => { const s = String(d || '').replace(/\D/g, ''); if (s.length >= 11) set[s] = 1; });
    return Object.keys(set);
  }
  // Publica/atualiza a galeria web (link por token + acesso por CPF/CNPJ do
  // signatário). Retorna a URL pública, ou null se não der (offline/sem doc).
  async function garantirGaleriaWeb() {
    if (!atual || !navigator.onLine || !Auth.atual()) return null;
    const docs = coletarDocsSignatarios(atual);
    if (!docs.length) return null; // sem signatário com documento: não publica
    try {
      const token = atual.galeriaToken || ('g' + uid() + uid() + uid());
      const midia = atual.midiaGaleria || [];
      const extraFotos = midia.filter((m) => m.tipo === 'foto').map((m) => ({ url: m.url, legenda: m.legenda || 'Foto anexada' }));
      const videos = midia.filter((m) => m.tipo === 'video').map((m) => ({ url: m.url, legenda: m.legenda || '' }));
      const audios = midia.filter((m) => m.tipo === 'audio').map((m) => ({ url: m.url, legenda: m.legenda || '' }));
      const row = {
        id: token, vistoria_id: atual.id, empresa_id: empresaAlvoId(),
        titulo: ('Vistoria ' + (atual.codigoImovel || atual.endereco || '')).trim(),
        fotos: coletarFotosGaleria(atual).concat(extraFotos), videos, audios, docs,
        criado_por: Auth.atual().id, atualizado_em: new Date().toISOString(),
      };
      const { error } = await Auth.client().from('galerias').upsert(row, { onConflict: 'id' });
      if (error) throw error;
      if (atual.galeriaToken !== token) { atual.galeriaToken = token; await persistir(); }
      return (location.origin || '') + '/galeria.html#' + token;
    } catch (e) { return null; }
  }

  // Baixa um Blob como arquivo (sem depender do doc.save interno do jsPDF).
  function baixarBlob(blob, nome) {
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = nome || 'arquivo.pdf';
      document.body.appendChild(a); a.click();
      setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch (e) {} }, 1500);
    } catch (e) {}
  }

  async function gerarPDFImovel() {
    if (typeof PDFLaudo.gerarImovel !== 'function') {
      return toast('PDF do Termo de Vistoria: em preparação (próxima etapa).');
    }
    toast('Gerando PDF...');
    try {
      // Link da galeria: usa a origem atual do app (adapta a onde estiver hospedado).
      const galeriaUrl = (typeof location !== 'undefined' && location.origin ? location.origin + location.pathname : '') + '#/v/' + atual.id + '/galeria';
      const galeriaWebUrl = await garantirGaleriaWeb(); // link público p/ signatários (pode ser null)
      // Baixa as fotos do Storage de volta p/ base64 (o jsPDF embute bytes).
      const paraPdf = await resolverFotosCheias(atual);
      const opts = {
        ...brandingEmpresa(), numerarImovel, estatisticasImovel, unidadesImovel,
        infoTipo: infoTipo(atual), escala: escalaDe(atual), textoFinal: textoFinalDe(atual),
        sistemas: sistemasDaVistoria(atual), galeriaUrl, galeriaWebUrl,
      };
      // Gera uma vez como arquivo (blob): baixa pro usuário e, se a galeria foi
      // publicada, guarda o PDF no Storage p/ o cliente baixar pelo portal (CNPJ).
      const blob = await PDFLaudo.gerarImovel(paraPdf, { ...opts, saida: 'blob' });
      baixarBlob(blob, (atual.codigo || 'laudo') + '.pdf');
      if (galeriaWebUrl && atual.galeriaToken && navigator.onLine) {
        try {
          const key = 'laudos/' + (empresaAlvoId() || 'x') + '/' + atual.id + '.pdf';
          const pdfUrl = await subirStorage(FOTOS_BUCKET, key, blob, 'application/pdf');
          await Auth.client().from('galerias').update({ pdf_url: pdfUrl }).eq('id', atual.galeriaToken);
        } catch (e) { /* sem PDF no portal desta vez; o download já saiu */ }
      }
    } catch (e) {
      console.error(e);
      toast('Erro ao gerar PDF: ' + ((e && e.message) || ''));
    }
  }

  /* =========================== ORDEM DE SERVIÇO (OS) ==================== */
  // Rótulos dos status da OS (mesmos códigos de supabase/os.sql).
  const OS_STATUS = {
    aberta: ['Aberta', '#2563eb'], em_execucao: ['Em execução', '#d97706'],
    pendente: ['Pendente', '#6b7280'], parcialmente_concluida: ['Parc. concluída', '#0891b2'],
    concluida: ['Concluída', '#16a34a'], aguardando_material: ['Aguardando material', '#a16207'],
    aguardando_insumo: ['Aguardando insumo', '#a16207'], aguardando_ferramenta: ['Aguardando ferramenta', '#a16207'],
  };
  const osStatusLabel = (st) => (OS_STATUS[st] || ['—', '#9aa5b1'])[0];
  const osStatusCor = (st) => (OS_STATUS[st] || ['—', '#9aa5b1'])[1];
  const podeOS = (a) => Auth.pode(a);
  // Espelha a regra do servidor (os_pode_ver): evita que OS em cache de outra
  // conta/usuário apareçam ou abram no mesmo aparelho. Empresa já é filtrada antes.
  function podeVerOS(o) {
    if (!o) return false;
    if ((Auth.ehPlataforma && Auth.ehPlataforma()) || podeOS('gerir_os')) return true;
    const me = (Auth.atual() || {}).id;
    if (o.abertaPor === me || o.executorId === me) return true;
    if (o.aberturaStatus === 'em_andamento' && podeOS('abrir_os')) return true;
    return false;
  }

  // Documento (PDF) da Ordem de Serviço — para o prestador receber a ordem e
  // para o gestor arquivar o fechamento. Rótulos por empresa (osRotulos).
  async function gerarPDFOrdemServico(os, extra) {
    if (!PDFLaudo || typeof PDFLaudo.gerarOS !== 'function') { toast('PDF da OS: em preparação.'); return null; }
    toast('Gerando PDF...');
    try {
      await osPerfis();
      const rot = osRotulos();
      const abertura = (os.sessoes || []).find((s) => s.fase === 'abertura');
      return await PDFLaudo.gerarOS(os, {
        ...(extra || {}),
        ...brandingEmpresa(),
        rotulos: { imovel: rot.imovel, area: rot.area, ocupante: rot.locatario },
        statusLabel: osStatusLabel(os.status), statusCor: osStatusCor(os.status),
        tipoLabel: osTipoLabel(os.tipo),
        itemStatusLabel: osItemStatusLabel,
        prioridadeLabel: (OS_PRIORIDADE.find((x) => x[0] === os.prioridade) || [, os.prioridade])[1],
        execNome: os.executorId ? osNome(os.executorId) : '',
        assinaturas: os.assinaturas || {},
        diasUteis: diasUteis(os.previsaoInicio, os.previsaoTermino),
        abertoPor: (() => { const ab = os.abertaPor || (abertura && abertura.usuarioId); return ab ? osNome(ab) : ''; })(),
        aberturaData: (abertura && abertura.inicio) || os.criadoEm,
        nomePorId: (id) => osNome(id),
      });
    } catch (e) { console.error(e); toast('Erro ao gerar PDF: ' + ((e && e.message) || '')); }
  }

  // GPS best-effort: resolve {latitude, longitude, precisaoM} ou null.
  function capturarGeo() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      let pronto = false;
      const fim = (v) => { if (!pronto) { pronto = true; resolve(v); } };
      navigator.geolocation.getCurrentPosition(
        (p) => fim({ latitude: p.coords.latitude, longitude: p.coords.longitude, precisaoM: p.coords.accuracy }),
        () => fim(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
      setTimeout(() => fim(null), 9000);
    });
  }

  // Sugestões de imóvel/área/locatário a partir das vistorias de imóvel já
  // feitas neste aparelho (na 1ª entrega os campos são livres, com atalho).
  async function sugestoesImovel() {
    const imovel = modoImovel();
    try {
      const vs = (await DB.listar()).filter((v) => (v.modo === 'imovel') === imovel);
      const cod = (v) => imovel ? v.codigoImovel : v.empreendimento;
      const area = (v) => imovel ? v.areaLocada : '';
      const loc = (v) => imovel ? v.locataria : v.cliente;
      const end = (v) => imovel ? v.endereco : v.localizacao;
      const imoveis = [...new Set(vs.map(cod).filter(Boolean))];
      const areas = [...new Set(vs.map(area).filter(Boolean))];
      const locs = [...new Set(vs.map(loc).filter(Boolean))];
      const endPorImovel = {};
      vs.forEach((v) => { if (cod(v) && end(v)) endPorImovel[cod(v)] = end(v); });
      return { imoveis, areas, locs, endPorImovel };
    } catch (e) { return { imoveis: [], areas: [], locs: [], endPorImovel: {} }; }
  }

  // Grau da não conformidade -> prioridade e prazo da OS (decisão da reunião:
  // crítico na semana seguinte; mínimo em ~3 meses).
  function grauParaPrioridade(classificacao) {
    const c = String(classificacao || '').toLowerCase();
    if (['critico', 'crítico', 'ruim'].includes(c)) return { ordem: 3, prioridade: 'alta', prazoDias: 7 };
    if (['medio', 'médio', 'regular'].includes(c)) return { ordem: 2, prioridade: 'media', prazoDias: 30 };
    return { ordem: 1, prioridade: 'baixa', prazoDias: 90 };
  }
  const _addDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

  // Gera (ou completa) OS a partir das NÃO CONFORMIDADES de uma vistoria de
  // imóvel: uma OS por responsável, vinculada à vistoria. Reexecutar só
  // acrescenta o que ainda não virou item de OS (chave origem_item+origem_foto).
  // Não conformidades de uma vistoria PREDIAL (VSA), no mesmo formato de
  // unidadesImovel, para a geração de OS servir as duas empresas.
  function unidadesPredial(v) {
    const num = numerarItens(v);
    const fotoDe = (it) => {
      const g = (it.gruposFoto || [])[0];
      const u = g ? (g.fotos || [])[0] : (it.fotos || [])[0];
      const url = fotoUrl(u);
      return url ? { id: (u && u.id) || uid(), url, descricao: (g && g.descricao) || fotoDesc(u) || '' } : null;
    };
    return (v.itens || []).filter((it) => it.situacao !== 'Conforme').map((it) => ({
      amb: { nome: it.area || it.sistema || 'Geral', sistema: it.sistema || 'Geral' },
      it: { id: it.id, nome: it.subarea || it.area || it.sistema || 'Item', descricao: it.observacao || '' },
      foto: fotoDe(it),
      conformidade: 'NaoConforme',
      responsavel: it.responsabilidade || (modoImovel() ? 'Proprietário' : 'VS'),
      classificacao: it.grauRisco || '',
      _cod: num[it.id] || null,
    }));
  }

  async function gerarOSDaVistoria(v) {
    const imovel = (v.modo === 'imovel');
    const respPadrao = imovel ? 'Proprietário' : 'VS';
    const uni = imovel
      ? (unidadesImovel(v) || []).filter((u) => u.conformidade === 'NaoConforme')
      : unidadesPredial(v);
    if (!uni.length) return toast('Nenhuma não conformidade para gerar OS');
    const num = imovel ? numerarImovel(v) : null;
    const codigoDe = (u) => imovel ? (num.mapa[u.it.id] || null) : (u._cod || null);
    // agrupa por responsável
    const grupos = {};
    uni.forEach((u) => { const r = u.responsavel || respPadrao; (grupos[r] = grupos[r] || []).push(u); });

    // OS já existentes desta vistoria neste aparelho, por responsável
    let existentes = [];
    try { existentes = (await OSData.listar()).filter((o) => o.vistoriaId === v.id); } catch (e) {}
    const chaveU = (u) => (u.it.id) + ':' + ((u.foto && u.foto.id) || '');

    let novas = 0, novosItens = 0;
    for (const resp of Object.keys(grupos)) {
      const grupo = grupos[resp];
      let os = existentes.find((o) => (o.responsabilidade || respPadrao) === resp);
      const jaTem = new Set((os && os.itens || []).map((it) => (it.origemItemId || '') + ':' + (it.origemFotoId || '')));
      const pendentes = grupo.filter((u) => !jaTem.has(chaveU(u)));
      if (!pendentes.length) continue;

      const itens = pendentes.map((u) => OSData.novoItem(u.amb.nome, u.it.nome, {
        codigo: codigoDe(u),
        classificacao: u.classificacao || null,
        observacao: u.descricao || u.it.descricao || '',
        fotosAntes: u.foto ? [{ id: u.foto.id || OSData.uuid(), url: u.foto.url, descricao: u.foto.descricao || '' }] : [],
        origemVistoriaId: v.id, origemItemId: u.it.id, origemFotoId: (u.foto && u.foto.id) || null,
      }));
      // prioridade/prazo pela não conformidade mais grave do grupo
      const pri = pendentes.map((u) => grauParaPrioridade(u.classificacao)).sort((a, b) => b.ordem - a.ordem)[0];

      if (os) {
        os.itens = (os.itens || []).concat(itens.map((it, i) => ({ ...it, ordem: (os.itens || []).length + i + 1 })));
        // não rebaixa prioridade já definida pelo gestor
        if (!os.prioridade) { os.prioridade = pri.prioridade; os.previsaoTermino = os.previsaoTermino || _addDias(pri.prazoDias); }
        await OSData.salvar(os);
      } else {
        os = OSData.novaOS({
          empresaId: v.empresaId || empresaAlvoId(), origem: 'vistoria', vistoriaId: v.id,
          imovel: (imovel ? v.codigoImovel : v.empreendimento) || '',
          endereco: (imovel ? v.endereco : v.localizacao) || '',
          areaLocada: imovel ? (v.areaLocada || '') : '',
          locatario: (imovel ? v.locataria : v.cliente) || '', responsabilidade: resp,
          prioridade: pri.prioridade, previsaoTermino: _addDias(pri.prazoDias),
          itens: itens.map((it, i) => ({ ...it, ordem: i + 1 })),
        });
        // a abertura já nasce concluída: veio de uma vistoria, não de campo
        os.aberturaStatus = 'concluida';
        await OSData.salvar(os);
        novas++;
      }
      novosItens += pendentes.length;
    }
    if (!novosItens) return toast('As não conformidades já estão em OS');
    toast(`${novosItens} não conformidade(s) em ${novas || 'OS existente(s)'}${novas ? ' nova(s) OS' : ''}`);
    nav('/os');
  }

  // Opções de classificação da OS (Fase 2). Rótulos legíveis.
  const OS_PRIORIDADE = [['urgente', 'Urgente'], ['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']];
  const OS_COMPLEXIDADE = [['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']];
  const OS_TIPO = [['corretiva', 'Corretiva'], ['preventiva', 'Preventiva'], ['emergencial', 'Emergencial']];
  const osTipoLabel = (t) => (OS_TIPO.find((x) => x[0] === t) || [, 'Corretiva'])[1];
  const OS_RECURSO = [['na', 'N/A'], ['disponivel', 'Disponível'], ['nao_disponivel', 'Não disponível']];
  // Mão de obra: própria (equipe VS) ou terceiros (contratado). Pedido na reunião 26/10.
  const OS_MDO = [['propria', 'Própria'], ['terceiros', 'Terceiros']];
  // Endereço padrão das OS do predial (VSA/Anhanguera) — a sede é sempre a mesma,
  // então já vem preenchido ao abrir OS (pedido do Bruno, 18/11/2026). Editável.
  const OS_ENDERECO_PADRAO_VSA = 'Rod. Anhanguera, s/n, Km 26, Jd. Jaraguá — São Paulo/SP, CEP 05275-000';
  const osMdoLabel = (v) => (OS_MDO.find((x) => x[0] === v) || OS_RECURSO.find((x) => x[0] === v) || [, v || '—'])[1];
  // Fase do fluxo (planilha rev.2): 1 abertura · 2 gestão · 3 execução · 4 finalização.
  // Exibição derivada do estado (enquanto o avanço explícito por botão não entra).
  const OS_FASES = ['', 'Abertura', 'Gestão', 'Execução', 'Finalização'];
  // Fase = maior entre a derivada do estado e a fase gravada (avanço explícito
  // pelo botão "enviar para próxima fase"). A fase só anda para frente.
  const osFaseNum = (o) => {
    let d = 1;
    if (o) {
      if (o.status === 'concluida') d = 4;
      else if (['em_execucao', 'parcialmente_concluida'].includes(o.status)) d = 3;
      else if (o.aberturaStatus === 'em_andamento') d = 1;
      else d = 2;
    }
    return Math.max(d, Number(o && o.fase) || 1);
  };
  const osFaseLabel = (o) => { const n = osFaseNum(o); return n + ' · ' + (OS_FASES[n] || ''); };
  const OS_STATUS_OPCOES = [
    ['aberta', 'Aberta'], ['em_execucao', 'Em execução'], ['pendente', 'Pendente'],
    ['aguardando_material', 'Aguardando material'], ['aguardando_insumo', 'Aguardando insumo'],
    ['aguardando_ferramenta', 'Aguardando ferramenta'],
    ['parcialmente_concluida', 'Parcialmente concluída'], ['concluida', 'Concluída'],
  ];
  const OS_ITEM_STATUS = [['pendente', 'Pendente'], ['em_execucao', 'Em execução'], ['concluido', 'Concluído'], ['nao_concluido', 'Não concluído']];
  // Responsabilidade e rótulos da OS variam por empresa/modo. Imóvel (VRI) e
  // predial (VSA/Anhanguera) têm vocabulários diferentes.
  const OS_RESP_IMOVEL = [['Proprietário', 'Proprietário'], ['Locatário', 'Locatário'], ['Contratada', 'Contratada']];
  const OS_RESP_PREDIAL = [['VS', 'VS'], ['Locatário', 'Locatário'], ['Ambos', 'Ambos'], ['Terceiro', 'Terceiro']];
  const osRespOpcoes = () => (modoImovel() ? OS_RESP_IMOVEL : OS_RESP_PREDIAL);
  const osRotulos = () => (modoImovel()
    ? { imovel: 'Imóvel', area: 'Área locada / comum', locatario: 'Locatário', locPh: "Nome ou 'vago'", imPh: 'Ex.: RJM267', arPh: 'Ex.: Kitnet 6' }
    : { imovel: 'Local / unidade', area: 'Área / ambiente', locatario: 'Ocupante', locPh: 'Ocupante (se houver)', imPh: 'Ex.: Galpão 3, Bloco A', arPh: 'Ex.: Doca 2, Recepção' });
  // Especialidades: cadastro semeado em supabase/os.sql (editável numa etapa futura).
  const OS_ESPECIALIDADES = ['Pedreiro', 'Encanador', 'Eletricista', 'Calheiro', 'Carpinteiro', 'Azulejista', 'Esquadrias', 'Civil', 'Elétrica', 'Hidráulica', 'Geral / Generalista'];
  // Ferramentas: cadastro (os_ferramentas). Lista padrão p/ fallback offline.
  const OS_FERRAMENTAS = ['Furadeira', 'Martelete / Rompedor', 'Serra mármore', 'Escada', 'Andaime', 'Betoneira', 'Lixadeira', 'Jogo de chaves', 'Alicate / ferramentas manuais', 'Multímetro', 'Esmerilhadeira'];
  const osItemStatusLabel = (st) => (OS_ITEM_STATUS.find((x) => x[0] === st) || [, '—'])[1];

  // SLA/prazo da OS: verde no prazo, âmbar vencendo (≤3d), vermelho vencida.
  function osSLA(o) {
    if (!o || o.status === 'concluida' || !o.previsaoTermino) return null;
    const hoje = new Date().toISOString().slice(0, 10);
    if (o.previsaoTermino < hoje) return { texto: '⏰ Vencida', cor: '#dc2626' };
    const em3 = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    if (o.previsaoTermino <= em3) return { texto: 'Vence ' + fmtData(o.previsaoTermino), cor: '#d97706' };
    return { texto: 'No prazo', cor: '#16a34a' };
  }

  // Data/hora curta para a timeline (ex.: 16/09 14:30).
  function fmtDataHoraCurta(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return String(iso);
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  // Texto legível de um evento do histórico da OS (campo/de/para vêm da trigger).
  function osHistTexto(h) {
    const campo = h.campo || '';
    if (campo === 'criada') return 'OS criada' + (h.para === 'vistoria' ? ' (a partir da vistoria)' : ' (manual)');
    if (campo === 'status') return 'Status: ' + osStatusLabel(h.de) + ' → ' + osStatusLabel(h.para);
    if (campo === 'executor') return 'Executor: ' + (h.para ? osNome(h.para) : '—');
    if (campo === 'abertura') return h.para === 'concluida' ? 'Abertura concluída' : 'Abertura reaberta';
    if (campo === 'fase') { const n = Number(h.para) || 0; return 'Enviada para a Fase ' + n + (OS_FASES[n] ? ' (' + OS_FASES[n] + ')' : ''); }
    if (campo.indexOf('item ') === 0) return campo.charAt(0).toUpperCase() + campo.slice(1) + ': ' + osItemStatusLabel(h.de) + ' → ' + osItemStatusLabel(h.para);
    return campo;
  }

  // Cache de nomes de usuário (executor/responsável) por id, para o painel.
  // Caches de OS por empresa; limpos ao entrar/sair de empresa (dev plataforma).
  function resetCacheOS() { _osPerfis = null; _osEsp = null; _osFer = null; _osDepts = null; }
  let _osPerfis = null;
  let _osPerfisLista = [];
  async function osPerfis() {
    if (_osPerfis) return _osPerfis;
    _osPerfis = {}; _osPerfisLista = [];
    // Função SECURITY DEFINER: resolve nomes de todos os colegas (inclusive de
    // quem abriu/executa), sem depender da política restritiva de perfis.
    try {
      const { data } = await Auth.client().rpc('os_nomes_empresa');
      (data || []).forEach((u) => { _osPerfis[u.id] = u.nome; _osPerfisLista.push({ id: u.id, nome: u.nome, ativo: u.ativo !== false }); });
    } catch (e) {}
    // Fallback (função ausente): select direto, limitado pela RLS.
    if (!_osPerfisLista.length) {
      try {
        let q = Auth.client().from('perfis').select('id,nome,email,ativo');
        const emp = escopoEmpresaId(); if (emp) q = q.eq('empresa_id', emp);
        const { data } = await q;
        (data || []).forEach((u) => { _osPerfis[u.id] = u.nome || u.email; _osPerfisLista.push({ id: u.id, nome: u.nome || u.email, ativo: u.ativo !== false }); });
      } catch (e) {}
    }
    return _osPerfis;
  }
  const osNome = (id) => (_osPerfis && _osPerfis[id]) || '—';
  // Opções de executor: só usuários ativos (admin e gestor veem a mesma lista).
  const osExecutores = () => _osPerfisLista.filter((u) => u.ativo).map((u) => [u.id, u.nome]);
  // Departamentos da empresa (para rotear a OS — fluxo VSA). Cache em memória.
  let _osDepts = null;
  async function osDepartamentos(forcar) {
    if (_osDepts && !forcar) return _osDepts;
    _osDepts = [];
    try {
      let q = Auth.client().from('departamentos').select('id,nome').order('nome');
      const emp = escopoEmpresaId(); if (emp) q = q.eq('empresa_id', emp);
      const { data } = await q; _osDepts = data || [];
    } catch (e) {}
    return _osDepts;
  }
  const osDeptNome = (id) => { const d = (_osDepts || []).find((x) => x.id === id); return d ? d.nome : '—'; };
  // Opções de departamento que o usuário logado pode escolher. Quem é de um
  // departamento (não-admin/plataforma) só enxerga o próprio — não roteia p/ outras áreas.
  function deptsSelecionaveis(todos) {
    const meu = Auth.atual() || {};
    if (meu.departamentoId && !Auth.ehAdmin() && !Auth.ehPlataforma()) {
      return (todos || []).filter((d) => d.id === meu.departamentoId);
    }
    return todos || [];
  }
  const diasUteis = (ini, fim) => {
    if (!ini || !fim) return null;
    let d = new Date(ini + 'T00:00:00'); const f = new Date(fim + 'T00:00:00');
    if (isNaN(d) || isNaN(f) || f < d) return null;
    let n = 0;
    while (d <= f) { const w = d.getDay(); if (w !== 0 && w !== 6) n++; d = new Date(d.getTime() + 86400000); }
    return n;
  };

  // Especialidades por empresa (cadastro os_especialidades). Cache local para
  // funcionar offline; edição é online (como usuários/departamentos).
  let _osEsp = null;
  function _espCacheKey() { return 'vs_os_esp_' + (empresaAlvoId() || 'x'); }
  async function osEspecialidades(forcar) {
    if (_osEsp && !forcar) return _osEsp;
    // cache local primeiro (offline)
    try { const c = JSON.parse(localStorage.getItem(_espCacheKey()) || 'null'); if (c) _osEsp = c; } catch (e) {}
    try {
      let q = Auth.client().from('os_especialidades').select('id,nome,ativo').order('nome');
      const emp = escopoEmpresaId(); if (emp) q = q.eq('empresa_id', emp);
      const { data, error } = await q;
      if (!error && data) { _osEsp = data; try { localStorage.setItem(_espCacheKey(), JSON.stringify(data)); } catch (e) {} }
    } catch (e) {}
    if (!_osEsp) _osEsp = OS_ESPECIALIDADES.map((n) => ({ id: null, nome: n, ativo: true }));
    return _osEsp;
  }
  const osEspNomes = async () => (await osEspecialidades()).filter((e) => e.ativo).map((e) => e.nome);

  // Ferramentas por empresa (cadastro os_ferramentas). Mesmo padrão das especialidades.
  let _osFer = null;
  function _ferCacheKey() { return 'vs_os_fer_' + (empresaAlvoId() || 'x'); }
  async function osFerramentas(forcar) {
    if (_osFer && !forcar) return _osFer;
    try { const c = JSON.parse(localStorage.getItem(_ferCacheKey()) || 'null'); if (c) _osFer = c; } catch (e) {}
    try {
      let q = Auth.client().from('os_ferramentas').select('id,nome,ativo').order('nome');
      const emp = escopoEmpresaId(); if (emp) q = q.eq('empresa_id', emp);
      const { data, error } = await q;
      if (!error && data) { _osFer = data; try { localStorage.setItem(_ferCacheKey(), JSON.stringify(data)); } catch (e) {} }
    } catch (e) {}
    if (!_osFer) _osFer = OS_FERRAMENTAS.map((n) => ({ id: null, nome: n, ativo: true }));
    return _osFer;
  }
  const osFerrNomes = async () => (await osFerramentas()).filter((e) => e.ativo).map((e) => e.nome);

  async function telaOSEspecialidades() {
    root().innerHTML = `${barra('Especialidades', '/os/cadastros')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    const lista = await osEspecialidades(true);
    const linha = (e) => `
      <div class="card user-row">
        <div class="ur-info"><b>${esc(e.nome)}</b>${e.ativo ? '' : '<div class="muted">inativa</div>'}</div>
        <div class="ur-acoes">
          ${e.id ? `<button class="btn btn-ghost btn-sm" data-esp-tog="${e.id}" data-ativo="${e.ativo ? 1 : 0}">${e.ativo ? 'Desativar' : 'Ativar'}</button>` : '<span class="muted">padrão</span>'}
        </div>
      </div>`;
    root().innerHTML = `${barra('Especialidades', '/os/cadastros')}
      <main class="container">
        <p class="muted">As especialidades aparecem na classificação da OS. Valem só para esta empresa.</p>
        <button class="btn btn-primary btn-block btn-lg" id="esp-nova">+ Nova especialidade</button>
        ${lista.length ? lista.map(linha).join('') : '<p class="muted center">Nenhuma cadastrada.</p>'}
      </main>`;
    bindBack();
    document.getElementById('esp-nova').onclick = async () => {
      const nome = await pedirTexto('Nome da especialidade:', { titulo: 'Nova especialidade', placeholder: 'Ex.: Serralheiro' });
      if (!nome) return;
      try {
        const { error } = await Auth.client().from('os_especialidades').insert({ empresa_id: empresaAlvoId(), nome: nome.trim() });
        if (error) throw error;
        toast('Especialidade adicionada'); telaOSEspecialidades();
      } catch (e) { toast('Não foi possível salvar (offline ou já existe?)'); }
    };
    root().querySelectorAll('[data-esp-tog]').forEach((b) => {
      b.onclick = async () => {
        try {
          const { error } = await Auth.client().from('os_especialidades').update({ ativo: b.dataset.ativo !== '1' }).eq('id', b.dataset.espTog);
          if (error) throw error;
          telaOSEspecialidades();
        } catch (e) { toast('Não foi possível alterar'); }
      };
    });
  }

  // Cadastro de ferramentas (mesmo padrão das especialidades).
  async function telaOSFerramentas() {
    root().innerHTML = `${barra('Ferramentas', '/os/cadastros')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    const lista = await osFerramentas(true);
    const linha = (e) => `
      <div class="card user-row">
        <div class="ur-info"><b>${esc(e.nome)}</b>${e.ativo ? '' : '<div class="muted">inativa</div>'}</div>
        <div class="ur-acoes">
          ${e.id ? `<button class="btn btn-ghost btn-sm" data-fer-tog="${e.id}" data-ativo="${e.ativo ? 1 : 0}">${e.ativo ? 'Desativar' : 'Ativar'}</button>` : '<span class="muted">padrão</span>'}
        </div>
      </div>`;
    root().innerHTML = `${barra('Ferramentas', '/os/cadastros')}
      <main class="container">
        <p class="muted">As ferramentas aparecem na classificação da OS (o gestor escolhe quais levar). Valem só para esta empresa.</p>
        <button class="btn btn-primary btn-block btn-lg" id="fer-nova">+ Nova ferramenta</button>
        ${lista.length ? lista.map(linha).join('') : '<p class="muted center">Nenhuma cadastrada.</p>'}
      </main>`;
    bindBack();
    document.getElementById('fer-nova').onclick = async () => {
      const nome = await pedirTexto('Nome da ferramenta:', { titulo: 'Nova ferramenta', placeholder: 'Ex.: Rompedor' });
      if (!nome) return;
      try {
        const { error } = await Auth.client().from('os_ferramentas').insert({ empresa_id: empresaAlvoId(), nome: nome.trim() });
        if (error) throw error;
        toast('Ferramenta adicionada'); telaOSFerramentas();
      } catch (e) { toast('Não foi possível salvar (offline ou já existe?)'); }
    };
    root().querySelectorAll('[data-fer-tog]').forEach((b) => {
      b.onclick = async () => {
        try {
          const { error } = await Auth.client().from('os_ferramentas').update({ ativo: b.dataset.ativo !== '1' }).eq('id', b.dataset.ferTog);
          if (error) throw error;
          telaOSFerramentas();
        } catch (e) { toast('Não foi possível alterar'); }
      };
    });
  }

  // Hub de Cadastros do sistema: reúne todos os cadastros (especialidades,
  // ferramentas, departamentos e, futuramente, imóveis/áreas via ImobGest).
  function telaOSCadastros() {
    const gestor = podeOS('gerir_os');
    const adminU = Auth.pode('gerenciar_usuarios');
    root().innerHTML = `${barra('Cadastros', '/os')}
      <main class="container os-home">
        <p class="muted">Tudo que o sistema usa para autopreencher e padronizar as OS. Adicione aqui conforme a necessidade.</p>
        <div class="admin-grid">
          ${gestor ? '<button class="card hub-tile" data-go="/os/especialidades">⚙️<span>Especialidades</span></button>' : ''}
          ${gestor ? '<button class="card hub-tile" data-go="/os/ferramentas">🧰<span>Ferramentas</span></button>' : ''}
          ${adminU ? '<button class="card hub-tile" data-go="/os/departamentos">🏢<span>Departamentos</span></button>' : ''}
          <button class="card hub-tile" disabled title="Em breve — integração com o ImobGest" style="opacity:.55;cursor:default">🏠<span>Imóveis (em breve)</span></button>
          <button class="card hub-tile" disabled title="Em breve" style="opacity:.55;cursor:default">📐<span>Áreas (em breve)</span></button>
        </div>
      </main>`;
    bindBack(); bindGo();
  }

  async function telaOSHome() {
    root().innerHTML = `${barra('Ordens de Serviço', '/')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    OSData.sincronizar().catch(() => {}); // não trava a tela (sincroniza em 2º plano)
    const emp = empresaAlvoId();
    const meu = Auth.atual() || {};
    const gestor = podeOS('gerir_os');
    const ehVSA = !modoImovel();            // fluxo por departamento é só na VSA (predial)
    await osPerfis();
    if (ehVSA) await osDepartamentos();

    // Junta o que está no aparelho com o que está na nuvem (sem duplicar por id).
    const porId = {};
    try { (await OSData.listar()).forEach((o) => { if (!emp || o.empresaId === emp) porId[o.id] = o; }); } catch (e) {}
    try {
      const pend = await OSData.idsPendentes();
      if (navigator.onLine) (await OSData.baixarNuvem(emp)).forEach((r) => {
        const o = OSData.daLinha(r);
        if (pend.has(o.id)) return; // mantém o local até sincronizar
        if (!porId[o.id] || porId[o.id].numero) porId[o.id] = { ...porId[o.id], ...o };
      });
    } catch (e) {}
    // Só as OS que o usuário realmente pode ver (evita vazamento do cache local
    // entre contas no mesmo aparelho) e que não estejam inativas.
    // Pendentes de aceite e recusadas ficam na aba "OS direcionadas" (não poluem a grade de tratamento).
    let lista = Object.values(porId).filter((o) => o.ativo !== false && podeVerOS(o) && o.direcionamento !== 'pendente' && o.direcionamento !== 'recusada');
    // VSA: o gestor de departamento vê na grade dele só as OS da sua área.
    if (ehVSA && Auth.pode('gestor_departamento') && !Auth.ehAdmin() && !Auth.ehPlataforma() && meu.departamentoId) {
      lista = lista.filter((o) => o.departamentoId === meu.departamentoId);
    }
    lista.sort((a, b) => (b.numero || 0) - (a.numero || 0));
    // OS direcionadas ao meu departamento, aguardando aceite (badge do tile).
    const recebPend = Object.values(porId).filter((o) => o.ativo !== false && o.direcionamento === 'pendente' && podeResponderDirec(o)).length;
    // Respostas NOVAS às OS que EU direcionei (aceita/recusada ainda não vistas) → aviso.
    const seenTs = direcSeenTs();
    const direcNovas = Object.values(porId).filter((o) => o.direcionadoPor === meu.id && (o.direcionamento === 'aceita' || o.direcionamento === 'recusada') && o.respondidoEm && (o.respondidoEm || '') > seenTs);
    const direcTemRecusa = direcNovas.some((o) => o.direcionamento === 'recusada');

    // Contagem de itens por OS (coluna "Itens") — leve, sem baixar fotos.
    let cntItens = {};
    try { if (navigator.onLine) cntItens = await OSData.contarItens(emp); } catch (e) {}
    const qtdeItens = (o) => cntItens[o.id] != null ? cntItens[o.id] : ((o.itens || []).length || 0);

    // Destaques (reunião): urgente/alta, e início em ≤3 dias ou prazo já vencido com OS ainda não concluída.
    const hoje = new Date().toISOString().slice(0, 10);
    const em3 = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    const concluida = (o) => ['concluida', 'parcialmente_concluida'].includes(o.status);
    const alerta = (o) => o.status !== 'concluida' && (
      ['urgente', 'alta'].includes(o.prioridade) ||
      (o.previsaoInicio && o.previsaoInicio <= em3 && !concluida(o)) ||
      (o.previsaoTermino && o.previsaoTermino < hoje && !concluida(o)));
    const abertas = lista.filter((o) => o.status !== 'concluida');
    const relevantes = abertas.filter(alerta);

    const cartao = (o) => {
      const rascunho = !o.numero;
      const st = o.aberturaStatus === 'em_andamento' ? ['Abertura em andamento', '#d97706'] : [osStatusLabel(o.status), osStatusCor(o.status)];
      const linha2 = [
        o.areaLocada, o.locatario,
        (o.especialidades || []).length ? '🗂️ ' + o.especialidades.join(', ') : '',
        o.prioridade ? 'Prioridade ' + (OS_PRIORIDADE.find((x) => x[0] === o.prioridade) || [, o.prioridade])[1] : '',
        o.executorId ? '👷 ' + osNome(o.executorId) : '',
        o.previsaoInicio ? 'início ' + fmtData(o.previsaoInicio) : '',
      ].filter(Boolean).join(' · ');
      const fil = o.status === 'concluida' ? 'concluida' : o.status === 'em_execucao' ? 'em_execucao' : 'aberta';
      const txt = [o.codigo, o.imovel, o.endereco, o.areaLocada, o.locatario, o.executorId ? osNome(o.executorId) : '', osStatusLabel(o.status), (o.especialidades || []).join(' ')].filter(Boolean).join(' ').toLowerCase();
      const sla = osSLA(o);
      return `
      <div class="card user-row os-card ${alerta(o) ? 'os-alerta' : ''}" data-go="/os/${o.id}" data-filtro="${fil}" data-busca="${esc(txt)}">
        <div class="ur-info">
          <b>${esc(o.codigo || 'OS (rascunho)')} · ${esc(o.imovel || o.endereco || 'Sem imóvel')}</b>
          <div class="muted">${esc(linha2)}</div>
          ${sla ? `<span class="sla-tag" style="--c:${sla.cor}">${esc(sla.texto)}</span>` : ''}
        </div>
        <span class="tag" style="--c:${st[1]}">${esc(st[0])}</span>
      </div>`;
    };

    root().innerHTML = `${barra('Ordens de Serviço', '/')}
      <main class="container os-home">
        <div class="admin-grid os-menus" style="margin-bottom:8px">
          ${podeOS('abrir_os') || gestor ? '<button class="card hub-tile" data-go="/os/nova">➕<span>Abrir OS</span></button>' : ''}
          ${gestor ? '<button class="card hub-tile" data-go="/os/painel">📊<span>Painel</span></button>' : ''}
          ${podeOS('executar_os') ? '<button class="card hub-tile" data-go="/os/executar">🔧<span>Executar OS</span></button>' : ''}
          ${ehVSA && (gestor || Auth.pode('gestor_departamento') || podeOS('abrir_os')) ? `<button class="card hub-tile" data-go="/os/direcionadas">📥<span>Direcionadas${recebPend ? ' <b style="color:#d97706">(' + recebPend + ')</b>' : ''}</span></button>` : ''}
        </div>
        ${gestor || Auth.pode('gerenciar_usuarios') ? `<div class="admin-grid" style="margin:4px 0 8px">
          ${gestor || Auth.pode('gerenciar_usuarios') ? '<button class="card hub-tile" data-go="/os/cadastros">🗂️<span>Cadastros</span></button>' : ''}
          ${Auth.pode('gerenciar_usuarios') ? `<button class="card hub-tile" data-go="/os/usuarios">👥<span>Usuários</span></button>
          <button class="card hub-tile" data-go="/os/inativas">🚫<span>OS inativas</span></button>` : ''}
        </div>` : ''}
        ${direcNovas.length ? `<div class="os-destaque" data-go="/os/direcionadas" style="cursor:pointer;background:${direcTemRecusa ? '#fdecea' : '#eaf7ee'};border:1px solid ${direcTemRecusa ? '#f1b9b9' : '#9bd3ad'};color:${direcTemRecusa ? '#b4232a' : '#166534'}">📣 ${direcNovas.length} resposta(s) às suas OS direcionadas${direcTemRecusa ? ' — <b>há recusa</b>' : ''}. Toque para ver.</div>` : ''}
        ${gestor && relevantes.length ? `<div class="os-destaque"><b>⚠ ${relevantes.length} OS pedem atenção</b><span class="muted"> (urgente/alta ou início próximo)</span></div>` : ''}
        <div class="resumo-mini">
          <div><b>${lista.filter((o) => o.status !== 'concluida' && o.status !== 'em_execucao').length}</b><span>abertas</span></div>
          <div><b>${lista.filter((o) => o.status === 'em_execucao').length}</b><span>em execução</span></div>
          <div><b>${lista.filter((o) => o.status === 'concluida').length}</b><span>concluídas</span></div>
        </div>
        <h2 class="section-title">${gestor ? 'Painel de gestão — todas as OS' : (podeOS('abrir_os') ? 'OS' : 'Minhas OS')} (${lista.length})</h2>
        <p class="muted" style="font-size:.78rem;margin:-4px 0 6px">↔ Arraste a tabela para o lado para ver todas as colunas.</p>
        <div class="os-grid-full"><div id="os-grid"></div></div>
      </main>`;
    bindGo();
    bindBack();
    // Rótulos e cálculos das colunas da Gestão (Fase 2 da planilha).
    const prioLabel = (o) => o.prioridade ? (OS_PRIORIDADE.find((x) => x[0] === o.prioridade) || [, o.prioridade])[1] : '—';
    const complexLabel = (o) => o.complexidade ? (OS_COMPLEXIDADE.find((x) => x[0] === o.complexidade) || [, o.complexidade])[1] : '—';
    const recursoLabel = (v) => v ? (OS_RECURSO.find((x) => x[0] === v) || [, v])[1] : '—';
    const dataPart = (iso) => (iso ? String(iso).slice(0, 10) : '');
    const emExec = (o) => ['em_execucao', 'parcialmente_concluida', 'concluida'].includes(o.status);
    // Previsão é substituída pela realidade quando a OS entra em execução/conclui.
    const inicioEf = (o) => (emExec(o) && o.inicioReal) ? dataPart(o.inicioReal) : (o.previsaoInicio || '');
    const terminoEf = (o) => (concluida(o) && o.terminoReal) ? dataPart(o.terminoReal) : (o.previsaoTermino || '');
    const inicioReal = (o) => emExec(o) && o.inicioReal;
    const terminoRealUsado = (o) => concluida(o) && o.terminoReal;
    const cellData = (iso, real) => iso ? (real ? `<b>${esc(fmtData(iso))}</b>` : esc(fmtData(iso))) : '—';
    const logTempo = (o) => (o.abertaEm && o.aberturaConcluidaEm)
      ? Math.round(((new Date(o.aberturaConcluidaEm) - new Date(o.abertaEm)) / 3600000) * 10) / 10 : null;

    GridFiltravel.montar(document.getElementById('os-grid'), {
      id: 'os-painel-' + (gestor ? 'gestor' : 'user') + (ehVSA ? '-vsa' : '-vri'),
      pagina: 5,
      rows: lista,
      onRow: (o) => nav('/os/' + o.id),
      rowClass: (o) => (alerta(o) ? 'os-alerta' : ''),
      vazio: 'Nenhuma OS com esses filtros.',
      acoesLinha: [{ icone: '📄', titulo: 'Baixar PDF sem abrir a OS', onClick: async (o) => {
        try { const full = await OSData.obterCompleto(o.id); await gerarPDFOrdemServico(full); } catch (e) { toast('Erro ao gerar PDF'); }
      } }],
      cols: [
        { key: 'codigo', label: 'OS Nº', tipo: 'texto', get: (o) => o.codigo || '(rascunho)' },
        { key: 'imovel', label: 'Imóvel', tipo: 'texto', get: (o) => o.imovel || o.endereco || '—' },
        { key: 'area', label: 'Área locada/comum', tipo: 'texto', get: (o) => o.areaLocada || '—' },
        ...(ehVSA ? [{ key: 'departamento', label: 'Departamento', tipo: 'selecao', get: (o) => (o.departamentoId ? osDeptNome(o.departamentoId) : '—') }] : []),
        { key: 'abriu', label: 'Quem abriu', tipo: 'selecao', get: (o) => osNome(o.abertaPor || ((o.sessoes || []).find((s) => s.fase === 'abertura') || {}).usuarioId) },
        { key: 'abertura', label: 'Data abertura', tipo: 'data', get: (o) => dataPart(o.abertaEm), render: (o) => esc(o.abertaEm ? fmtData(o.abertaEm) : '—') },
        { key: 'tempo', label: 'Tempo (h)', tipo: 'num', align: 'center', get: logTempo, render: (o) => { const t = logTempo(o); return t == null ? '—' : String(t); } },
        { key: 'geo', label: 'Lat/Long = Endereço?', tipo: 'selecao', align: 'center', get: () => '—' },
        { key: 'itens', label: 'Itens', tipo: 'num', align: 'center', get: qtdeItens },
        { key: 'status', label: 'Status', tipo: 'selecao', get: (o) => osStatusLabel(o.status),
          render: (o) => `<span class="tag" style="--c:${osStatusCor(o.status)}">${esc(osStatusLabel(o.status))}</span>` },
        { key: 'fase', label: 'Fase', tipo: 'selecao', align: 'center', get: (o) => osFaseLabel(o) },
        // Classificação do gestor: só aparece para quem gere (executor não vê).
        ...(gestor ? [
        { key: 'responsabilidade', label: 'Responsabilidade', tipo: 'selecao', get: (o) => o.responsabilidade || '—' },
        { key: 'prioridade', label: 'Prioridade', tipo: 'selecao', align: 'center', get: prioLabel },
        { key: 'complexidade', label: 'Complexidade', tipo: 'selecao', align: 'center', get: complexLabel },
        { key: 'especialidades', label: 'Especialidades', tipo: 'texto', get: (o) => (o.especialidades || []).join(', ') },
        { key: 'ferramentas', label: 'Ferramentas', tipo: 'texto', get: (o) => o.ferramentas || '—' },
        { key: 'insumos', label: 'Insumos', tipo: 'texto', get: (o) => o.insumos || '—' },
        { key: 'mdo', label: 'MDO', tipo: 'selecao', align: 'center', get: (o) => osMdoLabel(o.maoDeObra) },
        ] : []),
        { key: 'executor', label: 'Previsão quem executará', tipo: 'selecao', get: (o) => (o.executorId ? osNome(o.executorId) : '—') },
        { key: 'prevIni', label: 'Previsão início', tipo: 'data', get: (o) => (o.previsaoInicio || ''), render: (o) => esc(o.previsaoInicio ? fmtData(o.previsaoInicio) : '—') },
        { key: 'prevFim', label: 'Previsão término', tipo: 'data', get: (o) => (o.previsaoTermino || ''), render: (o) => esc(o.previsaoTermino ? fmtData(o.previsaoTermino) : '—') },
        { key: 'prevDias', label: 'Previsão dias úteis', tipo: 'num', align: 'center', get: (o) => diasUteis(o.previsaoInicio || null, o.previsaoTermino || null) },
        { key: 'dataIni', label: 'Data início', tipo: 'data', get: (o) => dataPart(o.inicioReal), render: (o) => esc(o.inicioReal ? fmtData(o.inicioReal) : '—') },
        { key: 'dataFim', label: 'Data fim', tipo: 'data', get: (o) => dataPart(o.terminoReal), render: (o) => esc(o.terminoReal ? fmtData(o.terminoReal) : '—') },
        { key: 'diasExec', label: 'Dias exec.', tipo: 'num', align: 'center', get: (o) => diasUteis(dataPart(o.inicioReal) || null, dataPart(o.terminoReal) || null) },
        ...(gestor ? [{ key: 'cvcgrq', label: 'CV/CG/RQ', tipo: 'texto', get: (o) => o.cvCgRq || '—' }] : []),
      ],
    });
  }

  // Menu "Executar OS": só as OS liberadas para o usuário logado executar.
  async function telaOSExecutar() {
    root().innerHTML = `${barra('Executar OS', '/os')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    OSData.sincronizar().catch(() => {});
    await osPerfis();
    const emp = empresaAlvoId();
    const meu = Auth.atual() || {};
    const porId = {};
    try { (await OSData.listar()).forEach((o) => { if (!emp || o.empresaId === emp) porId[o.id] = o; }); } catch (e) {}
    try { const pend = await OSData.idsPendentes(); if (navigator.onLine) (await OSData.baixarNuvem(emp)).forEach((r) => { const o = OSData.daLinha(r); if (pend.has(o.id)) return; if (!porId[o.id] || porId[o.id].numero) porId[o.id] = { ...porId[o.id], ...o }; }); } catch (e) {}
    // Liberadas para execução e ainda não concluídas. O executor vê só as dele e
    // só enquanto estão na Fase 3 (ao enviar p/ o gestor, Fase 4, saem da lista).
    const gestor = podeOS('gerir_os');
    let lista = Object.values(porId).filter((o) => o.ativo !== false && o.status !== 'concluida' && podeVerOS(o) && (gestor ? osFaseNum(o) >= 3 : osFaseNum(o) === 3));
    if (!gestor) lista = lista.filter((o) => o.executorId === meu.id);
    lista.sort((a, b) => (b.numero || 0) - (a.numero || 0));
    const card = (o) => {
      const sla = osSLA(o);
      const linha2 = [o.areaLocada, o.locatario, o.executorId ? '👷 ' + osNome(o.executorId) : '', o.previsaoInicio ? 'início ' + fmtData(o.previsaoInicio) : ''].filter(Boolean).join(' · ');
      return `<div class="card user-row os-card ${alertaSimple(o) ? 'os-alerta' : ''}" data-go="/os/${o.id}">
        <div class="ur-info"><b>${esc(o.codigo || '(rascunho)')} · ${esc(o.imovel || o.endereco || 'Sem imóvel')}</b>
          <div class="muted">${esc(linha2)}</div>
          ${sla ? `<span class="sla-tag" style="--c:${sla.cor}">${esc(sla.texto)}</span>` : ''}</div>
        <span class="tag" style="--c:${osStatusCor(o.status)}">${esc(osStatusLabel(o.status))}</span>
      </div>`;
    };
    root().innerHTML = `${barra('Executar OS', '/os')}
      <main class="container">
        <p class="muted">OS liberadas para você executar. Toque para registrar a execução (fotos do depois, status e observações).</p>
        <h2 class="section-title">A executar (${lista.length})</h2>
        ${lista.map(card).join('') || '<p class="muted center">Nenhuma OS liberada para você no momento.</p>'}
      </main>`;
    bindGo(); bindBack();
  }
  // SLA simples usado em telas sem a closure de destaques.
  function alertaSimple(o) {
    if (o.status === 'concluida') return false;
    const hoje = new Date().toISOString().slice(0, 10);
    const em3 = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    return ['urgente', 'alta'].includes(o.prioridade) || (o.previsaoTermino && o.previsaoTermino < hoje) || (o.previsaoInicio && o.previsaoInicio <= em3);
  }

  // Quem pode ACEITAR/RECUSAR uma OS direcionada a um departamento.
  // REGRA: quem DIRECIONOU não responde — quem recebe (a área de destino) é que
  // aceita/recusa. Qualquer pessoa do departamento de destino que trabalhe com OS
  // pode pegar a OS (não precisa ser o gestor).
  function podeResponderDirec(o) {
    const meu = Auth.atual() || {};
    if (o.direcionadoPor && o.direcionadoPor === meu.id) return false; // enviei → só acompanho
    if (Auth.ehPlataforma() || Auth.ehAdmin()) return true;
    const doDept = !!meu.departamentoId && o.departamentoId === meu.departamentoId;
    return doDept && (podeOS('gerir_os') || podeOS('executar_os') || Auth.pode('gestor_departamento'));
  }
  const DIREC_LABEL = { pendente: ['Aguardando aceite', '#d97706'], aceita: ['Aceita', '#16a34a'], recusada: ['Recusada', '#dc2626'] };
  // "Visto" das respostas de direcionamento (por usuário, neste aparelho) — para
  // avisar o solicitante quando a OS que ele direcionou foi aceita/recusada.
  const _direcSeenKey = () => 'vs_direc_seen_' + ((Auth.atual() || {}).id || 'x');
  const direcSeenTs = () => { try { return localStorage.getItem(_direcSeenKey()) || ''; } catch (e) { return ''; } };
  const marcarDirecVisto = (ts) => { try { if (ts && ts > direcSeenTs()) localStorage.setItem(_direcSeenKey(), ts); } catch (e) {} };

  // Aba "OS direcionadas": caixa de entrada do departamento (aceitar/recusar) e
  // acompanhamento das que EU enviei (com o motivo da recusa).
  async function telaOSDirecionadas() {
    root().innerHTML = `${barra('OS direcionadas', '/os')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    OSData.sincronizar().catch(() => {});
    await osPerfis(); await osDepartamentos();
    const emp = empresaAlvoId();
    const meu = Auth.atual() || {};
    const admin = Auth.ehAdmin() || Auth.ehPlataforma();
    const porId = {};
    try { (await OSData.listar()).forEach((o) => { if (!emp || o.empresaId === emp) porId[o.id] = o; }); } catch (e) {}
    try { const pend = await OSData.idsPendentes(); if (navigator.onLine) (await OSData.baixarNuvem(emp)).forEach((r) => { const o = OSData.daLinha(r); if (pend.has(o.id)) return; if (!porId[o.id] || porId[o.id].numero) porId[o.id] = { ...porId[o.id], ...o }; }); } catch (e) {}
    const todas = Object.values(porId).filter((o) => o.ativo !== false);
    const recebidas = todas.filter((o) => o.direcionamento === 'pendente' && podeResponderDirec(o)).sort((a, b) => (b.numero || 0) - (a.numero || 0));
    const enviadas = todas.filter((o) => o.direcionadoPor === meu.id && o.direcionamento).sort((a, b) => (b.numero || 0) - (a.numero || 0));
    // Marca as respostas como vistas (tira o aviso da home de OS).
    marcarDirecVisto(enviadas.reduce((m, o) => (o.respondidoEm && o.respondidoEm > m) ? o.respondidoEm : m, ''));

    const linhaRec = (o) => `
      <div class="card">
        <div class="vist-card-top"><strong>${esc(o.codigo || '(rascunho)')} · ${esc(o.imovel || o.endereco || 'Sem local')}</strong>
          <span class="tag" style="--c:#d97706">📥 Para ${esc(osDeptNome(o.departamentoId))}</span></div>
        <div class="muted">${esc([o.areaLocada, o.locatario, 'Enviada por ' + osNome(o.direcionadoPor)].filter(Boolean).join(' · '))}</div>
        ${o.observacoes ? `<div class="muted" style="margin-top:4px">${esc(o.observacoes)}</div>` : ''}
        <div class="row" style="gap:8px;margin-top:8px">
          <button class="btn btn-ghost btn-sm" data-abrir="${o.id}">Ver detalhes</button>
          <button class="btn btn-ok btn-sm" data-aceitar="${o.id}">✓ Aceitar</button>
          <button class="btn btn-danger-ghost btn-sm" data-recusar="${o.id}">✕ Recusar</button>
        </div>
      </div>`;
    const linhaEnv = (o) => { const st = DIREC_LABEL[o.direcionamento] || ['—', '#6b7280']; return `
      <div class="card user-row os-card" data-abrir="${o.id}">
        <div class="ur-info">
          <b>${esc(o.codigo || '(rascunho)')} · ${esc(o.imovel || o.endereco || 'Sem local')}</b>
          <div class="muted">Para 🏢 ${esc(osDeptNome(o.departamentoId))}${o.respondidoPor ? ' · resp. ' + esc(osNome(o.respondidoPor)) : ''}</div>
          ${o.direcionamento === 'recusada' && o.direcionamentoMotivo ? `<div class="os-destaque" style="background:#fdecea;border:1px solid #f1b9b9;color:#b4232a;margin-top:6px"><b>Motivo da recusa:</b> ${esc(o.direcionamentoMotivo)}</div>` : ''}
        </div>
        <span class="tag" style="--c:${st[1]}">${esc(st[0])}</span>
      </div>`; };

    root().innerHTML = `${barra('OS direcionadas', '/os')}
      <main class="container">
        <h2 class="section-title">📥 Recebidas — a responder (${recebidas.length})</h2>
        <p class="muted">OS direcionadas ao seu departamento. Aceite (vai para a grade de tratamento) ou recuse com justificativa.</p>
        ${recebidas.map(linhaRec).join('') || '<p class="muted center">Nenhuma OS aguardando sua resposta.</p>'}
        <h2 class="section-title" style="margin-top:16px">📤 Enviadas por mim (${enviadas.length})</h2>
        ${enviadas.map(linhaEnv).join('') || '<p class="muted center">Você não direcionou nenhuma OS.</p>'}
      </main>`;
    bindBack();
    root().querySelectorAll('[data-abrir]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); nav('/os/' + b.dataset.abrir); }; });
    root().querySelectorAll('[data-aceitar]').forEach((b) => { b.onclick = async (e) => {
      e.stopPropagation();
      const o = porId[b.dataset.aceitar]; if (!o) return;
      await OSData.atualizarCabecalho(o, { direcionamento: 'aceita', respondidoPor: meu.id, respondidoEm: new Date().toISOString(), executorId: o.executorId || meu.id });
      toast('OS aceita — foi para a grade'); telaOSDirecionadas();
    }; });
    root().querySelectorAll('[data-recusar]').forEach((b) => { b.onclick = async (e) => {
      e.stopPropagation();
      const o = porId[b.dataset.recusar]; if (!o) return;
      const motivo = await pedirTexto('Por que está recusando esta OS? O solicitante verá a justificativa.', { titulo: 'Recusar OS', placeholder: 'Motivo da recusa' });
      if (!motivo) return;
      await OSData.atualizarCabecalho(o, { direcionamento: 'recusada', direcionamentoMotivo: motivo, respondidoPor: meu.id, respondidoEm: new Date().toISOString() });
      toast('OS recusada — o solicitante verá o motivo'); telaOSDirecionadas();
    }; });
  }

  // Aba de OS inativas (só administrador): reativar ou excluir definitivamente.
  async function telaOSInativas() {
    const admin = Auth.pode('gerenciar_usuarios') || Auth.ehAdmin();
    if (!admin) { toast('Acesso restrito ao administrador'); return nav('/os'); }
    root().innerHTML = `${barra('OS inativas', '/os')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    await osPerfis();
    const emp = empresaAlvoId();
    const porId = {};
    try { (await OSData.listar()).forEach((o) => { if (!emp || o.empresaId === emp) porId[o.id] = o; }); } catch (e) {}
    try { const pend = await OSData.idsPendentes(); if (navigator.onLine) (await OSData.baixarNuvem(emp)).forEach((r) => { const o = OSData.daLinha(r); if (pend.has(o.id)) return; porId[o.id] = { ...porId[o.id], ...o }; }); } catch (e) {}
    const lista = Object.values(porId).filter((o) => o.ativo === false).sort((a, b) => (b.numero || 0) - (a.numero || 0));
    root().innerHTML = `${barra('OS inativas', '/os')}
      <main class="container">
        <p class="muted">OS inativadas. Reative para voltar à grade, ou exclua definitivamente (não dá para desfazer).</p>
        <h2 class="section-title">Inativas (${lista.length})</h2>
        ${lista.map((o) => `
          <div class="card user-row">
            <div class="ur-info"><b>${esc(o.codigo || '(rascunho)')} · ${esc(o.imovel || o.endereco || 'Sem imóvel')}</b>
              <div class="muted">${esc([o.areaLocada, o.locatario, osStatusLabel(o.status)].filter(Boolean).join(' · '))}</div></div>
            <button class="btn btn-ghost btn-sm" data-reativar="${o.id}">↩ Reativar</button>
            <button class="btn btn-danger-ghost btn-sm" data-excluir="${o.id}">🗑 Excluir</button>
          </div>`).join('') || '<p class="muted center">Nenhuma OS inativa.</p>'}
      </main>`;
    bindBack();
    root().querySelectorAll('[data-reativar]').forEach((b) => { b.onclick = async () => {
      const o = porId[b.dataset.reativar]; if (!o) return;
      await OSData.atualizarCabecalho(o, { ativo: true }); toast('OS reativada'); telaOSInativas();
    }; });
    root().querySelectorAll('[data-excluir]').forEach((b) => { b.onclick = async () => {
      if (!(await confirmar('Excluir esta OS DEFINITIVAMENTE? Não dá para desfazer.', { titulo: 'Excluir definitivamente', okLabel: 'Excluir', perigo: true }))) return;
      try { await OSData.excluir(b.dataset.excluir); toast('OS excluída'); } catch (e) { toast('Sem permissão ou sem conexão'); }
      telaOSInativas();
    }; });
  }

  async function telaOSDetalhe(id) {
    root().innerHTML = `${barra('OS', '/os')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    await osPerfis();
    const os = await OSData.obterCompleto(id);
    if (!os) { toast('OS não encontrada'); return nav('/os'); }
    if (!podeVerOS(os)) { toast('Você não tem acesso a esta OS'); return nav('/os'); }
    const meu = Auth.atual() || {};
    const gestor = podeOS('gerir_os');
    const souExecutor = podeOS('executar_os') && os.executorId === meu.id;
    const emAbertura = os.aberturaStatus === 'em_andamento';
    const ehVSA = !modoImovel();                       // fluxo por departamento + assinatura no fim
    if (ehVSA) await osDepartamentos();
    const deptsCad = (ehVSA && gestor) ? deptsSelecionaveis(_osDepts || []) : [];
    const tratamentoConcluido = ['parcialmente_concluida', 'concluida'].includes(os.status);
    const concluida = os.status === 'concluida'; // concluída = somente leitura (abre nova p/ refazer)
    // Quem ABRIU a OS (ou admin) pode editar os dados/itens dela a qualquer
    // momento, até ser concluída (reunião 24/11). O executor NÃO edita o que veio
    // de quem abriu. Na Fase 1 (rascunho) o gestor/qualquer abridor também continua.
    const souAbridor = !!meu.id && os.abertaPor === meu.id;
    const podeEditarAbertura = !concluida && (emAbertura ? (gestor || podeOS('abrir_os')) : (souAbridor || Auth.ehAdmin()));
    const espCadastro = gestor ? await osEspNomes() : [];
    // inclui especialidades já atribuídas que porventura não estejam mais no cadastro
    const espOpcoes = [...new Set(espCadastro.concat(os.especialidades || []))];
    // Ferramentas: cadastro (chips multi-seleção). Guardadas como texto "A, B, C".
    const ferCadastro = gestor ? await osFerrNomes() : [];
    const ferSel = String(os.ferramentas || '').split(',').map((s) => s.trim()).filter(Boolean);
    const ferOpcoes = [...new Set(ferCadastro.concat(ferSel))];

    const stTxt = emAbertura ? 'Abertura em andamento' : osStatusLabel(os.status);
    const du = diasUteis(os.previsaoInicio, os.previsaoTermino);

    const itemCard = (it) => {
      const nc = it.statusItem;
      const cor = nc === 'concluido' ? '#16a34a' : nc === 'nao_concluido' ? '#dc2626' : nc === 'em_execucao' ? '#d97706' : '#6b7280';
      const fotosA = (it.fotosAntes || []).map((f) => `<div class="foto-thumb"><img src="${f.url}"></div>`).join('');
      const fotosD = (it.fotosDepois || []).map((f) => `<div class="foto-thumb"><img src="${f.url}"></div>`).join('');
      return `
      <div class="card">
        <div class="vist-card-top"><strong>${esc(it.codigo ? it.codigo + ' · ' : '')}${esc(it.ambiente)} · ${esc(it.item)}</strong>
          <span class="tag" style="--c:${cor}">${esc(osItemStatusLabel(it.statusItem))}</span></div>
        ${it.observacao ? `<div class="muted">${esc(it.observacao)}</div>` : ''}
        ${(it.tarefas || []).length ? `<div class="muted" style="margin-top:6px">Etapas (${it.tarefas.filter((t) => t.feito).length}/${it.tarefas.length}):<ul class="os-etapas">${it.tarefas.map((t) => `<li class="${t.feito ? 'feito' : ''}">${t.feito ? '☑' : '☐'} ${esc(t.texto)}</li>`).join('')}</ul></div>` : ''}
        ${fotosA ? `<div class="muted" style="margin-top:6px">Antes:</div><div class="fotos-row">${fotosA}</div>` : ''}
        ${fotosD ? `<div class="muted" style="margin-top:6px">Depois:</div><div class="fotos-row">${fotosD}</div>` : ''}
        ${it.notaExecucao ? `<div class="muted" style="margin-top:6px">Execução: ${esc(it.notaExecucao)}</div>` : ''}
        ${(souExecutor || gestor) && !emAbertura && !concluida ? `<button class="btn btn-ghost btn-sm btn-block" data-exec-item="${it.id}" style="margin-top:8px">${souExecutor ? 'Registrar execução' : 'Ajustar item (gestor)'}</button>` : ''}
        ${podeEditarAbertura ? `<div class="row" style="gap:8px;margin-top:8px"><button class="btn btn-ghost btn-sm" data-item-edit="${it.id}">✎ Editar</button><button class="btn btn-danger-ghost btn-sm" data-item-del="${it.id}">✕ Remover</button></div>` : ''}
      </div>`;
    };

    // Bloco de classificação do gestor (Fase 2).
    const opsExec = osExecutores();
    const blocoGestor = !gestor ? '' : `
      <section class="bloco"${concluida ? ' style="opacity:.7;pointer-events:none"' : ''}><h3>Classificação (gestor)</h3>
        ${concluida ? '' : '<p class="muted" style="font-size:.8rem;margin-top:-4px">Salva automaticamente ao preencher cada campo.</p>'}
        ${campoSel('g-tipo', 'Tipo de OS', os.tipo || 'corretiva', OS_TIPO)}
        ${campoSel('g-resp', 'Responsabilidade', os.responsabilidade || '', [['', '—']].concat(osRespOpcoes()))}
        ${campoSel('g-prio', 'Prioridade', os.prioridade || '', [['', '—']].concat(OS_PRIORIDADE))}
        ${campoSel('g-comp', 'Complexidade', os.complexidade || '', [['', '—']].concat(OS_COMPLEXIDADE))}
        <span class="field-label">Área do responsável (especialidades)</span>
        <div class="chips" id="g-esp">${espOpcoes.map((e) => `<button type="button" class="chip ${(os.especialidades || []).includes(e) ? 'sel' : ''}" data-esp="${esc(e)}" style="--c:#1C4F9A">${esc(e)}</button>`).join('')}</div>
        <button type="button" class="btn btn-ghost btn-sm" data-go="/os/especialidades">Editar áreas</button>
        <span class="field-label">Ferramentas (selecione as necessárias)</span>
        <div class="chips" id="g-fer">${ferOpcoes.map((e) => `<button type="button" class="chip ${ferSel.includes(e) ? 'sel' : ''}" data-fer="${esc(e)}" style="--c:#1C4F9A">${esc(e)}</button>`).join('')}</div>
        <button type="button" class="btn btn-ghost btn-sm" data-go="/os/ferramentas">Editar ferramentas</button>
        ${campoArea('g-ins', 'Insumos (texto livre)', os.insumos || '', 2, 'Ex.: 3 sacos de cimento; 40 sacos de areia; 2 latas de tinta')}
        ${campoSel('g-mdo', 'Mão de obra', os.maoDeObra || '', [['', '—']].concat(OS_MDO))}
        ${ehVSA ? campoSel('g-dept', 'Departamento (área)', os.departamentoId || '', [['', '—']].concat(deptsCad.map((d) => [d.id, d.nome]))) : ''}
        ${os.departamentoId ? `<p class="muted">Direcionada ao departamento <b>${esc(osDeptNome(os.departamentoId))}</b> — quem aceitar na área trata a OS (sem escolher executor aqui).</p>` : campoSel('g-exec', 'Executor', os.executorId || '', [['', '—']].concat(opsExec))}
        <div class="row">
          ${campo('g-pini', 'Previsão início', os.previsaoInicio || '', 'date')}
          ${campo('g-pfim', 'Previsão término', os.previsaoTermino || '', 'date')}
        </div>
        ${du != null ? `<p class="muted">Prazo: ${du} dia(s) útil(eis)</p>` : ''}
        ${osFaseNum(os) === 4 ? campo('g-cvcgrq', 'CV / CG / RQ (compras — última etapa)', os.cvCgRq || '', 'text', 'Ex.: CV 1234; RQ 567') : (os.cvCgRq ? `<p class="muted">CV / CG / RQ: ${esc(os.cvCgRq)} <span style="font-size:.8rem">(editável na Finalização — Fase 4)</span></p>` : '')}
        ${campoSel('g-status', 'Status da OS', os.status || 'aberta', OS_STATUS_OPCOES)}
        ${concluida ? '' : '<button class="btn btn-ghost btn-block btn-sm" id="g-salvar">✓ Salvo automaticamente</button>'}
      </section>`;

    root().innerHTML = `${barra(os.codigo || 'OS', '/os')}
      <main class="container form-item">
        <div class="hub-head"><div class="muted">${esc(os.imovel || os.endereco || '')}${os.areaLocada ? ' · ' + esc(os.areaLocada) : ''}</div>
          <span class="badge" style="background:${osStatusCor(os.status)};color:#fff">${esc(stTxt)}</span></div>
        ${(() => { const s = osSLA(os); return s ? `<span class="sla-tag" style="--c:${s.cor};margin-bottom:8px;display:inline-block">${esc(s.texto)}</span>` : ''; })()}
        ${concluida ? '<div class="os-destaque" style="background:#eaf7ee;border:1px solid #9bd3ad;color:#166534;margin-bottom:10px">✅ OS concluída — <b>somente leitura</b>. Para refazer algo, abra uma nova OS.</div>' : ''}
        <p class="muted">Tipo: ${esc(osTipoLabel(os.tipo))}</p>
        ${os.endereco ? `<p class="muted">Endereço: ${esc(os.endereco)}</p>` : ''}
        ${os.locatario ? `<p class="muted">Locatário: ${esc(os.locatario)}</p>` : ''}
        ${os.vistoriaId && (Auth.pode('ver_todos') || Auth.pode('ver_departamento') || Auth.pode('criar_vistorias')) ? `<button class="btn btn-ghost btn-sm" data-go="/v/${esc(os.vistoriaId)}">🔗 Ver vistoria de origem</button>` : ''}
        ${os.observacoes ? `<p>${esc(os.observacoes)}</p>` : ''}
        ${podeEditarAbertura ? (() => { const rot = osRotulos(); return `
        <details class="bloco" id="os-edit-abertura"><summary style="cursor:pointer;font-weight:600">✏️ Editar dados da OS</summary>
          <p class="muted" style="font-size:.8rem;margin-top:4px">Salva automaticamente. Só quem abriu a OS edita.</p>
          ${campo('oe-imovel', rot.imovel, os.imovel || '', 'text')}
          ${campo('oe-endereco', 'Endereço', os.endereco || '', 'text')}
          ${campo('oe-area', rot.area, os.areaLocada || '', 'text')}
          ${modoImovel() ? campo('oe-locatario', rot.locatario, os.locatario || '', 'text') : ''}
          ${campo('oe-cnpj', 'CNPJ do cliente (p/ o portal por CNPJ)', os.cnpjCliente || '', 'text', '00.000.000/0000-00', 'data-doc="1" inputmode="numeric" maxlength="18"')}
          ${campoArea('oe-obs', 'Observações', os.observacoes || '', 2, '')}
        </details>`; })() : ''}
        ${ehVSA && os.departamentoId ? (() => {
          const nomeDept = osDeptNome(os.departamentoId);
          if (os.direcionamento === 'pendente') return `<div class="os-destaque" style="background:#fff7e6;border:1px solid #f0c674;color:#8a5a00;margin-bottom:10px">📥 Direcionada para <b>${esc(nomeDept)}</b> — aguardando aceite.${podeResponderDirec(os) ? `<div class="row" style="gap:8px;margin-top:8px"><button class="btn btn-ok btn-sm" id="dir-aceitar">✓ Aceitar</button><button class="btn btn-danger-ghost btn-sm" id="dir-recusar">✕ Recusar</button></div>` : ''}</div>`;
          if (os.direcionamento === 'recusada') return `<div class="os-destaque" style="background:#fdecea;border:1px solid #f1b9b9;color:#b4232a;margin-bottom:10px">✕ <b>${esc(nomeDept)}</b> recusou esta OS.${os.direcionamentoMotivo ? ' <b>Motivo:</b> ' + esc(os.direcionamentoMotivo) : ''}</div>`;
          return `<p class="muted">Departamento: ${esc(nomeDept)}${os.direcionamento === 'aceita' ? ' · ✅ aceita' : ''}</p>`;
        })() : ''}
        ${os.executorId ? `<p class="muted">Executor: ${esc(osNome(os.executorId))}${os.prioridade ? ' · Prioridade ' + (OS_PRIORIDADE.find((x) => x[0] === os.prioridade) || [, os.prioridade])[1] : ''}</p>` : ''}

        ${(() => {
          const f = osFaseNum(os);
          const btns = [];
          if (f === 1 && (gestor || podeOS('abrir_os'))) btns.push('<button class="btn btn-ok btn-block btn-lg" id="os-fase-2">➡ Enviar para a Gestão (Fase 2)</button>');
          if (f === 2 && gestor) btns.push('<button class="btn btn-primary btn-block btn-lg" id="os-fase-3">➡ Enviar para Execução (Fase 3)</button>');
          if (f === 3 && (souExecutor || gestor)) btns.push('<button class="btn btn-primary btn-block btn-lg" id="os-fase-4">✅ ' + (souExecutor && !gestor ? 'Concluí minha parte — enviar ao gestor' : 'Enviar para Finalização (Fase 4)') + '</button>');
          if (f === 4 && gestor && os.status !== 'concluida') btns.push('<button class="btn btn-ok btn-block btn-lg" id="os-fase-fim">✅ Concluir OS</button>');
          return `<div class="os-fluxo"><p class="muted" style="margin:0 0 6px">Fluxo: <b>${esc(osFaseLabel(os))}</b></p>${btns.join('')}${f === 1 ? '<p class="muted" style="margin:4px 0 10px;font-size:.8rem">A abertura fica editável até ser enviada (você ou outro usuário pode continuar depois).</p>' : ''}</div>`;
        })()}

        ${souExecutor && !emAbertura && os.status !== 'concluida' ? `<button class="btn btn-primary btn-block btn-lg" id="os-iniciar-exec">▶ Iniciar / registrar visita (GPS)</button>` : ''}

        ${blocoGestor}

        <h2 class="section-title">Itens (${(os.itens || []).length})</h2>
        ${(os.itens || []).map(itemCard).join('') || '<p class="muted center">Sem itens.</p>'}
        ${podeEditarAbertura ? '<button class="btn btn-ghost btn-block" id="os-add-item">+ Adicionar item</button>' : ''}

        ${(os.historico || []).length ? `<h2 class="section-title">Histórico</h2>
          <div class="os-timeline">
            ${os.historico.slice().reverse().map((h) => `<div class="tl-item"><span class="tl-quando">${esc(fmtDataHoraCurta(h.em))}</span><div class="tl-texto">${esc(osHistTexto(h))}${h.usuarioId ? ` <span class="muted">· ${esc(osNome(h.usuarioId))}</span>` : ''}</div></div>`).join('')}
          </div>` : ''}

        <div class="hub-actions" style="margin-top:12px">
          <button class="btn btn-primary" id="os-pdf">📄 Gerar PDF</button>
          ${(gestor || souAbridor) ? `<button class="btn btn-ok" id="os-publicar">🌐 ${os.pdfClienteUrl ? 'Atualizar no portal do cliente' : 'Publicar p/ cliente (CNPJ)'}</button>` : ''}
          <button class="btn btn-ghost" id="os-sync">Sincronizar</button>
          ${gestor || emAbertura ? '<button class="btn btn-danger-ghost" id="os-inativar">🗂️ Inativar OS</button>' : ''}
        </div>
      </main>`;
    bindBack();
    bindGo();

    const pf = document.getElementById('os-pdf');
    if (pf) pf.onclick = () => gerarPDFOrdemServico(os);
    const pub = document.getElementById('os-publicar');
    if (pub) pub.onclick = async () => {
      let cnpj = String(os.cnpjCliente || '').replace(/\D/g, '');
      if (cnpj.length < 11) {
        const v = await pedirTexto('Informe o CNPJ (ou CPF) do cliente que vai acessar pelo portal:', { titulo: 'Publicar p/ cliente', placeholder: '00.000.000/0000-00', valor: os.cnpjCliente || '' });
        if (!v) return;
        cnpj = String(v).replace(/\D/g, '');
        if (cnpj.length < 11) return toast('Documento inválido (informe o CNPJ ou CPF completo).');
      }
      if (!navigator.onLine) return toast('Precisa de internet para publicar no portal.');
      pub.disabled = true;
      try {
        toast('Gerando PDF e publicando...');
        const blob = await gerarPDFOrdemServico(os, { saida: 'blob' });
        if (!blob) { pub.disabled = false; return; }
        const key = 'os-cliente/' + (os.empresaId || 'x') + '/' + os.id + '.pdf';
        const pdfUrl = await subirStorage(FOTOS_BUCKET, key, blob, 'application/pdf');
        await OSData.atualizarCabecalho(os, { cnpjCliente: cnpj, pdfClienteUrl: pdfUrl });
        toast('Publicada! O cliente encontra pelo CNPJ no portal.');
        telaOSDetalhe(id);
      } catch (e) {
        console.error(e);
        toast('Erro ao publicar: ' + ((e && e.message) || 'tente de novo'));
        pub.disabled = false;
      }
    };
    const sy = document.getElementById('os-sync');
    if (sy) sy.onclick = async () => { try { const r = await OSData.sincronizar(); toast(r.pendentes ? r.pendentes + ' pendente(s)' : 'Sincronizado'); telaOSDetalhe(id); } catch (e) { toast('Sem conexão'); } };
    const inat = document.getElementById('os-inativar');
    if (inat) inat.onclick = async () => {
      if (!(await confirmar('Inativar esta OS? Ela sai da grade e vai para "OS inativas". Só o administrador pode excluir de vez.', { titulo: 'Inativar OS', okLabel: 'Inativar', perigo: true }))) return;
      await OSData.atualizarCabecalho(os, { ativo: false });
      toast('OS inativada'); nav('/os');
    };

    // (A assinatura de conclusão foi removida da OS — o login/senha já identifica
    //  quem fez cada fase; decisão da reunião 26/10/2026.)

    // Editar dados da OS (quem abriu) com auto-save por campo.
    if (podeEditarAbertura && document.getElementById('os-edit-abertura')) {
      const ge = (x) => { const el = document.getElementById(x); return el ? el.value : undefined; };
      const salvarAbertura = () => autoSalvar('os-abertura', async () => {
        const campos = { imovel: ge('oe-imovel') || '', endereco: ge('oe-endereco') || '', areaLocada: ge('oe-area') || '', observacoes: ge('oe-obs') || '' };
        const loc = ge('oe-locatario'); if (loc !== undefined) campos.locatario = loc;
        const cnpj = ge('oe-cnpj'); if (cnpj !== undefined) campos.cnpjCliente = String(cnpj).replace(/\D/g, '') || null;
        await OSData.atualizarCabecalho(os, campos);
      });
      ['oe-imovel', 'oe-endereco', 'oe-area', 'oe-locatario', 'oe-cnpj', 'oe-obs'].forEach((fid) => { const el = document.getElementById(fid); if (el) el.addEventListener('input', salvarAbertura); });
      ligarMascaraDoc(root()); // máscara CPF/CNPJ no campo do cliente
    }

    // Gestor: classificação com AUTO-SAVE (cada campo salva sozinho — reunião 24/11).
    if (gestor && !concluida) {
      let esp = (os.especialidades || []).slice();
      let fer = ferSel.slice();
      const g = (x) => { const el = document.getElementById(x); return el ? el.value : ''; };
      // Monta os campos do cabeçalho a partir do que está na tela agora.
      const coletarCampos = () => {
        const campos = {
          tipo: g('g-tipo') || 'corretiva',
          responsabilidade: g('g-resp') || null, prioridade: g('g-prio') || null,
          complexidade: g('g-comp') || null,
          especialidades: esp, ferramentas: fer.join(', ') || null, insumos: g('g-ins') || null,
          maoDeObra: g('g-mdo') || null,
          cvCgRq: document.getElementById('g-cvcgrq') ? (g('g-cvcgrq') || null) : (os.cvCgRq || null),
          executorId: document.getElementById('g-exec') ? (g('g-exec') || null) : (os.executorId || null),
          previsaoInicio: g('g-pini') || null, previsaoTermino: g('g-pfim') || null,
          status: g('g-status') || os.status,
        };
        if (ehVSA && document.getElementById('g-dept')) {
          const novoDept = g('g-dept') || null;
          campos.departamentoId = novoDept;
          if (novoDept !== (os.departamentoId || null)) {
            if (novoDept) { campos.direcionamento = 'pendente'; campos.direcionadoPor = (Auth.atual() || {}).id; campos.direcionadoEm = new Date().toISOString(); campos.direcionamentoMotivo = null; campos.respondidoPor = null; campos.respondidoEm = null; }
            else { campos.direcionamento = null; campos.direcionamentoMotivo = null; }
          }
        }
        return campos;
      };
      const salvarGestor = (reRender) => autoSalvar('os-gestor', async () => {
        const deptAntes = os.departamentoId || null;
        await OSData.atualizarCabecalho(os, coletarCampos());
        // Mudança de departamento muda a estrutura da tela (executor/banner) → re-render.
        if (reRender || (ehVSA && (os.departamentoId || null) !== deptAntes)) telaOSDetalhe(id);
      }, reRender ? 0 : 500);
      // Chips (áreas/ferramentas): alterna e salva.
      root().querySelectorAll('#g-esp .chip').forEach((c) => {
        c.onclick = () => { const n = c.dataset.esp; if (esp.includes(n)) esp = esp.filter((x) => x !== n); else esp.push(n); c.classList.toggle('sel'); salvarGestor(); };
      });
      root().querySelectorAll('#g-fer .chip').forEach((c) => {
        c.onclick = () => { const n = c.dataset.fer; if (fer.includes(n)) fer = fer.filter((x) => x !== n); else fer.push(n); c.classList.toggle('sel'); salvarGestor(); };
      });
      // Campos: texto salva ao digitar (debounce); selects salvam na hora.
      ['g-ins', 'g-cvcgrq'].forEach((fid) => { const el = document.getElementById(fid); if (el) el.addEventListener('input', () => salvarGestor()); });
      ['g-tipo', 'g-resp', 'g-prio', 'g-comp', 'g-mdo', 'g-exec', 'g-pini', 'g-pfim', 'g-status'].forEach((fid) => { const el = document.getElementById(fid); if (el) el.addEventListener('change', () => salvarGestor()); });
      const gd = document.getElementById('g-dept');
      if (gd) gd.addEventListener('change', () => salvarGestor(true));
      // Botão manual continua existindo (salva + atualiza a tela).
      const gsBtn = document.getElementById('g-salvar');
      if (gsBtn) gsBtn.onclick = () => salvarGestor(true);
    }

    // Fluxo por fases (botão "enviar para próxima fase" — kanban 1→2→3→4).
    const bf2 = document.getElementById('os-fase-2');
    if (bf2) bf2.onclick = async () => {
      if (!(await confirmar('Enviar para a Gestão (Fase 2)? A abertura será concluída.', { titulo: 'Enviar para Gestão', okLabel: 'Enviar' }))) return;
      await OSData.atualizarCabecalho(os, { aberturaStatus: 'concluida', fase: 2 });
      toast('Enviada para a Gestão'); telaOSDetalhe(id);
    };
    const bf3 = document.getElementById('os-fase-3');
    if (bf3) bf3.onclick = async () => {
      if (!os.executorId) return toast('Defina o executor antes de enviar para a execução');
      if (!(await confirmar('Enviar para o executor (Fase 3)? Ele passará a ver esta OS em "Executar OS".', { titulo: 'Enviar para Execução', okLabel: 'Enviar' }))) return;
      await OSData.atualizarCabecalho(os, { status: 'em_execucao', fase: 3 });
      toast('Enviada para execução'); telaOSDetalhe(id);
    };
    const bf4 = document.getElementById('os-fase-4');
    if (bf4) bf4.onclick = async () => {
      if (!(await confirmar('Enviar para o gestor finalizar (Fase 4)?', { titulo: 'Enviar para Finalização', okLabel: 'Enviar' }))) return;
      await OSData.atualizarCabecalho(os, { fase: 4 });
      toast('Enviada para o gestor finalizar'); telaOSDetalhe(id);
    };
    const bff = document.getElementById('os-fase-fim');
    if (bff) bff.onclick = async () => {
      if (!(await confirmar('Concluir esta OS? Depois de concluída não dá para editar (abra uma nova se precisar refazer).', { titulo: 'Concluir OS', okLabel: 'Concluir' }))) return;
      await OSData.atualizarCabecalho(os, { status: 'concluida', fase: 4 });
      toast('OS concluída'); telaOSDetalhe(id);
    };

    // Direcionamento: o depto-alvo aceita ou recusa (com justificativa) no próprio detalhe.
    const da = document.getElementById('dir-aceitar');
    if (da) da.onclick = async () => {
      await OSData.atualizarCabecalho(os, { direcionamento: 'aceita', respondidoPor: meu.id, respondidoEm: new Date().toISOString(), executorId: os.executorId || meu.id });
      toast('OS aceita — foi para a grade'); telaOSDetalhe(id);
    };
    const dr = document.getElementById('dir-recusar');
    if (dr) dr.onclick = async () => {
      const motivo = await pedirTexto('Por que está recusando esta OS? O solicitante verá a justificativa.', { titulo: 'Recusar OS', placeholder: 'Motivo da recusa' });
      if (!motivo) return;
      await OSData.atualizarCabecalho(os, { direcionamento: 'recusada', direcionamentoMotivo: motivo, respondidoPor: meu.id, respondidoEm: new Date().toISOString() });
      toast('OS recusada — o solicitante verá o motivo'); telaOSDetalhe(id);
    };

    // Executor: iniciar visita (grava sessão com GPS).
    const ie = document.getElementById('os-iniciar-exec');
    if (ie) ie.onclick = async () => {
      toast('Obtendo GPS...');
      const geo = await capturarGeo();
      const agora = new Date().toISOString();
      await OSData.adicionarSessao(os, { fase: 'execucao', usuarioId: meu.id, inicio: agora, fim: agora, latitude: geo && geo.latitude, longitude: geo && geo.longitude, precisaoM: geo && geo.precisaoM });
      toast(geo ? 'Visita registrada com GPS' : 'Visita registrada (sem GPS)');
      telaOSDetalhe(id);
    };

    // Executor: registrar execução de um item.
    root().querySelectorAll('[data-exec-item]').forEach((b) => { b.onclick = () => execItemOS(os, b.dataset.execItem, () => telaOSDetalhe(id)); });

    // Fase 1: continuar/corrigir o rascunho — adicionar, editar e remover itens.
    const addItem = document.getElementById('os-add-item');
    if (addItem) addItem.onclick = () => itemAberturaOS(os, null, () => telaOSDetalhe(id));
    root().querySelectorAll('[data-item-edit]').forEach((b) => { b.onclick = () => itemAberturaOS(os, (os.itens || []).find((x) => x.id === b.dataset.itemEdit), () => telaOSDetalhe(id)); });
    root().querySelectorAll('[data-item-del]').forEach((b) => { b.onclick = async () => {
      if (!(await confirmar('Remover este item da OS?', { titulo: 'Remover item', okLabel: 'Remover', perigo: true }))) return;
      await OSData.excluirItem(os, b.dataset.itemDel); toast('Item removido'); telaOSDetalhe(id);
    }; });
  }

  // Editor de item na FASE 1 (abertura) de uma OS já salva: ambiente, item,
  // observação e fotos do "antes" com legenda. Persiste direto na OS.
  function itemAberturaOS(os, base, voltar) {
    const novo = !base;
    const it = base ? JSON.parse(JSON.stringify(base)) : OSData.novoItem('', '');
    const render = () => {
      const fotos = (it.fotosAntes || []).map((f, i) =>
        `<div class="foto-cap"><div class="foto-thumb"><img src="${f.url}"><button class="foto-del" data-fdel="${i}">✕</button></div>
          <input class="foto-leg" data-leg="${i}" value="${esc(f.descricao || '')}" placeholder="Observação desta foto"></div>`).join('') || '<span class="muted">Sem foto.</span>';
      root().innerHTML = `${barra('Item da OS', '/os/' + os.id)}
      <main class="container form-item">
        <section class="bloco"><h3>Ambiente</h3>
          <input id="oi-amb" list="oi-amb-dl" value="${esc(it.ambiente)}" placeholder="Ex.: Cozinha, Telhado, Recepção">
          <datalist id="oi-amb-dl">${['Cozinha', 'Sala', 'Quarto', 'Banheiro', 'Telhado', 'Recepção', 'Área externa', 'Garagem', 'Fachada'].map((x) => `<option value="${x}">`).join('')}</datalist>
        </section>
        <section class="bloco"><h3>Item / problema</h3>
          <input id="oi-item" value="${esc(it.item)}" placeholder="Ex.: Vazamento no sifão"></section>
        <section class="bloco"><h3>Observação</h3>
          <textarea id="oi-obs" rows="2" placeholder="Detalhes que a foto não mostra">${esc(it.observacao || '')}</textarea></section>
        <section class="bloco"><h3>Fotos</h3>
          <div class="fotos-row">${fotos}</div>
          <input type="file" id="oi-inp" accept="image/*" capture="environment" multiple hidden>
          <button type="button" class="btn btn-foto btn-block btn-lg" id="oi-add">📷 Adicionar foto</button>
        </section>
        <div class="acoes-fixas"><button class="btn btn-ok btn-lg" id="oi-ok">${novo ? 'Adicionar à OS' : 'Salvar item'}</button></div>
      </main>`;
      bindBack();
      const _bk = root().querySelector('[data-back]'); if (_bk) _bk.onclick = (ev) => { ev.preventDefault(); if (voltar) voltar(); else nav('/os/' + os.id); };
      const cap = () => {
        it.ambiente = document.getElementById('oi-amb').value.trim(); it.item = document.getElementById('oi-item').value.trim(); it.observacao = document.getElementById('oi-obs').value;
        root().querySelectorAll('[data-leg]').forEach((inp) => { const f = it.fotosAntes[Number(inp.dataset.leg)]; if (f) f.descricao = inp.value; });
      };
      root().querySelectorAll('[data-fdel]').forEach((b) => { b.onclick = () => { cap(); it.fotosAntes.splice(Number(b.dataset.fdel), 1); render(); }; });
      document.getElementById('oi-add').onclick = () => document.getElementById('oi-inp').click();
      document.getElementById('oi-inp').onchange = async (e) => {
        if (!e.target.files.length) return; cap(); toast('Processando foto...');
        try { const urls = await ImageUtil.comprimirVarios(e.target.files); urls.forEach((u) => it.fotosAntes.push({ id: OSData.uuid(), url: u, descricao: '' })); render(); }
        catch (err) { toast('Erro ao processar foto'); }
        e.target.value = '';
      };
      document.getElementById('oi-ok').onclick = async () => {
        cap();
        if (!it.ambiente || !it.item) return toast('Informe ambiente e item');
        if (novo) it.ordem = (os.itens || []).length + 1;
        await OSData.atualizarItem(os, it);
        toast(novo ? 'Item adicionado' : 'Item salvo');
        if (voltar) voltar();
      };
    };
    render();
  }

  // Editor de execução de um item da OS (fotos do depois, nota, status).
  function execItemOS(os, itemId, voltar) {
    const base = (os.itens || []).find((x) => x.id === itemId);
    if (!base) return;
    const it = JSON.parse(JSON.stringify(base));
    const render = () => {
      const fotosA = (it.fotosAntes || []).map((f) => `<div class="foto-cap"><div class="foto-thumb"><img src="${f.url}"></div>${f.descricao ? `<div class="foto-legtxt muted">${esc(f.descricao)}</div>` : ''}</div>`).join('') || '<span class="muted">Sem foto de abertura.</span>';
      const fotosD = (it.fotosDepois || []).map((f, i) => `<div class="foto-cap"><div class="foto-thumb"><img src="${f.url}"><button class="foto-del" data-fdel="${i}">✕</button></div>
        <input class="foto-leg" data-leg="${i}" value="${esc(f.descricao || '')}" placeholder="Observação desta foto">
        <select class="foto-st" data-fst="${i}"><option value="">— status da foto —</option>${['em_execucao', 'concluido', 'nao_concluido'].map((s) => `<option value="${s}" ${f.statusFoto === s ? 'selected' : ''}>${osItemStatusLabel(s)}</option>`).join('')}</select></div>`).join('') || '<span class="muted">Sem foto.</span>';
      root().innerHTML = `${barra('Execução do item', '/os/' + os.id)}
      <main class="container form-item">
        <section class="bloco"><h3>${esc(it.ambiente)} · ${esc(it.item)}</h3>
          <p class="muted" style="font-size:.8rem">🔒 Pedido de quem abriu a OS — somente leitura. Abaixo você <b>adiciona o que vai fazer</b>.</p>
          ${it.observacao ? `<p class="muted">${esc(it.observacao)}</p>` : ''}
          <div class="muted">Foto(s) da abertura:</div><div class="fotos-row">${fotosA}</div>
        </section>
        <section class="bloco"><h3>Situação após execução</h3>
          <div class="chips" id="ei-status">${OS_ITEM_STATUS.map(([v, l]) => `<button type="button" class="chip ${it.statusItem === v ? 'sel' : ''}" data-s="${v}" style="--c:${v === 'concluido' ? '#16a34a' : v === 'nao_concluido' ? '#dc2626' : '#d97706'}">${l}</button>`).join('')}</div>
        </section>
        <section class="bloco"><h3>Checklist de tarefas</h3>
          ${(it.tarefas || []).length ? `<div class="check-list">${it.tarefas.map((t, ti) => `
            <label class="check-row"><input type="checkbox" data-tk="${ti}" ${t.feito ? 'checked' : ''}><span class="${t.feito ? 'feito' : ''}">${esc(t.texto)}</span><button type="button" class="foto-del" data-tdel="${ti}">✕</button></label>`).join('')}</div>` : '<p class="muted">Nenhuma tarefa ainda.</p>'}
          <div class="row" style="margin-top:8px"><input id="ei-tk-nova" placeholder="Nova tarefa"><button type="button" class="btn btn-ghost btn-sm" id="ei-tk-add">+ Adicionar</button></div>
        </section>
        <section class="bloco"><h3>Fotos do depois</h3>
          <div class="fotos-row">${fotosD}</div>
          <input type="file" id="ei-inp" accept="image/*" capture="environment" multiple hidden>
          <button type="button" class="btn btn-foto btn-block btn-lg" id="ei-add">📷 Adicionar foto</button>
        </section>
        <section class="bloco"><h3>Nota da execução</h3>
          <textarea id="ei-nota" rows="2" placeholder="O que foi feito">${esc(it.notaExecucao || '')}</textarea></section>
        <div class="acoes-fixas"><button class="btn btn-ok btn-lg" id="ei-salvar">Salvar execução</button></div>
      </main>`;
      bindBack();
      // Voltar (‹): volta pro detalhe da OS mesmo sem troca de hash.
      const _bk = root().querySelector('[data-back]'); if (_bk) _bk.onclick = (ev) => { ev.preventDefault(); if (voltar) voltar(); else nav('/os/' + os.id); };
      const cap = () => {
        const n = document.getElementById('ei-nota'); if (n) it.notaExecucao = n.value;
        root().querySelectorAll('[data-leg]').forEach((inp) => { const f = it.fotosDepois[Number(inp.dataset.leg)]; if (f) f.descricao = inp.value; });
        root().querySelectorAll('[data-fst]').forEach((sel) => { const f = it.fotosDepois[Number(sel.dataset.fst)]; if (f) f.statusFoto = sel.value || null; });
      };
      root().querySelectorAll('#ei-status .chip').forEach((c) => { c.onclick = () => { cap(); it.statusItem = c.dataset.s; render(); }; });
      root().querySelectorAll('[data-fdel]').forEach((b) => { b.onclick = () => { cap(); it.fotosDepois.splice(Number(b.dataset.fdel), 1); render(); }; });
      // Checklist
      root().querySelectorAll('[data-tk]').forEach((c) => { c.onchange = () => { cap(); it.tarefas[Number(c.dataset.tk)].feito = c.checked; render(); }; });
      root().querySelectorAll('[data-tdel]').forEach((b) => { b.onclick = () => { cap(); it.tarefas.splice(Number(b.dataset.tdel), 1); render(); }; });
      const tkAdd = document.getElementById('ei-tk-add');
      if (tkAdd) tkAdd.onclick = () => { cap(); const inp = document.getElementById('ei-tk-nova'); const t = (inp.value || '').trim(); if (!t) return; (it.tarefas = it.tarefas || []).push({ id: OSData.uuid(), texto: t, feito: false }); render(); };
      document.getElementById('ei-add').onclick = () => document.getElementById('ei-inp').click();
      document.getElementById('ei-inp').onchange = async (e) => {
        if (!e.target.files.length) return; cap(); toast('Processando foto...');
        try { const urls = await ImageUtil.comprimirVarios(e.target.files); urls.forEach((u) => (it.fotosDepois = it.fotosDepois || []).push({ id: OSData.uuid(), url: u, descricao: '' })); render(); }
        catch (err) { toast('Erro ao processar foto'); }
        e.target.value = '';
      };
      document.getElementById('ei-salvar').onclick = async () => {
        cap();
        if (it.statusItem === 'pendente') return toast('Escolha a situação do item');
        await OSData.atualizarItem(os, it);
        toast('Execução registrada');
        if (voltar) voltar();
      };
    };
    render();
  }

  async function telaOSNova() {
    const meu = Auth.atual() || {};
    const sug = await sugestoesImovel();
    const ehVSA = !modoImovel();                      // VSA: direcionar a OS a um departamento
    const depts = ehVSA ? deptsSelecionaveis(await osDepartamentos(true)) : [];
    // estado local da abertura. No predial (VSA/Anhanguera) o endereço já vem
    // preenchido com a sede do Centro Logístico — é sempre o mesmo, não precisa digitar.
    const endPadraoVSA = ehVSA ? OS_ENDERECO_PADRAO_VSA : '';
    const cab = { imovel: '', endereco: endPadraoVSA, areaLocada: '', locatario: '', observacoes: '', departamentoId: '', cnpjCliente: '' };
    let itens = [];
    // Rascunho automático da abertura: nunca perde o preenchido, mesmo saindo da
    // tela (bug relatado na reunião 24/11). Guardado por empresa+usuário no aparelho.
    const draftKey = 'vs_os_rascunho_' + (empresaAlvoId() || 'x') + '_' + (meu.id || 'x');
    try { const d = JSON.parse(localStorage.getItem(draftKey) || 'null'); if (d) { Object.assign(cab, d.cab || {}); if (Array.isArray(d.itens)) itens = d.itens; } } catch (e) {}
    const salvarRascunho = () => { try { localStorage.setItem(draftKey, JSON.stringify({ cab, itens })); flashSalvo(); } catch (e) {} };
    const limparRascunho = () => { try { localStorage.removeItem(draftKey); } catch (e) {} };
    let geo = null, geoFeito = false;
    const geoTexto = () => geo ? `GPS: ${geo.latitude.toFixed(5)}, ${geo.longitude.toFixed(5)}` : (geoFeito ? 'GPS indisponível' : 'Obtendo GPS...');
    capturarGeo().then((g) => { geo = g; geoFeito = true; const el = document.getElementById('os-geo'); if (el) el.textContent = geoTexto(); });

    const dl = (id, arr) => `<datalist id="${id}">${arr.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>`;

    const rot = osRotulos();
    const render = () => {
      const capturarCab = () => {
        const g = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
        cab.imovel = g('os-imovel'); cab.endereco = g('os-endereco');
        cab.areaLocada = g('os-area'); cab.locatario = g('os-locatario'); cab.observacoes = g('os-obs');
        cab.cnpjCliente = (g('os-cnpj') || '').replace(/\D/g, '');
        const d = document.getElementById('os-dept'); if (d) cab.departamentoId = d.value;
      };

      const linhasItens = itens.map((it, i) => `
        <div class="card user-row">
          <div class="ur-info"><b>${esc(it.ambiente)} · ${esc(it.item)}</b>
            <div class="muted">${(it.fotosAntes || []).length} foto(s)${it.observacao ? ' · ' + esc(it.observacao.slice(0, 40)) : ''}</div></div>
          <button type="button" class="btn btn-ghost btn-sm" data-item-edit="${i}">✎ Editar</button>
          <button type="button" class="btn btn-danger-ghost btn-sm" data-item-del="${i}">✕</button>
        </div>`).join('');

      root().innerHTML = `${barra('Abrir OS', '/os')}
      <main class="container form-item">
        <section class="bloco"><h3>Identificação</h3>
          <p class="muted" id="os-geo">${geoTexto()}</p>
          <label class="field"><span>${rot.imovel}</span>
            <input id="os-imovel" list="os-dl-imovel" value="${esc(cab.imovel)}" placeholder="${rot.imPh}"></label>
          ${dl('os-dl-imovel', sug.imoveis)}
          ${campo('os-endereco', 'Endereço', cab.endereco, 'text', 'Rua, nº, bairro, cidade/UF')}
          <label class="field"><span>${rot.area}</span>
            <input id="os-area" list="os-dl-area" value="${esc(cab.areaLocada)}" placeholder="${rot.arPh}"></label>
          ${dl('os-dl-area', sug.areas)}
          <label class="field"><span>${rot.locatario}</span>
            <input id="os-locatario" list="os-dl-loc" value="${esc(cab.locatario)}" placeholder="${rot.locPh}"></label>
          ${dl('os-dl-loc', sug.locs)}
          ${campoArea('os-obs', 'Observações', cab.observacoes, 2, 'Anotações gerais desta OS')}
          <label class="field"><span>CNPJ do cliente (portal)</span>
            <input id="os-cnpj" data-doc inputmode="numeric" value="${esc(cab.cnpjCliente)}" placeholder="00.000.000/0000-00"></label>
          <p class="muted" style="font-size:.8rem">Com o CNPJ, o cliente acha esta OS no portal público pelo documento.</p>
          ${ehVSA ? `<label class="field"><span>Direcionar ao departamento</span>
            <select id="os-dept">
              <option value="">— selecione a área —</option>
              ${depts.map((d) => `<option value="${d.id}" ${cab.departamentoId === d.id ? 'selected' : ''}>${esc(d.nome)}</option>`).join('')}
            </select></label>
            ${depts.length ? '<p class="muted" style="font-size:.8rem">A OS cai na grade do gestor dessa área, que atribui o executor.</p>' : '<p class="muted" style="font-size:.8rem">Nenhum departamento cadastrado — crie em OS → Departamentos.</p>'}` : ''}
        </section>

        <section class="bloco"><h3>Itens (${itens.length})</h3>
          <p class="muted">Cada item é um problema a resolver: ambiente + o que há. Fotos ajudam quem vai executar.</p>
          ${linhasItens || '<p class="muted center">Nenhum item ainda.</p>'}
          <button type="button" class="btn btn-ghost btn-block" id="os-add-item">+ Adicionar item</button>
        </section>

        <div class="acoes-fixas">
          <button class="btn btn-ok btn-lg" id="os-concluir">Concluir abertura</button>
          <button class="btn btn-ghost btn-block" id="os-salvar">Salvar e continuar depois</button>
        </div>
      </main>`;
      bindBack();

      ligarMascaraDoc(root()); // máscara CPF/CNPJ no campo do cliente
      // Auto-save do rascunho: a cada digitação grava no aparelho e pisca "✓ salvo".
      ['os-imovel', 'os-endereco', 'os-area', 'os-locatario', 'os-obs', 'os-cnpj', 'os-dept'].forEach((fid) => {
        const el = document.getElementById(fid);
        if (el) el.addEventListener('input', () => { capturarCab(); autoSalvar('os-nova', salvarRascunho); });
        if (el) el.addEventListener('change', () => { capturarCab(); autoSalvar('os-nova', salvarRascunho, 0); });
      });

      root().querySelectorAll('[data-item-del]').forEach((b) => {
        b.onclick = () => { capturarCab(); itens.splice(Number(b.dataset.itemDel), 1); salvarRascunho(); render(); };
      });
      root().querySelectorAll('[data-item-edit]').forEach((b) => {
        b.onclick = () => { capturarCab(); salvarRascunho(); telaOSItem(itens[Number(b.dataset.itemEdit)]); };
      });
      document.getElementById('os-add-item').onclick = () => { capturarCab(); salvarRascunho(); telaOSItem(null); };
      const salvarOS = async (concluir) => {
        capturarCab();
        if (!cab.imovel && !cab.endereco) return toast('Informe o imóvel ou o endereço');
        if (!itens.length) return toast('Adicione ao menos um item');
        const os = OSData.novaOS({
          empresaId: empresaAlvoId(), origem: 'manual',
          aberturaStatus: concluir ? 'concluida' : 'em_andamento',
          departamentoId: ehVSA ? (cab.departamentoId || null) : null,
          imovel: cab.imovel, endereco: cab.endereco || sug.endPorImovel[cab.imovel] || '',
          areaLocada: cab.areaLocada, locatario: cab.locatario, observacoes: cab.observacoes,
          cnpjCliente: cab.cnpjCliente || null,
          itens: itens.map((it, i) => ({ ...it, ordem: i + 1 })),
        });
        os.fase = concluir ? 2 : 1; // enviada para a Gestão ao concluir a abertura
        // Direcionou a um departamento → fica PENDENTE de aceite do depto.
        if (os.departamentoId) { os.direcionamento = 'pendente'; os.direcionadoPor = meu.id; os.direcionadoEm = new Date().toISOString(); }
        os.sessoes = [{ id: OSData.uuid(), fase: 'abertura', usuarioId: meu.id,
          inicio: os.abertaEm, fim: new Date().toISOString(),
          latitude: geo && geo.latitude, longitude: geo && geo.longitude, precisaoM: geo && geo.precisaoM }];
        try {
          await OSData.salvar(os);
          limparRascunho();
          toast(concluir ? (navigator.onLine ? 'Abertura concluída e enviando...' : 'Abertura concluída (envia ao ter rede)')
                         : 'OS salva — abertura em andamento');
          nav('/os/' + os.id);
        } catch (e) { toast('Erro ao salvar OS'); }
      };
      document.getElementById('os-concluir').onclick = () => salvarOS(true);
      document.getElementById('os-salvar').onclick = () => salvarOS(false);
    };

    // Sub-editor de item (ambiente, item, observação, fotos). Volta para a lista.
    function telaOSItem(edit) {
      const it = edit || OSData.novoItem('', '');
      const render2 = () => {
        const fotos = (it.fotosAntes || []).map((f, i) =>
          `<div class="foto-cap"><div class="foto-thumb"><img src="${f.url}"><button class="foto-del" data-fdel="${i}">✕</button></div>
            <input class="foto-leg" data-leg="${i}" value="${esc(f.descricao || '')}" placeholder="Observação desta foto"></div>`).join('') || '<span class="muted">Sem foto.</span>';
        root().innerHTML = `${barra('Item da OS', '/os/nova')}
        <main class="container form-item">
          <section class="bloco"><h3>Ambiente</h3>
            <input id="oi-amb" list="oi-amb-dl" value="${esc(it.ambiente)}" placeholder="Ex.: Cozinha, Telhado, Recepção">
            <datalist id="oi-amb-dl">${['Cozinha', 'Sala', 'Quarto', 'Banheiro', 'Telhado', 'Recepção', 'Área externa', 'Garagem', 'Fachada'].map((x) => `<option value="${x}">`).join('')}</datalist>
          </section>
          <section class="bloco"><h3>Item / problema</h3>
            <input id="oi-item" value="${esc(it.item)}" placeholder="Ex.: Vazamento no sifão"></section>
          <section class="bloco"><h3>Observação</h3>
            <textarea id="oi-obs" rows="2" placeholder="Detalhes que a foto não mostra">${esc(it.observacao || '')}</textarea></section>
          <section class="bloco"><h3>Fotos</h3>
            <div class="fotos-row">${fotos}</div>
            <input type="file" id="oi-inp" accept="image/*" capture="environment" multiple hidden>
            <button type="button" class="btn btn-foto btn-block btn-lg" id="oi-add">📷 Adicionar foto</button>
          </section>
          <div class="acoes-fixas"><button class="btn btn-ok btn-lg" id="oi-ok">${edit ? 'Salvar item' : 'Adicionar à OS'}</button></div>
        </main>`;
        bindBack();
        const cap = () => {
          it.ambiente = document.getElementById('oi-amb').value.trim(); it.item = document.getElementById('oi-item').value.trim(); it.observacao = document.getElementById('oi-obs').value;
          root().querySelectorAll('[data-leg]').forEach((inp) => { const f = it.fotosAntes[Number(inp.dataset.leg)]; if (f) f.descricao = inp.value; });
        };
        // Voltar (‹) NÃO recarrega /os/nova (perdia tudo — bug da reunião 24/11):
        // volta para a lista preservando o rascunho em memória.
        const bk = root().querySelector('[data-back]');
        if (bk) bk.onclick = (ev) => { ev.preventDefault(); cap(); if (edit) salvarRascunho(); render(); };
        root().querySelectorAll('[data-fdel]').forEach((b) => { b.onclick = () => { cap(); it.fotosAntes.splice(Number(b.dataset.fdel), 1); if (edit) salvarRascunho(); render2(); }; });
        document.getElementById('oi-add').onclick = () => document.getElementById('oi-inp').click();
        document.getElementById('oi-inp').onchange = async (e) => {
          if (!e.target.files.length) return;
          cap(); toast('Processando foto...');
          try { const urls = await ImageUtil.comprimirVarios(e.target.files); urls.forEach((u) => it.fotosAntes.push({ id: OSData.uuid(), url: u, descricao: '' })); if (edit) salvarRascunho(); render2(); }
          catch (err) { toast('Erro ao processar foto'); }
          e.target.value = '';
        };
        document.getElementById('oi-ok').onclick = () => {
          cap();
          if (!it.ambiente || !it.item) return toast('Informe ambiente e item');
          if (!edit) itens.push(it);
          salvarRascunho();
          render();
        };
      };
      render2();
    }

    render();
  }

  /* --------------------------- DEMANDAS ------------------------------- */
  const podeGerenciarDemanda = () => Auth.pode('gestor_departamento') || Auth.pode('gerenciar_usuarios');

  async function telaDemandas() {
    root().innerHTML = `${barra('Demandas', '/vistorias')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    const meu = Auth.atual() || {};
    const gerente = podeGerenciarDemanda();
    let demandas = [];
    let perfis = [];
    try {
      const { data } = await Auth.client().from('demandas').select('*').order('criado_em', { ascending: false });
      demandas = data || [];
      if (gerente) {
        let qp = Auth.client().from('perfis').select('id,nome,email,departamento_id').order('nome');
        const esc2 = escopoEmpresaId();
        if (esc2) qp = qp.eq('empresa_id', esc2);
        const { data: pp } = await qp;
        perfis = pp || [];
      }
    } catch (e) {
      root().querySelector('main').innerHTML = '<p class="muted center">Erro ao carregar demandas.</p>';
      return;
    }
    const nomePerfil = (id) => (perfis.find((p) => p.id === id) || {}).nome || '';
    const stBadge = (s) =>
      s === 'concluida'
        ? '<span class="tag" style="--c:#16a34a">Concluída</span>'
        : s === 'em_andamento'
        ? '<span class="tag" style="--c:#d97706">Em andamento</span>'
        : '<span class="tag" style="--c:#2563eb">Aberta</span>';
    const minhas = demandas.filter((d) => d.atribuido_a === meu.id && d.status !== 'concluida');
    const cardMinha = (d) => `
      <div class="card">
        <div class="vist-card-top"><strong>${esc(d.empreendimento || d.cliente || 'Demanda')}</strong>${stBadge(d.status)}</div>
        <div class="muted">${esc(d.cliente || '')}${d.localizacao ? ' · ' + esc(d.localizacao) : ''}${d.prazo ? ' · prazo ' + fmtData(d.prazo) : ''}</div>
        ${d.checklist && d.checklist.length ? `<div class="muted" style="margin-top:4px">✓ ${d.checklist.length} item(ns) no checklist</div>` : ''}
        ${d.observacao ? `<div class="muted" style="margin-top:4px">${esc(d.observacao)}</div>` : ''}
        <div class="ur-acoes" style="margin-top:8px">
          ${d.vistoria_id
            ? `<button class="btn btn-ghost btn-sm" data-abrir-v="${esc(d.vistoria_id)}">Abrir vistoria</button>`
            : `<button class="btn btn-primary btn-sm" data-iniciar="${d.id}">Iniciar vistoria</button>`}
        </div>
      </div>`;

    let html = `<h2 class="section-title">Minhas demandas (${minhas.length})</h2>
      ${minhas.length ? minhas.map(cardMinha).join('') : '<p class="muted center">Nenhuma demanda atribuída a você.</p>'}`;

    if (gerente) {
      const criadas = demandas;
      const cardGer = (d) => `
        <div class="card user-row">
          <div class="ur-info"><b>${esc(d.empreendimento || d.cliente || 'Demanda')}</b>
            <div class="muted">👤 ${esc(nomePerfil(d.atribuido_a) || '—')} · ${esc(d.cliente || '')}${d.localizacao ? ' · ' + esc(d.localizacao) : ''}${d.prazo ? ' · prazo ' + fmtData(d.prazo) : ''}</div>
          </div>
          <div class="ur-acoes">${stBadge(d.status)}${d.vistoria_id ? `<button class="btn btn-ghost btn-sm" data-abrir-v="${esc(d.vistoria_id)}">Abrir vistoria</button>` : ''}<button class="btn btn-danger-ghost btn-sm" data-del="${d.id}">Excluir</button></div>
        </div>`;
      html += `
        <section class="card novo-user" style="margin-top:16px">
          <h3>Nova demanda (ordem de vistoria)</h3>
          <label class="field"><span>Vistoriador responsável</span>
            <select id="dm-vist">${perfis.map((p) => `<option value="${p.id}">${esc(p.nome || p.email)}</option>`).join('') || '<option value="">(sem vistoriadores)</option>'}</select>
          </label>
          ${campo('dm-emp', 'Empreendimento', '', 'text', 'Ex.: Galpão G3')}
          ${campo('dm-cli', 'Cliente', '', 'text', 'Ex.: Swift')}
          ${campo('dm-loc', 'Localização', '', 'text', 'Ex.: Anhanguera')}
          ${campo('dm-prazo', 'Prazo', '', 'date')}
          <label class="field"><span>Checklist — o que verificar (um por linha)</span>
            <textarea id="dm-chk" rows="4" placeholder="Verificar quadro elétrico QGBT-2&#10;Conferir vedação das docas"></textarea>
          </label>
          <label class="field"><span>Observação</span><textarea id="dm-obs" rows="2"></textarea></label>
          <button class="btn btn-primary btn-block" id="dm-criar">Criar demanda</button>
          <p class="login-erro" id="dm-erro"></p>
        </section>
        <h3 class="section-title">Demandas criadas (${criadas.length})</h3>
        ${criadas.length ? criadas.map(cardGer).join('') : '<p class="muted center">Nenhuma demanda criada.</p>'}`;
    }

    root().querySelector('main').innerHTML = html;

    root().querySelectorAll('[data-iniciar]').forEach((b) => {
      b.onclick = () => iniciarVistoriaDaDemanda(demandas.find((d) => d.id === b.dataset.iniciar));
    });
    root().querySelectorAll('[data-abrir-v]').forEach((b) => (b.onclick = () => nav('/v/' + b.dataset.abrirV)));

    if (gerente) {
      const criarBtn = document.getElementById('dm-criar');
      if (criarBtn)
        criarBtn.onclick = async () => {
          const vist = document.getElementById('dm-vist').value;
          const emp = document.getElementById('dm-emp').value.trim();
          const cli = document.getElementById('dm-cli').value.trim();
          const erro = document.getElementById('dm-erro');
          erro.textContent = '';
          if (!vist) return (erro.textContent = 'Selecione o vistoriador.');
          if (!emp && !cli) return (erro.textContent = 'Informe empreendimento ou cliente.');
          const checklist = document.getElementById('dm-chk').value.split('\n').map((s) => s.trim()).filter(Boolean);
          const alvo = perfis.find((p) => p.id === vist) || {};
          const reg = {
            empresa_id: escopoEmpresaId() || meu.empresaId || null,
            departamento_id: alvo.departamento_id || meu.departamentoId || null,
            criado_por: meu.id,
            atribuido_a: vist,
            empreendimento: emp || null,
            cliente: cli || null,
            localizacao: document.getElementById('dm-loc').value.trim() || null,
            prazo: document.getElementById('dm-prazo').value || null,
            checklist: checklist.length ? checklist : null,
            observacao: document.getElementById('dm-obs').value.trim() || null,
            status: 'aberta',
          };
          criarBtn.disabled = true;
          try {
            const { error } = await Auth.client().from('demandas').insert(reg);
            if (error) throw error;
            toast('Demanda criada');
            telaDemandas();
          } catch (e) {
            criarBtn.disabled = false;
            erro.textContent = 'Erro ao criar (sem permissão?): ' + ((e && e.message) || '');
          }
        };
      root().querySelectorAll('[data-del]').forEach((b) => {
        b.onclick = async () => {
          if (!(await confirmar('Excluir esta demanda?', { titulo: 'Excluir demanda', okLabel: 'Excluir', perigo: true }))) return;
          try {
            const { error } = await Auth.client().from('demandas').delete().eq('id', b.dataset.del);
            if (error) throw error;
            toast('Demanda excluída');
            telaDemandas();
          } catch (e) {
            toast('Erro ao excluir');
          }
        };
      });
    }
  }

  async function iniciarVistoriaDaDemanda(d) {
    if (!d) return;
    const hoje = new Date().toISOString().slice(0, 10);
    const demanda = { id: d.id, checklist: d.checklist || [] };
    let nova;
    if (modoImovel()) {
      // Empresa de imóvel (VRI): a vistoria da demanda tem que ser do tipo
      // imóvel, não predial — senão abre o fluxo errado (bug anterior).
      nova = {
        id: uid(), modo: 'imovel', empresaId: empresaAlvoId(),
        tipoTermo: 'inicial', sistemas: ['GERAL'],
        endereco: d.localizacao || '', locataria: d.cliente || '',
        codigoImovel: d.empreendimento || '', areaLocada: '',
        vistoriador: (Auth.atual() && Auth.atual().nome) || '',
        dataVistoria: hoje, mesAnoRef: mesAnoDe(hoje),
        empreendimento: d.empreendimento || d.cliente || '', cliente: d.cliente || '',
        status: 'em_andamento',
        ambientes: [], resumo: { chaves: [], medidores: [] },
        assinaturas: { locadora: null, locataria: null, vistoriador: null, testemunha1: null, testemunha2: null },
        demanda, criadoEm: new Date().toISOString(),
      };
    } else {
      nova = {
        id: uid(),
        empresaId: empresaAlvoId(),
        empreendimento: d.empreendimento || d.cliente || 'Vistoria',
        cliente: d.cliente || '',
        localizacao: d.localizacao || '',
        tipoImovel: (typeof PADRAO_VS !== 'undefined' && PADRAO_VS.tipoImovel) || '',
        tipoVistoria: (typeof TIPOS_VISTORIA !== 'undefined' && TIPOS_VISTORIA[0].v) || 'anual',
        vistoriador: (Auth.atual() && Auth.atual().nome) || '',
        periodoInicio: hoje,
        mesAnoRef: mesAnoDe(hoje),
        status: 'em_andamento',
        itens: [],
        consideracoesFinais: '',
        assinaturas: { responsavel: null, locador: null, vistoriador: null },
        subareasCustom: {},
        demanda,
        criadoEm: new Date().toISOString(),
      };
    }
    await DB.salvar(nova);
    atual = nova;
    try { Sync.push(nova); } catch (e) {}
    try { await Auth.client().from('demandas').update({ status: 'em_andamento', vistoria_id: nova.id }).eq('id', d.id); } catch (e) {}
    toast('Vistoria iniciada');
    nav('/v/' + nova.id);
  }

  /* ----------------------- REGISTRAR / EDITAR ITEM ---------------------- */
  // Estado temporário do formulário de item.
  let rascunho = null;
  let grupoAlvoFoto = null; // entrada destino ao adicionar fotos (null = nova entrada por foto)
  let ctxNovoItem = null; // { sistema, area } p/ pré-preencher ao criar subárea numa área

  function itemVazio(sistema, area, subarea) {
    return {
      id: uid(),
      sistema: sistema || '',
      area: area || '',
      subarea: subarea || '',
      gruposFoto: [],
      situacao: 'NaoConforme',
      descricao: '',
      grauRisco: 'Medio',
      probabilidade: null,
      severidade: null,
      responsabilidade: 'VS',
      categoria: null,
      criadoEm: new Date().toISOString(),
    };
  }

  // Grava o rascunho atual em atual.itens (deriva o risco pela maior criticidade das fotos).
  function salvarRascunhoAtual() {
    const ordem = { Minimo: 1, Medio: 2, Critico: 3 };
    let maior = null;
    (rascunho.gruposFoto || []).forEach((g) => {
      if (g.risco && (!maior || ordem[g.risco] > ordem[maior])) maior = g.risco;
    });
    if (maior) rascunho.grauRisco = maior;
    const idx = atual.itens.findIndex((i) => i.id === rascunho.id);
    if (idx >= 0) atual.itens[idx] = JSON.parse(JSON.stringify(rascunho));
    else atual.itens.push(JSON.parse(JSON.stringify(rascunho)));
  }

  // Salva a subárea atual (se tiver fotos completas) antes de trocar de local.
  // Retorna false se houver foto incompleta (bloqueia a troca).
  async function guardarSubareaAtual() {
    if (rascunho.subarea && contarFotos(rascunho) > 0) {
      const incompleta = (rascunho.gruposFoto || []).some((g) => !(g.descricao && g.descricao.trim()) || !g.risco);
      if (incompleta) {
        toast('Complete a descrição e a criticidade das fotos antes de trocar.');
        return false;
      }
      salvarRascunhoAtual();
      await persistir();
    }
    return true;
  }

  // Troca a subárea SEM misturar fotos: salva a subárea atual e carrega as fotos
  // da subárea escolhida (ou começa vazia).
  async function trocarSubarea(nova) {
    if (nova === rascunho.subarea) { rascunho.subarea = ''; return renderItemForm(null); }
    // ainda sem subárea definida: apenas rotula as fotos atuais
    if (!rascunho.subarea) { rascunho.subarea = nova; return renderItemForm(null); }
    if (!(await guardarSubareaAtual())) return;
    const alvo = atual.itens.find(
      (i) => i.id !== rascunho.id && i.sistema === rascunho.sistema && i.area === rascunho.area && i.subarea === nova
    );
    if (alvo) {
      rascunho = JSON.parse(JSON.stringify(alvo));
      rascunho.gruposFoto = gruposDeItem(rascunho);
      delete rascunho.fotos;
    } else {
      rascunho = itemVazio(rascunho.sistema, rascunho.area, nova);
    }
    renderItemForm(alvo || null);
  }

  function telaItem(itemId) {
    const existente = itemId
      ? atual.itens.find((i) => i.id === itemId)
      : null;
    rascunho = existente ? JSON.parse(JSON.stringify(existente)) : itemVazio();
    // normaliza fotos (formato antigo) para grupos e remove a lista antiga
    rascunho.gruposFoto = gruposDeItem(rascunho);
    delete rascunho.fotos;
    // pré-preenche sistema+área quando veio de "+ Subárea nesta área"
    if (!existente && ctxNovoItem) {
      rascunho.sistema = ctxNovoItem.sistema || '';
      rascunho.area = ctxNovoItem.area || '';
      ctxNovoItem = null;
    }

    root().innerHTML = `
      ${barra(existente ? 'Editar item' : 'Novo item', `/v/${atual.id}`)}
      <main class="container form-item">
        <section class="bloco">
          <h3>1 · Sistema</h3>
          <div class="sistema-grid" id="sel-sistema"></div>
        </section>

        <section class="bloco" id="bloco-area" hidden>
          <h3>2 · Área</h3>
          <div class="chips" id="sel-area"></div>
          <button class="btn btn-ghost btn-sm" id="add-area">+ Nova área</button>
        </section>

        <section class="bloco" id="bloco-subarea" hidden>
          <h3>3 · Subárea (opcional)</h3>
          <div class="chips" id="sel-subarea"></div>
          <button class="btn btn-ghost btn-sm" id="add-subarea">+ Nova subárea</button>
        </section>

        <section class="bloco">
          <h3>4 · Fotos</h3>
          <p class="muted" style="margin:-2px 0 10px">Cada foto precisa de <b>descrição</b> e <b>criticidade</b>. Para juntar várias fotos da <b>mesma coisa</b> numa descrição só, use o <b>＋</b> dentro da foto.</p>
          <div id="fotos-row"></div>
          <input type="file" id="inp-foto" accept="image/*" capture="environment" multiple hidden>
          <button type="button" class="btn btn-foto btn-block btn-lg" id="btn-add-fotos">📷 Adicionar fotos</button>
        </section>

        <section class="bloco">
          <h3>5 · Descrição geral (opcional)</h3>
          <p class="muted" style="margin:-2px 0 8px">A situação e o grau de risco agora são definidos em cada foto.</p>
          <textarea id="inp-desc" rows="3" placeholder="Observação geral desta subárea (opcional)"></textarea>
        </section>

        <div class="acoes-fixas">
          <button class="btn btn-primary btn-lg" id="salvar-prox">Salvar e próximo</button>
          <button class="btn btn-ok btn-lg" id="salvar-voltar">Salvar e voltar</button>
        </div>
      </main>`;
    bindBack();
    renderItemForm(existente);
  }

  function renderItemForm(existente) {
    // Sistemas
    const gs = document.getElementById('sel-sistema');
    gs.innerHTML = ORDEM_SISTEMAS.map(
      (s) => `<button class="sistema-btn ${rascunho.sistema === s ? 'sel' : ''}"
        data-sis="${s}" style="--c:${SISTEMAS[s].cor}">${esc(SISTEMAS[s].label)}</button>`
    ).join('');
    gs.querySelectorAll('[data-sis]').forEach((b) => {
      b.onclick = async () => {
        if (b.dataset.sis === rascunho.sistema) return;
        if (!(await guardarSubareaAtual())) return; // não mistura fotos entre locais
        rascunho = itemVazio(b.dataset.sis, '', '');
        renderItemForm(null);
      };
    });

    // Área
    const blocoArea = document.getElementById('bloco-area');
    if (rascunho.sistema) {
      blocoArea.hidden = false;
      const contA = document.getElementById('sel-area');
      const areas = areasDe(atual, rascunho.sistema);
      contA.innerHTML = areas
        .map(
          (a) => `<button class="chip ${rascunho.area === a ? 'sel' : ''}" data-area="${esc(a)}">${esc(a)}</button>`
        )
        .join('');
      contA.querySelectorAll('[data-area]').forEach((b) => {
        b.onclick = async () => {
          if (b.dataset.area === rascunho.area) return;
          if (!(await guardarSubareaAtual())) return; // não mistura fotos entre áreas
          rascunho = itemVazio(rascunho.sistema, b.dataset.area, '');
          renderItemForm(null);
        };
      });
      document.getElementById('add-area').onclick = async () => {
        const nome = await pedirTexto('Nome da nova área:', { titulo: 'Nova área', placeholder: 'Ex.: Subestação' });
        if (!nome) return;
        if (!(await guardarSubareaAtual())) return;
        const sis = rascunho.sistema;
        atual.areasCustom = atual.areasCustom || {};
        atual.areasCustom[sis] = atual.areasCustom[sis] || [];
        if (!areasDe(atual, sis).includes(nome)) atual.areasCustom[sis].push(nome);
        rascunho = itemVazio(sis, nome, '');
        await persistir();
        renderItemForm(null);
      };
    } else {
      blocoArea.hidden = true;
    }

    // Subárea (dentro da área escolhida)
    const blocoSub = document.getElementById('bloco-subarea');
    if (rascunho.sistema && rascunho.area) {
      blocoSub.hidden = false;
      const cont = document.getElementById('sel-subarea');
      const subs = subareasDe(atual, rascunho.sistema, rascunho.area);
      cont.innerHTML = subs.length
        ? subs
            .map(
              (s) =>
                `<button class="chip ${rascunho.subarea === s ? 'sel' : ''}" data-sub="${esc(s)}">${esc(s)}</button>`
            )
            .join('')
        : '<span class="muted">Nenhuma subárea nesta área. Crie uma se precisar detalhar.</span>';
      cont.querySelectorAll('[data-sub]').forEach((b) => {
        b.onclick = () => trocarSubarea(b.dataset.sub);
      });
      document.getElementById('add-subarea').onclick = async () => {
        const nome = await pedirTexto('Nome da nova subárea:', {
          titulo: 'Nova subárea',
          placeholder: 'Ex.: QGBT-2',
        });
        if (!nome) return;
        const sis = rascunho.sistema;
        const ar = rascunho.area;
        atual.subareasCustom[sis] = atual.subareasCustom[sis] || {};
        // migra formato antigo (lista) para o novo (por área), se necessário
        if (Array.isArray(atual.subareasCustom[sis])) atual.subareasCustom[sis] = {};
        atual.subareasCustom[sis][ar] = atual.subareasCustom[sis][ar] || [];
        if (!atual.subareasCustom[sis][ar].includes(nome)) atual.subareasCustom[sis][ar].push(nome);
        await persistir();
        trocarSubarea(nome); // abre a nova subárea sem herdar as fotos da anterior
      };
    } else {
      blocoSub.hidden = true;
    }

    // Fotos (cada foto = uma entrada com descrição+risco; "mesma coisa" agrupa)
    renderFotos();
    grupoAlvoFoto = null;
    document.getElementById('btn-add-fotos').onclick = () => {
      grupoAlvoFoto = null; // nova(s) entrada(s), uma por foto
      document.getElementById('inp-foto').click();
    };
    document.getElementById('inp-foto').onchange = async (e) => {
      if (!e.target.files.length) return;
      toast('Processando foto...');
      try {
        const urls = await ImageUtil.comprimirVarios(e.target.files);
        if (grupoAlvoFoto != null && rascunho.gruposFoto[grupoAlvoFoto]) {
          rascunho.gruposFoto[grupoAlvoFoto].fotos.push(...urls); // + na mesma entrada (mesma coisa)
        } else {
          urls.forEach((u) => rascunho.gruposFoto.push({ fotos: [u], descricao: '', risco: null })); // 1 entrada por foto
        }
        renderFotos();
        // abre o editor quando adicionou uma única foto nova (agiliza preencher)
        if (grupoAlvoFoto == null && urls.length === 1)
          editarGrupo(rascunho.gruposFoto.length - 1);
      } catch (err) {
        toast('Erro ao processar foto');
      }
      grupoAlvoFoto = null;
      e.target.value = '';
    };

    // Descrição geral (opcional)
    const desc = document.getElementById('inp-desc');
    desc.value = rascunho.descricao || '';
    desc.oninput = () => (rascunho.descricao = desc.value);

    // Ações salvar
    document.getElementById('salvar-prox').onclick = () => salvarItem(true);
    document.getElementById('salvar-voltar').onclick = () => salvarItem(false);
  }

  function renderFotos() {
    const row = document.getElementById('fotos-row');
    if (!row) return;
    const grupos = rascunho.gruposFoto || [];
    if (!grupos.length) {
      row.innerHTML = '<p class="muted center" style="padding:6px 0">Nenhuma foto ainda. Toque em “Adicionar fotos”.</p>';
      return;
    }
    row.innerHTML = grupos
      .map((g, gi) => {
        const cor = g.risco ? GRAUS_RISCO[g.risco].cor : '';
        const multi = g.fotos.length > 1;
        const thumbs = g.fotos
          .map(
            (u, fi) => `<div class="foto-thumb">
              <img src="${u}">
              ${multi ? `<span class="foto-coord">${fi + 1}</span>` : ''}
              ${g.risco ? `<span class="foto-risco" style="background:${cor}"></span>` : ''}
              <button class="foto-del" data-delfoto="${gi}:${fi}">✕</button>
            </div>`
          )
          .join('');
        const rotulo = multi ? `Grupo · ${g.fotos.length} fotos (mesma coisa)` : `Foto ${gi + 1}`;
        const riscoTag = g.risco
          ? `<span class="gf-risco" style="background:${cor}">${GRAUS_RISCO[g.risco].label}</span>`
          : '';
        const completo = g.descricao && g.descricao.trim() && g.risco;
        const legendaTxt = completo
          ? esc(g.descricao)
          : '⚠ Toque para descrever e definir a criticidade (obrigatório)';
        return `
      <div class="grupo-foto${completo ? '' : ' gf-incompleto'}">
        <div class="gf-head">
          <span class="gf-tag">${rotulo}</span>
          ${riscoTag}
          ${g.responsabilidade ? `<span class="gf-resp">${esc((RESPONSABILIDADES.find((r) => r.v === g.responsabilidade) || {}).label || g.responsabilidade)}</span>` : ''}
          <button class="btn btn-danger-ghost btn-sm gf-del" data-delgrupo="${gi}">Excluir</button>
        </div>
        <div class="fotos-row">
          ${thumbs}
          <button class="foto-add" data-addfoto="${gi}" title="Adicionar foto (mesma coisa)">＋</button>
        </div>
        <button class="gf-legenda" data-editg="${gi}">
          <span class="gfl-txt ${completo ? '' : 'vazio'}">${legendaTxt}</span>
          <span class="gfl-edit">✎</span>
        </button>
      </div>`;
      })
      .join('');

    row.querySelectorAll('[data-delfoto]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const [gi, fi] = b.dataset.delfoto.split(':').map(Number);
        const g = rascunho.gruposFoto[gi];
        if (!g) return;
        g.fotos.splice(fi, 1);
        if (!g.fotos.length) rascunho.gruposFoto.splice(gi, 1);
        renderFotos();
      };
    });
    row.querySelectorAll('[data-delgrupo]').forEach((b) => {
      b.onclick = async () => {
        if (!(await confirmar('Excluir este grupo de fotos?', { titulo: 'Excluir grupo', okLabel: 'Excluir', perigo: true }))) return;
        rascunho.gruposFoto.splice(Number(b.dataset.delgrupo), 1);
        renderFotos();
      };
    });
    row.querySelectorAll('[data-addfoto]').forEach((b) => {
      b.onclick = () => {
        grupoAlvoFoto = Number(b.dataset.addfoto);
        document.getElementById('inp-foto').click();
      };
    });
    row.querySelectorAll('[data-editg]').forEach((b) => {
      b.onclick = () => editarGrupo(Number(b.dataset.editg));
    });
  }

  // Editor de uma ENTRADA de foto(s): descrição + criticidade OBRIGATÓRIAS + responsabilidade.
  function editarGrupo(gi) {
    const g = rascunho.gruposFoto[gi];
    if (!g) return;
    let risco = g.risco || null;
    let resp = g.responsabilidade || null;
    let situacao = g.situacao || 'NaoConforme';
    const multi = g.fotos.length > 1;
    const back = _abrirModal(`
      <h3 class="modal-titulo">${multi ? 'Grupo · ' + g.fotos.length + ' fotos (mesma coisa)' : 'Descrição da foto'}</h3>
      <div class="gf-preview">${g.fotos.slice(0, 4).map((u) => `<img src="${u}">`).join('')}</div>
      <label class="field"><span>Descrição ${multi ? 'do grupo' : 'da foto'} *</span>
        <textarea id="ge-desc" rows="3" placeholder="Ex.: Trinca estrutural na viga">${esc(g.descricao || '')}</textarea>
      </label>
      <span class="field-label">Situação</span>
      <div class="toggle-2" id="ge-sit">
        <button class="tg" data-v="Conforme">✓ Conforme</button>
        <button class="tg" data-v="NaoConforme">✕ Não Conforme</button>
      </div>
      <span class="field-label" style="margin-top:10px">Grau de risco / criticidade * (bolinha em cada foto)</span>
      <div class="chips" id="ge-risco">
        ${Object.keys(GRAUS_RISCO)
          .map((k) => `<button class="chip" data-r="${k}" style="--c:${GRAUS_RISCO[k].cor}">${GRAUS_RISCO[k].label}</button>`)
          .join('')}
      </div>
      <span class="field-label">Responsabilidade</span>
      <div class="chips" id="ge-resp">
        ${RESPONSABILIDADES.map((r) => `<button class="chip" data-rp="${r.v}">${esc(r.label)}</button>`).join('')}
      </div>
      <p class="login-erro" id="ge-erro"></p>
      <div class="modal-acoes">
        <button class="btn btn-danger-ghost" data-m="del">Excluir</button>
        <button class="btn btn-primary" data-m="ok">Salvar</button>
      </div>`);
    const pinta = () => {
      back.querySelectorAll('#ge-risco .chip').forEach((c) => c.classList.toggle('sel', c.dataset.r === risco));
      back.querySelectorAll('#ge-resp .chip').forEach((c) => c.classList.toggle('sel', c.dataset.rp === resp));
      back.querySelectorAll('#ge-sit .tg').forEach((c) => c.classList.toggle('sel', c.dataset.v === situacao));
    };
    pinta();
    back.querySelectorAll('#ge-risco .chip').forEach((c) => {
      c.onclick = () => { risco = c.dataset.r; pinta(); };
    });
    back.querySelectorAll('#ge-resp .chip').forEach((c) => {
      c.onclick = () => { resp = resp === c.dataset.rp ? null : c.dataset.rp; pinta(); };
    });
    back.querySelectorAll('#ge-sit .tg').forEach((c) => {
      c.onclick = () => { situacao = c.dataset.v; if (situacao === 'Conforme') risco = 'Minimo'; pinta(); };
    });
    back.querySelector('[data-m="del"]').onclick = () => {
      rascunho.gruposFoto.splice(gi, 1);
      _fecharModal(back);
      renderFotos();
    };
    back.querySelector('[data-m="ok"]').onclick = () => {
      const d = back.querySelector('#ge-desc').value.trim();
      if (!d || !risco) {
        back.querySelector('#ge-erro').textContent = 'Descrição e criticidade são obrigatórias.';
        return;
      }
      g.descricao = d;
      g.risco = risco;
      g.responsabilidade = resp;
      g.situacao = situacao;
      _fecharModal(back);
      renderFotos();
    };
  }

  function renderMatriz(existente) {
    const box = document.getElementById('matriz-box');
    const calc =
      rascunho.probabilidade && rascunho.severidade
        ? calcularGrauRisco(rascunho.probabilidade, rascunho.severidade)
        : null;
    box.innerHTML = `
      <div class="matriz-sel">
        <div class="ms-col">
          <span class="ms-label">Probabilidade</span>
          ${PROBABILIDADE.map(
            (p) =>
              `<button class="ms-opt ${rascunho.probabilidade === p.v ? 'sel' : ''}" data-prob="${p.v}">${p.v} · ${esc(p.label)}</button>`
          ).join('')}
        </div>
        <div class="ms-col">
          <span class="ms-label">Severidade</span>
          ${SEVERIDADE.map(
            (s) =>
              `<button class="ms-opt ${rascunho.severidade === s.v ? 'sel' : ''}" data-sev="${s.v}">${s.v} · ${esc(s.label)}</button>`
          ).join('')}
        </div>
      </div>
      ${
        calc
          ? `<div class="ms-result" style="--c:${GRAUS_RISCO[calc].cor}">Resultado: <b>${GRAUS_RISCO[calc].label}</b></div>`
          : '<div class="muted center">Selecione probabilidade e severidade.</div>'
      }`;
    box.querySelectorAll('[data-prob]').forEach((b) => {
      b.onclick = () => {
        rascunho.probabilidade = Number(b.dataset.prob);
        aplicarMatriz(existente);
      };
    });
    box.querySelectorAll('[data-sev]').forEach((b) => {
      b.onclick = () => {
        rascunho.severidade = Number(b.dataset.sev);
        aplicarMatriz(existente);
      };
    });
  }

  function aplicarMatriz(existente) {
    if (rascunho.probabilidade && rascunho.severidade) {
      const g = calcularGrauRisco(rascunho.probabilidade, rascunho.severidade);
      if (g) rascunho.grauRisco = g;
    }
    renderItemForm(existente);
  }

  async function salvarItem(proximo) {
    if (!rascunho.sistema) return toast('Selecione o sistema');
    if (!rascunho.area) return toast('Selecione a área');
    if (!rascunho.descricao.trim() && contarFotos(rascunho) === 0)
      return toast('Adicione uma foto ou descrição');
    // Toda foto/grupo precisa de descrição + criticidade.
    const incompleta = (rascunho.gruposFoto || []).findIndex(
      (g) => !(g.descricao && g.descricao.trim()) || !g.risco
    );
    if (incompleta >= 0) {
      renderFotos();
      return toast(`Foto ${incompleta + 1}: falta descrição ou criticidade`);
    }
    // Deriva o risco do item pela maior criticidade das fotos (para resumo/PDF).
    const ordem = { Minimo: 1, Medio: 2, Critico: 3 };
    let maior = null;
    (rascunho.gruposFoto || []).forEach((g) => {
      if (g.risco && (!maior || ordem[g.risco] > ordem[maior])) maior = g.risco;
    });
    if (maior) rascunho.grauRisco = maior;
    // Deriva a situação do item: não conforme se qualquer foto for não conforme.
    const gs = rascunho.gruposFoto || [];
    if (gs.length) {
      rascunho.situacao = gs.every((g) => g.situacao === 'Conforme') ? 'Conforme' : 'NaoConforme';
    }
    const idx = atual.itens.findIndex((i) => i.id === rascunho.id);
    if (idx >= 0) atual.itens[idx] = rascunho;
    else atual.itens.push(rascunho);
    await persistir();
    toast('Item salvo');
    if (proximo) nav('/v/' + atual.id + '/item');
    else nav('/v/' + atual.id);
  }

  /* ---------------------- ÁREAS → SUBÁREAS → FOTOS --------------------- */
  function telaListaItens() {
    // árvore: sistema → área → [subáreas/itens]
    const arvore = {};
    atual.itens.forEach((it) => {
      const s = it.sistema;
      const a = it.area || '(sem área)';
      arvore[s] = arvore[s] || {};
      (arvore[s][a] = arvore[s][a] || []).push(it);
    });
    const blocos = Object.keys(SISTEMAS)
      .filter((s) => arvore[s])
      .map((s) => {
        const areas = Object.keys(arvore[s])
          .map((a) => {
            const linhas = arvore[s][a]
              .map((it) => {
                const g = GRAUS_RISCO[it.grauRisco];
                const nf = contarFotos(it);
                return `
              <div class="sub-row" data-go="/v/${atual.id}/item/${it.id}">
                ${primeiraFotoUrl(it) ? `<img class="ir-foto" src="${primeiraFotoUrl(it)}">` : '<div class="ir-foto vazio">—</div>'}
                <div class="ir-info">
                  <div class="ir-sub">${esc(it.subarea || '(sem subárea)')}</div>
                  <div class="ir-desc">${nf} foto(s)${it.situacao === 'Conforme' ? ' · Conforme' : ''}</div>
                </div>
                <span class="tag" style="--c:${g.cor}">${g.label}</span>
              </div>`;
              })
              .join('');
            return `
            <div class="area-bloco">
              <div class="area-titulo">📁 ${esc(a)}</div>
              ${linhas}
              <button class="btn btn-ghost btn-sm sub-add" data-sistema="${esc(s)}" data-area="${esc(a)}">+ Subárea nesta área</button>
            </div>`;
          })
          .join('');
        return `<h3 class="sis-titulo" style="--c:${SISTEMAS[s].cor}">${esc(SISTEMAS[s].label)}</h3>${areas}`;
      })
      .join('');

    root().innerHTML = `
      ${barra('Áreas e subáreas', `/v/${atual.id}`)}
      <main class="container">
        <p class="muted">Toque numa <b>subárea</b> para ver/adicionar as fotos dela. As fotos ficam presas à subárea — não misturam.</p>
        ${atual.itens.length ? blocos : '<p class="muted center">Nenhuma área ainda.</p>'}
        <button class="btn btn-primary btn-block btn-lg" data-go="/v/${atual.id}/item">+ Nova área / subárea</button>
      </main>`;
    bindGo();
    bindBack();
    root().querySelectorAll('.sub-add').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        ctxNovoItem = { sistema: b.dataset.sistema, area: b.dataset.area };
        nav('/v/' + atual.id + '/item');
      };
    });
  }

  /* ------------------------------ DASHBOARD ----------------------------- */
  function telaDashboard() {
    const st = estatisticas(atual);
    const barSist = ORDEM_SISTEMAS.filter((s) => st.porSistema[s])
      .map((s) => {
        const n = st.porSistema[s];
        const pct = st.total ? Math.round((n / st.total) * 100) : 0;
        return `<div class="bar-line"><span>${esc(SISTEMAS[s].label)}</span>
          <div class="bar"><div class="bar-fill" style="width:${pct}%;background:${SISTEMAS[s].cor}"></div></div>
          <b>${n}</b></div>`;
      })
      .join('');

    const criticos = st.criticos
      .map(
        (it) =>
          `<div class="crit-item" data-go="/v/${atual.id}/item/${it.id}">
            <b>${it.numero}</b> ${esc(SISTEMAS[it.sistema].label)} · ${esc(rotuloAreaSub(it))}
            <div class="muted">${esc((it.descricao || '').slice(0, 90))}</div>
          </div>`
      )
      .join('');

    root().innerHTML = `
      ${barra('Resumo da vistoria', `/v/${atual.id}`)}
      <main class="container">
        <div class="kpi-grid">
          <div class="kpi"><b>${st.total}</b><span>Total de itens</span></div>
          <div class="kpi ok"><b>${st.conforme}</b><span>Conformes</span></div>
          <div class="kpi nc"><b>${st.naoConforme}</b><span>Não conformes</span></div>
        </div>
        <h3 class="section-title">Por grau de risco</h3>
        <div class="risco-grid">
          <div class="risco-kpi" style="--c:${GRAUS_RISCO.Minimo.cor}"><b>${st.risco.Minimo}</b><span>Mínimo</span></div>
          <div class="risco-kpi" style="--c:${GRAUS_RISCO.Medio.cor}"><b>${st.risco.Medio}</b><span>Médio</span></div>
          <div class="risco-kpi" style="--c:${GRAUS_RISCO.Critico.cor}"><b>${st.risco.Critico}</b><span>Crítico</span></div>
        </div>
        <h3 class="section-title">Por sistema</h3>
        ${barSist || '<p class="muted">—</p>'}
        <h3 class="section-title">⚠️ Itens críticos</h3>
        ${criticos || '<p class="muted">Nenhum item crítico.</p>'}
      </main>`;
    bindGo();
    bindBack();
  }

  /* -------------------------- CONSIDERAÇÕES ----------------------------- */
  function rotuloResp(r) {
    return r === 'Locatario' ? 'Locatário'
      : r === 'Ambos' ? 'Ambos'
      : r === 'VS' ? 'VS'
      : r === 'Swift' ? 'Locatário'
      : (r || '—');
  }

  // Resumo executivo apenas das NÃO CONFORMIDADES: visão geral, prioridade
  // (itens críticos), detalhamento por sistema e recomendações por grau.
  function sugerirConsideracoes(vistoria) {
    vistoria = vistoria || atual;
    const nums = numerarItens(vistoria);
    const naoConf = (vistoria.itens || []).filter((i) => i.situacao === 'NaoConforme');
    if (!naoConf.length) {
      return (
        'RESUMO EXECUTIVO — NÃO CONFORMIDADES\n\n' +
        'Não foram identificadas não conformidades nos sistemas inspecionados. ' +
        'Todos os itens vistoriados encontram-se em conformidade com as condições de uso, ' +
        'manutenção e segurança esperadas.'
      );
    }

    const ordemRisco = ['Critico', 'Medio', 'Minimo'];
    const cont = { Critico: 0, Medio: 0, Minimo: 0 };
    naoConf.forEach((i) => {
      if (cont[i.grauRisco] != null) cont[i.grauRisco]++;
    });
    const tagRisco = (g) => (GRAUS_RISCO[g] ? GRAUS_RISCO[g].label.toUpperCase() : g);

    const L = [];
    L.push('RESUMO EXECUTIVO — NÃO CONFORMIDADES');
    L.push('');
    L.push(
      `Dos ${vistoria.itens.length} itens inspecionados, ${naoConf.length} apresentaram não ` +
        `conformidade (${vistoria.itens.length - naoConf.length} conforme(s)).`
    );
    L.push(
      `Por grau de risco: ${cont.Critico} crítico(s), ${cont.Medio} médio(s), ` +
        `${cont.Minimo} mínimo(s).`
    );

    // Bloco de prioridade: itens críticos
    const criticos = naoConf.filter((i) => i.grauRisco === 'Critico');
    if (criticos.length) {
      L.push('');
      L.push('PRIORIDADE — ITENS CRÍTICOS (correção imediata):');
      criticos.forEach((i) => {
        L.push(
          `• Item ${nums[i.id]} · ${SISTEMAS[i.sistema].label} / ${rotuloAreaSub(i)} · ` +
            `Resp.: ${rotuloResp(i.responsabilidade)}`
        );
        if (i.descricao) L.push(`  ${i.descricao.trim().slice(0, 220)}`);
      });
    }

    // Detalhamento por sistema
    L.push('');
    L.push('NÃO CONFORMIDADES POR SISTEMA:');
    const sistemas = ORDEM_SISTEMAS.concat(
      Object.keys(SISTEMAS).filter((s) => !ORDEM_SISTEMAS.includes(s))
    );
    sistemas.forEach((s) => {
      const itens = naoConf
        .filter((i) => i.sistema === s)
        .sort((a, b) => ordemRisco.indexOf(a.grauRisco) - ordemRisco.indexOf(b.grauRisco));
      if (!itens.length) return;
      const c = itens.filter((i) => i.grauRisco === 'Critico').length;
      const m = itens.filter((i) => i.grauRisco === 'Medio').length;
      const mi = itens.filter((i) => i.grauRisco === 'Minimo').length;
      const detalhe = [
        c ? `${c} crítico(s)` : null,
        m ? `${m} médio(s)` : null,
        mi ? `${mi} mínimo(s)` : null,
      ]
        .filter(Boolean)
        .join(', ');
      L.push('');
      L.push(`• ${SISTEMAS[s].label} — ${itens.length} não conformidade(s) (${detalhe}):`);
      itens.forEach((i) => {
        L.push(
          `   - ${nums[i.id]} · ${rotuloAreaSub(i)} [${tagRisco(i.grauRisco)}] ` +
            `(${rotuloResp(i.responsabilidade)}): ${(i.descricao || '—').trim().slice(0, 200)}`
        );
      });
    });

    // Recomendações por grau presente
    const rec = {
      Critico:
        'Grau CRÍTICO: correção imediata — risco à saúde/segurança dos usuários, ao meio ambiente ou ao patrimônio.',
      Medio:
        'Grau MÉDIO: correção a curto prazo — pode evoluir e comprometer a funcionalidade, com perda parcial de desempenho.',
      Minimo:
        'Grau MÍNIMO: correção a médio/longo prazo — pequenas perdas de desempenho, sem comprometer a segurança ou a funcionalidade.',
    };
    L.push('');
    L.push('RECOMENDAÇÕES:');
    ordemRisco.forEach((g) => {
      if (cont[g]) L.push(`- ${rec[g]}`);
    });

    return L.join('\n');
  }

  function telaConsideracoes() {
    root().innerHTML = `
      ${barra('Considerações finais', `/v/${atual.id}`)}
      <main class="container">
        <textarea id="cf" rows="14" placeholder="Considerações finais...">${esc(atual.consideracoesFinais || '')}</textarea>
        <button class="btn btn-ghost btn-block" id="cf-sugerir">↻ Gerar resumo das não conformidades</button>
        <button class="btn btn-primary btn-block btn-lg" id="cf-salvar">Salvar</button>
      </main>`;
    bindBack();
    document.getElementById('cf-sugerir').onclick = () => {
      const ta = document.getElementById('cf');
      ta.value = sugerirConsideracoes();
    };
    document.getElementById('cf-salvar').onclick = async () => {
      atual.consideracoesFinais = document.getElementById('cf').value;
      await persistir();
      toast('Considerações salvas');
      nav('/v/' + atual.id);
    };
  }

  /* ----------------------------- ASSINATURAS ---------------------------- */
  function telaAssinaturas() {
    const r = atual.assinaturas.responsavel || {};
    const loc = atual.assinaturas.locador || {};
    const vis = atual.assinaturas.vistoriador || {};
    root().innerHTML = `
      ${barra('Assinaturas', `/v/${atual.id}`)}
      <main class="container">
        <p class="ciencia">${esc(TEXTOS_LAUDO.cienciaAssinatura)}</p>

        <h3 class="section-title">Responsável (Locatária)</h3>
        ${campo('a-nome', 'Nome', r.nome)}
        ${campo('a-cargo', 'Cargo / função', r.cargo, 'text', 'Ex.: Gestor predial')}
        ${campo('a-doc', 'Documento (RG/CPF) - opcional', r.documento)}
        <span class="field-label">Assinatura</span>
        <div class="sign-wrap"><canvas id="cv-resp" class="sign-canvas"></canvas></div>
        <button class="btn btn-ghost btn-sm" id="limpar-resp">Limpar assinatura</button>
        ${r.imagemAssinatura ? `<div class="sign-prev"><span class="muted">Assinatura salva:</span><img src="${r.imagemAssinatura}"></div>` : ''}

        <h3 class="section-title">Representante do Locador (VS)</h3>
        ${campo('a-lnome', 'Nome', loc.nome)}
        ${campo('a-lcargo', 'Cargo / função', loc.cargo, 'text', 'Ex.: Representante VS')}
        ${campo('a-ldoc', 'Documento (RG/CPF) - opcional', loc.documento)}
        <span class="field-label">Assinatura</span>
        <div class="sign-wrap"><canvas id="cv-loc" class="sign-canvas"></canvas></div>
        <button class="btn btn-ghost btn-sm" id="limpar-loc">Limpar assinatura</button>
        ${loc.imagemAssinatura ? `<div class="sign-prev"><span class="muted">Assinatura salva:</span><img src="${loc.imagemAssinatura}"></div>` : ''}

        <h3 class="section-title">Vistoriador (VS)</h3>
        ${campo('a-vnome', 'Nome', vis.nome || atual.vistoriador)}
        <span class="field-label">Assinatura</span>
        <div class="sign-wrap"><canvas id="cv-vist" class="sign-canvas"></canvas></div>
        <button class="btn btn-ghost btn-sm" id="limpar-vist">Limpar assinatura</button>
        ${vis.imagemAssinatura ? `<div class="sign-prev"><span class="muted">Assinatura salva:</span><img src="${vis.imagemAssinatura}"></div>` : ''}

        <button class="btn btn-primary btn-block btn-lg" id="sign-salvar">Salvar assinaturas</button>
        <p class="muted center" id="geo-info">Geolocalização será registrada se permitida.</p>
      </main>`;
    bindBack();

    const padResp = SignaturePad(document.getElementById('cv-resp'));
    const padLoc = SignaturePad(document.getElementById('cv-loc'));
    const padVist = SignaturePad(document.getElementById('cv-vist'));
    document.getElementById('limpar-resp').onclick = () => padResp.limpar();
    document.getElementById('limpar-loc').onclick = () => padLoc.limpar();
    document.getElementById('limpar-vist').onclick = () => padVist.limpar();

    let geo = r.geolocalizacao || null;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          geo = { lat: p.coords.latitude, lng: p.coords.longitude };
          const el = document.getElementById('geo-info');
          if (el) el.textContent = `Geo: ${geo.lat.toFixed(5)}, ${geo.lng.toFixed(5)}`;
        },
        () => {
          const el = document.getElementById('geo-info');
          if (el) el.textContent = 'Geolocalização indisponível/negada.';
        },
        { timeout: 6000 }
      );
    }

    document.getElementById('sign-salvar').onclick = async () => {
      const agora = new Date().toISOString();
      const get = (id) => document.getElementById(id).value.trim();
      const imgR = padResp.getDataURL() || r.imagemAssinatura || null;
      atual.assinaturas.responsavel = {
        nome: get('a-nome'),
        cargo: get('a-cargo'),
        documento: get('a-doc'),
        imagemAssinatura: imgR,
        dataHora: agora,
        geolocalizacao: geo,
      };
      const imgL = padLoc.getDataURL() || loc.imagemAssinatura || null;
      atual.assinaturas.locador = {
        nome: get('a-lnome'),
        cargo: get('a-lcargo'),
        documento: get('a-ldoc'),
        imagemAssinatura: imgL,
        dataHora: agora,
        geolocalizacao: geo,
      };
      const imgV = padVist.getDataURL() || vis.imagemAssinatura || null;
      atual.assinaturas.vistoriador = {
        nome: get('a-vnome'),
        cargo: 'Vistoriador VS',
        imagemAssinatura: imgV,
        dataHora: agora,
        geolocalizacao: geo,
      };
      await persistir();
      toast('Assinaturas salvas');
      nav('/v/' + atual.id);
    };
  }

  /* ---------------------- ADMIN: TODAS AS VISTORIAS --------------------- */
  function rotuloTipoVist(v) {
    const t = typeof TIPOS_VISTORIA !== 'undefined' ? TIPOS_VISTORIA.find((x) => x.v === v) : null;
    return t ? t.label : v || 'Vistoria';
  }

  /* Painel do gestor: visão consolidada de vistorias + OS da empresa.
   * Agrega metadados (nuvem + aparelho), sem baixar objeto completo. Serve
   * as duas empresas (VRI imóvel e VSA predial). */
  async function telaPainelGestor() {
    const nome = (Auth.ehPlataforma() && empresaAtiva) ? empresaAtiva.nome : ((Auth.atual() || {}).empresaNome || 'Painel do gestor');
    root().innerHTML = `${barra('Painel do gestor', '/')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();

    const mesRef = new Date().toISOString().slice(0, 7); // AAAA-MM
    const hoje = new Date().toISOString().slice(0, 10);
    const em3 = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

    // ---- vistorias (nuvem + local, sem duplicar) ----
    const vPorId = {};
    try { (await DB.listar()).forEach((v) => { if (!v.ehCorretiva) vPorId[v.id] = v; }); } catch (e) {}
    try {
      const nuvem = await Sync.listarTodas(escopoEmpresaId());
      (nuvem || []).forEach((v) => { if (!vPorId[v.id]) vPorId[v.id] = v; });
    } catch (e) {}
    const vist = Object.values(vPorId);
    const vAndamento = vist.filter((v) => v.status !== 'finalizada').length;
    const vFinal = vist.filter((v) => v.status === 'finalizada').length;
    const dataDe = (v) => v.dataVistoria || v.criadoEm || v.data_vistoria || v.mes_ano_ref || v.mesAnoRef || '';
    const vMes = vist.filter((v) => String(dataDe(v)).slice(0, 7) === mesRef).length;

    // ---- OS (nuvem + local) ----
    const emp = empresaAlvoId();
    const oPorId = {};
    OSData.sincronizar().catch(() => {}); // não trava a tela (sincroniza em 2º plano)
    try { (await OSData.listar()).forEach((o) => { if (!emp || o.empresaId === emp) oPorId[o.id] = o; }); } catch (e) {}
    try {
      if (navigator.onLine) (await OSData.baixarNuvem(emp)).forEach((r) => { const o = OSData.daLinha(r); oPorId[o.id] = { ...oPorId[o.id], ...o }; });
    } catch (e) {}
    const os = Object.values(oPorId);
    const osAbertas = os.filter((o) => o.status !== 'concluida');
    const osExec = os.filter((o) => o.status === 'em_execucao').length;
    const osConcl = os.filter((o) => o.status === 'concluida').length;
    const osAtencao = osAbertas.filter((o) => ['urgente', 'alta'].includes(o.prioridade) ||
      (o.previsaoInicio && o.previsaoInicio <= em3 && !['concluida', 'parcialmente_concluida'].includes(o.status))).length;
    const osAtrasadas = osAbertas.filter((o) => o.previsaoTermino && o.previsaoTermino < hoje && o.status !== 'concluida').length;

    // ---- KPIs de desempenho da OS ----
    const concluidas = os.filter((o) => o.status === 'concluida');
    const fimDe = (o) => o.fechadaEm || o.terminoReal || null;
    const iniDe = (o) => o.abertaEm || o.criadoEm || null;
    const durs = concluidas.map((o) => {
      const f = fimDe(o), i = iniDe(o);
      if (!f || !i) return null;
      const d = (new Date(f) - new Date(i)) / 86400000;
      return Number.isFinite(d) && d >= 0 ? d : null;
    }).filter((x) => x != null);
    const tempoMedio = durs.length ? Math.round(durs.reduce((s, x) => s + x, 0) / durs.length) : null;
    const comPrazo = concluidas.filter((o) => o.previsaoTermino && fimDe(o));
    const noPrazo = comPrazo.filter((o) => String(fimDe(o)).slice(0, 10) <= o.previsaoTermino).length;
    const pctPrazo = comPrazo.length ? Math.round((noPrazo / comPrazo.length) * 100) : null;

    const kpi = (cls, n, rot, go) => `<div class="painel-kpi ${cls}" ${go ? `data-go="${go}"` : ''}><b>${n}</b><span>${esc(rot)}</span></div>`;

    root().querySelector('main').innerHTML = `
      <div class="user-chip"><div><b>${esc(nome)}</b><span class="muted"> · visão geral</span></div></div>
      <div class="painel-secao">
        <h3 class="section-title">Vistorias</h3>
        <div class="painel-kpis">
          ${kpi('', vist.length, 'Total', '/todas')}
          ${kpi('prog', vAndamento, 'Em andamento', '/todas')}
          ${kpi('ok', vFinal, 'Finalizadas', '/todas')}
          ${kpi('', vMes, 'Neste mês', '/todas')}
        </div>
      </div>
      <div class="painel-secao">
        <h3 class="section-title">Acompanhamento de vistorias (${vist.length})</h3>
        <p class="muted" style="font-size:.78rem;margin:-4px 0 6px">↔ Arraste a tabela para o lado. Filtre ou ordene por qualquer coluna; toque numa linha para abrir.</p>
        ${vist.length ? '<div class="os-grid-full"><div id="painel-vist-grid"></div></div>' : '<p class="muted center">Nenhuma vistoria ainda.</p>'}
      </div>
      <div class="painel-secao">
        <h3 class="section-title">Ordens de Serviço</h3>
        <div class="painel-kpis">
          ${kpi('', osAbertas.length, 'Abertas', '/os')}
          ${kpi('prog', osExec, 'Em execução', '/os')}
          ${kpi('ok', osConcl, 'Concluídas', '/os')}
          ${kpi(osAtencao ? 'alerta' : '', osAtencao, 'Pedem atenção', '/os')}
        </div>
        ${osAtrasadas ? `<div class="os-destaque" style="margin-top:10px"><b>⏰ ${osAtrasadas} OS com término vencido</b></div>` : ''}
      </div>
      <div class="painel-secao">
        <h3 class="section-title">Desempenho da OS</h3>
        <div class="painel-kpis">
          ${kpi('', concluidas.length, 'Concluídas', '/os')}
          ${kpi('', tempoMedio != null ? tempoMedio + 'd' : '—', 'Tempo médio')}
          ${kpi(pctPrazo != null && pctPrazo < 70 ? 'alerta' : 'ok', pctPrazo != null ? pctPrazo + '%' : '—', 'No prazo')}
          ${kpi(osAtrasadas ? 'alerta' : '', osAtrasadas, 'Atrasadas', '/os')}
        </div>
        <p class="muted" style="margin-top:6px">Tempo médio: da abertura até a conclusão. No prazo: concluídas até a previsão de término.</p>
      </div>
      <div class="painel-secao">
        <h3 class="section-title">Exportar (Excel)</h3>
        <div class="home-actions">
          <button class="btn btn-outline" id="exp-vist">⬇ Exportar vistorias</button>
          <button class="btn btn-outline" id="exp-os">⬇ Exportar OS</button>
        </div>
      </div>
      <div class="home-actions">
        <button class="btn btn-ghost" data-go="/todas">🗂️ Todas as vistorias</button>
        <button class="btn btn-ghost" data-go="/os">🧰 Ordens de Serviço</button>
      </div>`;
    bindGo();
    // Grade de acompanhamento das vistorias (mesmo padrão GridFiltravel das demais
    // telas de gestão). Getters robustos aos 2 formatos: local (camelCase) e nuvem
    // (snake_case). A grade completa p/ consolidar fica em "Todas as vistorias".
    const gradeVist = document.getElementById('painel-vist-grid');
    if (gradeVist && vist.length) {
      const refMes = (v) => v.mes_ano_ref || v.mesAnoRef || String(dataDe(v)).slice(0, 7) || '—';
      const tipoDe = (v) => (typeof rotuloTipoVist === 'function'
        ? rotuloTipoVist(v.tipo_vistoria || v.tipoVistoria) : (v.tipo_vistoria || v.tipoVistoria || '—')) || '—';
      GridFiltravel.montar(gradeVist, {
        id: 'painel-vist-' + (empresaAlvoId() || 'x'),
        pagina: 8,
        rows: vist,
        onRow: (v) => nav('/v/' + v.id),
        vazio: 'Nenhuma vistoria com esses filtros.',
        cols: [
          { key: 'codigo', label: 'ID', tipo: 'texto', get: (v) => v.codigo || v.codigoImovel || '—' },
          { key: 'empreendimento', label: 'Empreendimento', tipo: 'texto', get: (v) => v.empreendimento || v.codigoImovel || '—' },
          { key: 'cliente', label: 'Cliente', tipo: 'selecao', get: (v) => v.cliente || v.locataria || '(sem cliente)' },
          { key: 'tipo', label: 'Tipo', tipo: 'selecao', get: tipoDe },
          { key: 'vistoriador', label: 'Vistoriador', tipo: 'selecao', get: (v) => v.vistoriador_nome || v.vistoriador || '—' },
          { key: 'ref', label: 'Mês/ref', tipo: 'selecao', get: refMes },
          { key: 'status', label: 'Status', tipo: 'selecao', get: (v) => (v.status === 'finalizada' ? 'Finalizada' : 'Em andamento') },
        ],
      });
    }
    document.getElementById('exp-vist').onclick = () => exportarVistoriasCSV(vist);
    document.getElementById('exp-os').onclick = async () => { await osPerfis(); exportarOSCSV(os); };
  }

  /* Exportação gerencial em planilha (CSV com ';' e BOM — abre direto no
   * Excel em pt-BR, sem dependência externa e funcionando offline). */
  function baixarPlanilha(nomeBase, cabecalhos, linhas) {
    const cel = (x) => {
      const s = x == null ? '' : String(x);
      return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const txt = [cabecalhos].concat(linhas).map((l) => l.map(cel).join(';')).join('\r\n');
    const carimbo = new Date().toISOString().slice(0, 10);
    const blob = new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nomeBase + '_' + carimbo + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1000);
    toast('Planilha exportada');
  }

  function exportarVistoriasCSV(lista) {
    if (!lista || !lista.length) return toast('Nenhuma vistoria para exportar');
    const cabec = ['Código/Empreendimento', 'Cliente/Locatário', 'Tipo', 'Status', 'Data', 'Ambientes', 'Itens', 'Não conformes', 'Vistoriador'];
    const linhas = lista.map((v) => {
      const imovel = v.modo === 'imovel';
      const ambs = v.ambientes || [];
      const nItens = ambs.reduce((n, a) => n + (a.itens || []).length, 0);
      const nc = ambs.reduce((n, a) => n + (a.itens || []).filter((it) => it.conformidade === 'NaoConforme').length, 0);
      const tipo = imovel ? TERMO_LABEL_DE(v) : (typeof rotuloTipoVist === 'function' ? rotuloTipoVist(v.tipo_vistoria || v.tipoVistoria) : (v.tipo_vistoria || ''));
      return [
        v.codigoImovel || v.empreendimento || '',
        v.locataria || v.cliente || '',
        tipo || '',
        v.status === 'finalizada' ? 'Finalizada' : 'Em andamento',
        v.dataVistoria || v.mes_ano_ref || v.mesAnoRef || '',
        ambs.length || '',
        nItens || '',
        nc || '',
        v.vistoriador_nome || v.vistoriador || '',
      ];
    });
    baixarPlanilha('vistorias', cabec, linhas);
  }

  function exportarOSCSV(lista) {
    if (!lista || !lista.length) return toast('Nenhuma OS para exportar');
    const cabec = ['Código', 'Tipo', 'Imóvel/Local', 'Área', 'Locatário/Ocupante', 'Status', 'Prazo', 'Responsabilidade', 'Prioridade', 'Área do responsável', 'Executor', 'Previsão início', 'Previsão término', 'Itens'];
    const prio = (p) => (OS_PRIORIDADE.find((x) => x[0] === p) || [, p || ''])[1];
    const linhas = lista.map((o) => [
      o.codigo || '(rascunho)',
      osTipoLabel(o.tipo),
      o.imovel || o.endereco || '',
      o.areaLocada || '',
      o.locatario || '',
      osStatusLabel(o.status),
      (osSLA(o) || { texto: '' }).texto.replace('⏰ ', ''),
      o.responsabilidade || '',
      prio(o.prioridade),
      (o.especialidades || []).join(', '),
      o.executorId ? osNome(o.executorId) : '',
      o.previsaoInicio || '',
      o.previsaoTermino || '',
      (o.itens || []).length || '',
    ]);
    baixarPlanilha('ordens_servico', cabec, linhas);
  }

  async function telaTodas() {
    const emp = Auth.ehPlataforma() ? empresaAtiva : null;
    root().innerHTML = `${barra(emp ? emp.nome : 'Todas as vistorias', emp ? '/empresas' : '/vistorias')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    let lista = [];
    try {
      lista = await Sync.listarTodas(escopoEmpresaId());
    } catch (e) {
      root().querySelector('main').innerHTML =
        '<p class="muted center">Não foi possível carregar (verifique a conexão).</p>';
      return;
    }
    // Seleção para consolidar (ids), tratada por delegação no container da grade.
    const selec = new Set();
    const cliPorId = {};
    lista.forEach((v) => { cliPorId[v.id] = v.cliente || '(sem cliente)'; });
    const statusLabelV = (v) => (STATUS_VIS[v.status || 'em_andamento'] || STATUS_VIS.em_andamento)[0];
    const banner = emp
      ? `<div class="emp-banner">
           ${emp.logo ? `<img src="${esc(emp.logo)}" alt="">` : ''}
           <div class="eb-txt"><b>${esc(emp.nome)}</b><span class="muted">Você está gerenciando esta empresa</span></div>
           <button class="btn btn-ghost btn-sm" id="btn-sair-emp">Trocar</button>
         </div>`
      : '';
    const btnUsuarios = emp
      ? `<button class="btn btn-outline btn-block" data-go="/usuarios" style="margin:4px 0 12px">👥 Usuários desta empresa</button>`
      : '';
    root().querySelector('main').innerHTML = `
      ${banner}
      ${btnUsuarios}
      <p class="muted">Filtre por qualquer coluna e marque as vistorias na coluna <b>Consolidar</b> para gerar um relatório único.</p>
      ${lista.length ? '<div class="os-grid-full"><div id="todas-grid"></div></div>' : '<p class="muted center">Nenhuma vistoria na nuvem ainda.</p>'}
      <div class="acoes-fixas">
        <button class="btn btn-primary btn-lg" id="btn-consolidar">📄 Gerar relatório consolidado</button>
      </div>`;
    bindGo();
    const btnSairEmp = document.getElementById('btn-sair-emp');
    if (btnSairEmp) btnSairEmp.onclick = () => { sairEmpresa(); nav('/empresas'); };
    if (lista.length) {
      GridFiltravel.montar(document.getElementById('todas-grid'), {
        id: 'todas' + (emp ? '-' + (emp.id || '') : ''),
        rows: lista,
        vazio: 'Nenhuma vistoria com esses filtros.',
        cols: [
          { key: 'codigo', label: 'ID', tipo: 'texto', get: (v) => v.codigo || '—' },
          { key: 'empreendimento', label: 'Empreendimento', tipo: 'texto', get: (v) => v.empreendimento || '—' },
          { key: 'cliente', label: 'Cliente', tipo: 'selecao', get: (v) => v.cliente || '(sem cliente)' },
          { key: 'tipo', label: 'Tipo', tipo: 'selecao', get: (v) => rotuloTipoVist(v.tipo_vistoria) },
          { key: 'vistoriador', label: 'Vistoriador', tipo: 'selecao', get: (v) => v.vistoriador_nome || '—' },
          { key: 'ref', label: 'Mês/ref', tipo: 'selecao', get: (v) => v.mes_ano_ref || '—' },
          { key: 'status', label: 'Status', tipo: 'selecao', get: (v) => statusLabelV(v) },
          { key: 'sel', label: 'Consolidar', tipo: 'texto', align: 'center',
            render: (v) => `<input type="checkbox" class="chk-vist" value="${v.id}" ${selec.has(v.id) ? 'checked' : ''}>` },
        ],
      });
      const gradeT = document.getElementById('todas-grid');
      gradeT.addEventListener('change', (e) => {
        const c = e.target.closest('.chk-vist'); if (!c) return;
        if (c.checked) selec.add(c.value); else selec.delete(c.value);
      });
    }
    document.getElementById('btn-consolidar').onclick = async () => {
      const ids = [...selec];
      if (!ids.length) return toast('Marque ao menos uma vistoria na coluna Consolidar');
      const clientes = new Set(ids.map((id) => cliPorId[id]));
      if (
        clientes.size > 1 &&
        !(await confirmar('Você selecionou vistorias de clientes diferentes. Gerar mesmo assim?', {
          titulo: 'Clientes diferentes',
        }))
      )
        return;
      await gerarConsolidado(ids);
    };
  }

  async function gerarConsolidado(ids) {
    toast('Baixando vistorias...');
    const vistorias = [];
    try {
      for (const id of ids) {
        const v = await Sync.obter(id);
        if (v) vistorias.push(v);
      }
    } catch (e) {
      return toast('Erro ao baixar vistorias');
    }
    if (!vistorias.length) return toast('Nada para consolidar');
    const base = vistorias[0];
    const inicios = vistorias.map((v) => v.periodoInicio).filter(Boolean).sort();
    const fins = vistorias.map((v) => v.periodoFim).filter(Boolean).sort();
    const itens = [].concat(...vistorias.map((v) => v.itens || []));
    const cons = vistorias
      .map((v) => (v.consideracoesFinais || '').trim())
      .filter(Boolean)
      .join('\n\n');
    const merged = {
      id: 'consolidado',
      empreendimento: base.empreendimento,
      cliente: base.cliente,
      localId: base.localId,
      localizacao: base.localizacao,
      tipoImovel: base.tipoImovel,
      tipoVistoria: base.tipoVistoria || 'anual',
      periodoInicio: inicios[0] || base.periodoInicio,
      periodoFim: fins[fins.length - 1] || base.periodoFim,
      mesAnoRef: base.mesAnoRef,
      vistoriador: 'Relatório consolidado (vários departamentos)',
      status: 'finalizada',
      consideracoesFinais: cons,
      assinaturas: base.assinaturas || { responsavel: null, locador: null, vistoriador: null },
      subareasCustom: {},
      itens,
    };
    if (!merged.consideracoesFinais.trim()) merged.consideracoesFinais = sugerirConsideracoes(merged);
    toast('Gerando PDF...');
    try {
      await PDFLaudo.gerar(merged, { numerarItens, estatisticas, ...brandingEmpresa() });
    } catch (e) {
      console.error(e);
      toast('Erro ao gerar PDF: ' + e.message);
    }
  }

  /* --------------------------- ADMIN: USUÁRIOS ------------------------- */
  // Cria um usuário via Edge Function (nasce já confirmado; não derruba a sessão do admin).
  async function criarUsuario(nome, email, senha, papel, empresaId, departamentoId) {
    const body = { acao: 'criar', nome, email, senha, papel };
    if (empresaId) body.empresa_id = empresaId; // plataforma cria dentro da empresa selecionada
    if (departamentoId) body.departamento_id = departamentoId;
    const { data, error } = await Auth.client().functions.invoke('admin-usuarios', { body });
    if (error) {
      let msg = error.message || 'Falha ao criar usuário';
      try {
        const ctx = await error.context.json();
        if (ctx && ctx.error) msg = ctx.error;
      } catch (e) {}
      throw new Error(msg);
    }
    if (data && data.error) throw new Error(data.error);
    return { id: data && data.id };
  }

  // Exclui a conta de vez (via Edge Function admin-usuarios; só dev).
  async function telaUsuarios(opts) {
    const osCtx = !!(opts && opts.osCtx);
    const emp = Auth.ehPlataforma() ? empresaAtiva : null;
    const voltarUsuarios = osCtx ? '/os' : (emp ? '/todas' : '/vistorias');
    const tituloUsuarios = (osCtx ? 'Usuários (OS)' : 'Usuários') + (emp ? ' · ' + emp.nome : '');
    root().innerHTML = `${barra(tituloUsuarios, voltarUsuarios)}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    let perfis = [];
    try {
      let q = Auth.client().from('perfis').select('*').order('nome');
      const escid = escopoEmpresaId();
      if (escid) q = q.eq('empresa_id', escid);
      const { data, error } = await q;
      if (error) throw error;
      perfis = data || [];
    } catch (e) {
      root().querySelector('main').innerHTML = '<p class="muted center">Erro ao carregar usuários.</p>';
      return;
    }
    let departamentos = [];
    try {
      let qd = Auth.client().from('departamentos').select('*').order('nome');
      const escid2 = escopoEmpresaId();
      if (escid2) qd = qd.eq('empresa_id', escid2);
      const { data: dd } = await qd;
      departamentos = dd || [];
    } catch (e) {}
    const deptNome = (id) => (departamentos.find((d) => d.id === id) || {}).nome || '';
    const optsDept = (sel) =>
      `<option value="">— sem departamento —</option>` +
      departamentos.map((d) => `<option value="${d.id}" ${d.id === sel ? 'selected' : ''}>${esc(d.nome)}</option>`).join('');
    const papeis = [
      ['vistoriador', 'Vistoriador'],
      ['admin', 'Administrador'],
      ['dev', 'Desenvolvedor'],
    ];
    const NIVEL = { vistoriador: 1, admin: 2, dev: 3 };
    const labelPapel = (v) => (papeis.find((x) => x[0] === v) || [, v])[1];
    const meu = Auth.atual() || {};
    const meuNivel = NIVEL[meu.papel] || 1;
    const souDev = meu.papel === 'dev';
    // papéis que EU posso atribuir (dev: todos; senão só abaixo do meu nível)
    const assignaveis = papeis.filter(([v]) => souDev || NIVEL[v] < meuNivel);
    // A lista de usuários vira grade filtrável (padrão da empresa) — montada abaixo.
    // só posso gerenciar quem está estritamente ABAIXO do meu nível (e não eu mesmo)
    const podeGer = (p) => p.id !== meu.id && meuNivel > (NIVEL[p.papel] || 1);
    root().querySelector('main').innerHTML = `
      <section class="card novo-user">
        <h3>Novo usuário</h3>
        ${campo('nu-nome', 'Nome', '', 'text', 'Ex.: João da Silva')}
        ${campo('nu-email', 'E-mail', '', 'email', 'joao@empresa.com')}
        ${campo('nu-senha', 'Senha', '', 'text', 'mínimo 6 caracteres')}
        <label class="field"><span>Papel</span>
          <select id="nu-papel">
            ${assignaveis.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>Departamento</span>
          <select id="nu-dept">${optsDept('')}</select>
        </label>
        <label class="field"><span>Acesso</span>
          <select id="nu-acesso">
            ${osCtx ? `
              <option value="os_exec">Somente OS — Executor</option>
              <option value="os_abrir">Somente OS — Pode abrir OS</option>
              <option value="os_gestor">Somente OS — Gestor de OS</option>
              <option value="completo">Completo (Vistorias + OS)</option>
            ` : `
              <option value="completo">Completo (conforme o papel)</option>
              <option value="os_exec">Somente OS — Executor</option>
              <option value="os_abrir">Somente OS — Pode abrir OS</option>
              <option value="os_gestor">Somente OS — Gestor de OS</option>
            `}
          </select>
        </label>
        <button class="btn btn-primary btn-block" id="nu-criar">Criar usuário</button>
        <p class="muted" style="margin-top:6px">${osCtx ? '“Somente OS” cria a pessoa sem acesso às vistorias — ela só vê o sistema de OS.' : 'As permissões nascem conforme o papel/acesso; ajuste depois em <b>⚙ Permissões</b>.'}</p>
        <p class="login-erro" id="nu-erro"></p>
      </section>

      <div class="admin-grid" style="margin-bottom:6px">
        <button class="card hub-tile" data-go="${osCtx ? '/os/departamentos' : '/departamentos'}">🏢<span>Departamentos</span></button>
      </div>
      <h3 class="section-title">Usuários (${perfis.length})</h3>
      <div class="os-grid-full"><div id="user-grid"></div></div>`;
    bindGo();

    document.getElementById('nu-criar').onclick = async () => {
      const nome = document.getElementById('nu-nome').value.trim();
      const email = document.getElementById('nu-email').value.trim();
      const senha = document.getElementById('nu-senha').value;
      const papel = document.getElementById('nu-papel').value;
      const erro = document.getElementById('nu-erro');
      erro.textContent = '';
      if (!nome || !email || senha.length < 6)
        return (erro.textContent = 'Preencha nome, e-mail e senha (mín. 6 caracteres).');
      const btn = document.getElementById('nu-criar');
      btn.disabled = true;
      btn.textContent = 'Criando...';
      try {
        const deptId = document.getElementById('nu-dept').value || null;
        const acesso = (document.getElementById('nu-acesso') || {}).value || 'completo';
        const novo = await criarUsuario(nome, email, senha, papel, escopoEmpresaId(), deptId);
        // "Somente OS": grava permissões explícitas (sem acesso às vistorias).
        const baseOff = { criar_vistorias: false, ver_departamento: false, ver_todos: false, gestor_departamento: false, gerenciar_usuarios: false, gerenciar_locais: false, finalizar_exportar: false, aprovar: false };
        const mapa = {
          os_exec: { ...baseOff, abrir_os: false, executar_os: true, gerir_os: false },
          os_abrir: { ...baseOff, abrir_os: true, executar_os: true, gerir_os: false },
          os_gestor: { ...baseOff, abrir_os: true, executar_os: true, gerir_os: true },
        };
        if (mapa[acesso] && novo && novo.id) {
          try { await Auth.client().from('perfis').update({ permissoes: mapa[acesso] }).eq('id', novo.id); }
          catch (e2) { toast('Usuário criado, mas falhou ao aplicar acesso — ajuste em ⚙ Permissões'); }
        }
        toast('Usuário criado');
        telaUsuarios(opts);
      } catch (e) {
        const m = (e && e.message) || '';
        erro.textContent = /registered|already|exists/i.test(m)
          ? 'Este e-mail já está cadastrado.'
          : 'Erro ao criar usuário: ' + m;
        btn.disabled = false;
        btn.textContent = 'Criar usuário';
      }
    };

    // Grade filtrável de usuários (padrão da empresa). Os controles por linha
    // (papel, permissões, senha, ativar) são tratados por DELEGAÇÃO no container,
    // para sobreviverem aos re-renders internos da grade (filtro/ordenação).
    GridFiltravel.montar(document.getElementById('user-grid'), {
      id: 'usuarios' + (emp ? '-' + (emp.id || '') : ''),
      rows: perfis,
      vazio: 'Nenhum usuário com esses filtros.',
      cols: [
        { key: 'nome', label: 'Nome', tipo: 'texto', get: (p) => p.nome || p.email || '',
          render: (p) => `<b>${esc(p.nome || p.email || '')}</b>${p.ativo === false ? ' <span class="badge badge-danger">Desativado</span>' : ''}` },
        { key: 'email', label: 'E-mail', tipo: 'texto', get: (p) => p.email || '' },
        { key: 'papel', label: 'Papel', tipo: 'selecao', get: (p) => labelPapel(p.papel),
          render: (p) => podeGer(p)
            ? `<select class="sel-papel" data-id="${p.id}">${assignaveis.map(([v, l]) => `<option value="${v}" ${p.papel === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`
            : esc(labelPapel(p.papel)) },
        { key: 'dept', label: 'Departamento', tipo: 'selecao', get: (p) => deptNome(p.departamento_id) || '—' },
        { key: 'status', label: 'Status', tipo: 'selecao', align: 'center', get: (p) => (p.ativo === false ? 'Desativado' : 'Ativo') },
        { key: 'acoes', label: 'Ações', tipo: 'texto', align: 'center', render: (p) => podeGer(p)
            ? `<button class="btn btn-outline btn-sm" data-perm="${p.id}" title="Permissões">⚙</button> <button class="btn btn-outline btn-sm" data-senha="${p.id}" title="Trocar senha">🔑</button> <button class="btn btn-ghost btn-sm" data-toggle-ativo="${p.id}" data-ativo="${p.ativo === false ? 0 : 1}">${p.ativo === false ? 'Ativar' : 'Desativar'}</button>`
            : '<span class="muted">—</span>' },
      ],
    });

    const gradeU = document.getElementById('user-grid');
    gradeU.addEventListener('change', async (e) => {
      const s = e.target.closest('.sel-papel'); if (!s) return;
      try {
        const { error } = await Auth.client().from('perfis').update({ papel: s.value }).eq('id', s.dataset.id);
        if (error) throw error;
        toast('Papel atualizado');
      } catch (e2) { toast('Erro ao atualizar (sem permissão?)'); }
    });
    gradeU.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.perm) {
        const p = perfis.find((x) => x.id === b.dataset.perm);
        if (p) editarPermissoes(p, departamentos, optsDept, osCtx);
      } else if (b.dataset.senha) {
        const p = perfis.find((x) => x.id === b.dataset.senha);
        if (!p) return;
        const nova = await pedirTexto('Defina a nova senha para ' + (p.nome || p.email) + ' (mín. 6 caracteres):', { titulo: '🔑 Trocar senha', placeholder: 'Nova senha' });
        if (!nova) return;
        if (nova.length < 6) return toast('A senha deve ter ao menos 6 caracteres');
        const t0 = b.textContent; b.disabled = true; b.textContent = '...';
        try {
          const { data, error } = await Auth.client().functions.invoke('admin-usuarios', { body: { acao: 'senha', id: p.id, senha: nova } });
          let msg = null;
          if (error) { msg = error.message; try { const ctx = await error.context.json(); if (ctx && ctx.error) msg = ctx.error; } catch (e3) {} }
          if (data && data.error) msg = data.error;
          if (msg) throw new Error(msg);
          toast('Senha alterada ✓');
        } catch (e4) { toast('Erro: ' + ((e4 && e4.message) || 'falha ao trocar senha')); }
        b.disabled = false; b.textContent = t0;
      } else if (b.dataset.toggleAtivo) {
        const estavaAtivo = b.dataset.ativo === '1';
        if (!(await confirmar((estavaAtivo ? 'Desativar' : 'Ativar') + ' este usuário?', { titulo: estavaAtivo ? 'Desativar usuário' : 'Ativar usuário', okLabel: estavaAtivo ? 'Desativar' : 'Ativar', perigo: estavaAtivo }))) return;
        try {
          const { error } = await Auth.client().from('perfis').update({ ativo: !estavaAtivo }).eq('id', b.dataset.toggleAtivo);
          if (error) throw error;
          toast('Usuário ' + (estavaAtivo ? 'desativado' : 'ativado'));
          telaUsuarios(opts);
        } catch (e5) { toast('Erro ao atualizar'); }
      }
    });
  }

  // Editor de permissões + departamento de um usuário.
  function editarPermissoes(p, departamentos, optsDept, osCtx) {
    const rotulos = {
      criar_vistorias: 'Criar / editar vistorias',
      ver_departamento: 'Ver vistorias do departamento',
      ver_todos: 'Ver vistorias de todos',
      gestor_departamento: 'Gestor do departamento (criar usuários do próprio departamento)',
      gerenciar_usuarios: 'Gerenciar usuários e departamentos (todos)',
      gerenciar_locais: 'Gerenciar locais',
      finalizar_exportar: 'Finalizar, gerar PDF e exportar',
      abrir_os: 'Abrir ordens de serviço (OS)',
      executar_os: 'Executar as OS atribuídas a mim',
      gerir_os: 'Gerir OS (painel, classificar, atribuir, fechar e reabrir)',
      aprovar: 'Aprovar vistorias (documento oficial)',
      demandar_corretiva: 'Demandar corretiva (direcionar a um departamento)',
    };
    // As permissões de OS só existem nas empresas de imóvel (VRI).
    const acoesVisiveis = Auth.ACOES.filter((a) => !a.endsWith('_os') || modoImovel());
    // valor atual: explícito do usuário; senão o padrão do papel
    const padrao = Auth.permsPadrao({ papel: p.papel, plataforma: p.plataforma });
    const atualPerms = {};
    Auth.ACOES.forEach((a) => {
      atualPerms[a] = p.permissoes && Object.prototype.hasOwnProperty.call(p.permissoes, a) ? !!p.permissoes[a] : !!padrao[a];
    });
    const back = _abrirModal(`
      <h3 class="modal-titulo">Permissões · ${esc(p.nome || p.email || '')}</h3>
      <label class="field"><span>Departamento</span>
        <select id="pm-dept">${optsDept(p.departamento_id || '')}</select>
      </label>
      <span class="field-label">O que este usuário pode fazer</span>
      <div class="perm-lista">
        ${acoesVisiveis.map(
          (a) => `<label class="perm-item"><span>${rotulos[a]}</span>
            <input type="checkbox" data-acao="${a}" ${atualPerms[a] ? 'checked' : ''}></label>`
        ).join('')}
      </div>
      <p class="login-erro" id="pm-erro"></p>
      <div class="modal-acoes">
        <button class="btn btn-ghost" data-m="cancel">Cancelar</button>
        <button class="btn btn-primary" data-m="ok">Salvar</button>
      </div>`);
    back.querySelector('[data-m="cancel"]').onclick = () => _fecharModal(back);
    back.querySelector('[data-m="ok"]').onclick = async () => {
      // Parte do que já está gravado: permissões que não aparecem nesta tela
      // (ex.: as de OS, fora da VRI) não são apagadas ao salvar.
      const permissoes = { ...(p.permissoes || {}) };
      back.querySelectorAll('[data-acao]').forEach((c) => (permissoes[c.dataset.acao] = c.checked));
      const departamento_id = back.querySelector('#pm-dept').value || null;
      const btn = back.querySelector('[data-m="ok"]');
      btn.disabled = true;
      try {
        const { error } = await Auth.client()
          .from('perfis')
          .update({ permissoes, departamento_id })
          .eq('id', p.id);
        if (error) throw error;
        _fecharModal(back);
        toast('Permissões salvas');
        telaUsuarios(osCtx ? { osCtx: true } : undefined);
      } catch (e) {
        btn.disabled = false;
        back.querySelector('#pm-erro').textContent = 'Erro ao salvar (sem permissão?).';
      }
    };
  }

  /* --------------------- ADMIN: DEPARTAMENTOS ------------------------- */
  async function telaDepartamentos(opts) {
    const osCtx = !!(opts && opts.osCtx);
    const emp = Auth.ehPlataforma() ? empresaAtiva : null;
    const empId = escopoEmpresaId() || (Auth.atual() && Auth.atual().empresaId) || null;
    root().innerHTML = `${barra(emp ? 'Departamentos · ' + emp.nome : 'Departamentos', osCtx ? '/os/usuarios' : '/usuarios')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    let deptos = [];
    let perfis = [];
    try {
      let qd = Auth.client().from('departamentos').select('*').order('nome');
      if (escopoEmpresaId()) qd = qd.eq('empresa_id', escopoEmpresaId());
      const { data, error } = await qd;
      if (error) throw error;
      deptos = data || [];
      let qp = Auth.client().from('perfis').select('departamento_id');
      if (escopoEmpresaId()) qp = qp.eq('empresa_id', escopoEmpresaId());
      const { data: pp } = await qp;
      perfis = pp || [];
    } catch (e) {
      root().querySelector('main').innerHTML = '<p class="muted center">Erro ao carregar departamentos.</p>';
      return;
    }
    const conta = (id) => perfis.filter((p) => p.departamento_id === id).length;
    const linhas = deptos
      .map(
        (d) => `
      <div class="card user-row">
        <div class="ur-info"><b>🏢 ${esc(d.nome)}</b><div class="muted">${conta(d.id)} usuário(s)</div></div>
        <div class="ur-acoes">
          <button class="btn btn-primary btn-sm" data-abrir="${d.id}">Abrir ›</button>
          <button class="btn btn-ghost btn-sm" data-ren="${d.id}">Renomear</button>
          <button class="btn btn-danger-ghost btn-sm" data-del="${d.id}">Excluir</button>
        </div>
      </div>`
      )
      .join('');
    root().querySelector('main').innerHTML = `
      <p class="muted">Cadastre os departamentos da empresa (ex.: Elétrica, Civil, Incêndio). Depois, em <b>Usuários → ⚙ Permissões</b>, vincule cada usuário ao seu departamento.</p>
      <section class="card novo-user">
        <h3>Novo departamento</h3>
        ${campo('nd-nome', 'Nome do departamento', '', 'text', 'Ex.: Elétrica')}
        <button class="btn btn-primary btn-block" id="nd-criar">Criar departamento</button>
        <p class="login-erro" id="nd-erro"></p>
      </section>
      <h3 class="section-title">Departamentos (${deptos.length})</h3>
      ${linhas || '<p class="muted center">Nenhum departamento ainda.</p>'}`;

    document.getElementById('nd-criar').onclick = async () => {
      const nome = document.getElementById('nd-nome').value.trim();
      const erro = document.getElementById('nd-erro');
      erro.textContent = '';
      if (!nome) return (erro.textContent = 'Informe o nome do departamento.');
      if (!empId) return (erro.textContent = 'Empresa não identificada.');
      const btn = document.getElementById('nd-criar');
      btn.disabled = true;
      try {
        const { error } = await Auth.client().from('departamentos').insert({ nome, empresa_id: empId });
        if (error) throw error;
        toast('Departamento criado');
        telaDepartamentos();
      } catch (e) {
        btn.disabled = false;
        erro.textContent = 'Erro ao criar (sem permissão?).';
      }
    };
    root().querySelectorAll('[data-abrir]').forEach((b) => {
      b.onclick = () => nav('/departamento/' + b.dataset.abrir);
    });
    root().querySelectorAll('[data-ren]').forEach((b) => {
      b.onclick = async () => {
        const d = deptos.find((x) => x.id === b.dataset.ren);
        const nome = await pedirTexto('Novo nome do departamento:', { titulo: 'Renomear', valor: d ? d.nome : '' });
        if (!nome) return;
        try {
          const { error } = await Auth.client().from('departamentos').update({ nome }).eq('id', b.dataset.ren);
          if (error) throw error;
          toast('Renomeado');
          telaDepartamentos();
        } catch (e) {
          toast('Erro ao renomear');
        }
      };
    });
    root().querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        if (conta(b.dataset.del) > 0)
          return toast('Há usuários neste departamento. Reatribua-os antes de excluir.');
        if (!(await confirmar('Excluir este departamento?', { titulo: 'Excluir departamento', okLabel: 'Excluir', perigo: true }))) return;
        try {
          const { error } = await Auth.client().from('departamentos').delete().eq('id', b.dataset.del);
          if (error) throw error;
          toast('Departamento excluído');
          telaDepartamentos();
        } catch (e) {
          toast('Erro ao excluir');
        }
      };
    });
  }

  // Detalhe do departamento: usuários dentro, mover para dentro/fora e criar aqui.
  async function telaDepartamento(id) {
    root().innerHTML = `${barra('Departamento', '/departamentos')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    let dept = null;
    let perfis = [];
    try {
      const { data: dd, error: e1 } = await Auth.client().from('departamentos').select('*').eq('id', id).single();
      if (e1) throw e1;
      dept = dd;
      let qp = Auth.client().from('perfis').select('*').order('nome');
      if (escopoEmpresaId()) qp = qp.eq('empresa_id', escopoEmpresaId());
      const { data: pp, error: e2 } = await qp;
      if (e2) throw e2;
      perfis = pp || [];
    } catch (e) {
      root().querySelector('main').innerHTML = '<p class="muted center">Erro ao carregar o departamento.</p>';
      return;
    }
    if (!dept) { toast('Departamento não encontrado'); return nav('/departamentos'); }

    const NIVEL = { vistoriador: 1, admin: 2, dev: 3 };
    const labelPapel = (v) => (v === 'dev' ? 'Desenvolvedor' : v === 'admin' ? 'Administrador' : 'Vistoriador');
    const meu = Auth.atual() || {};
    const souDev = meu.papel === 'dev' || meu.plataforma;
    const meuNivel = meu.plataforma ? 9 : NIVEL[meu.papel] || 1;
    // dev/plataforma cria qualquer papel; admin e gestor criam vistoriadores.
    const assignaveis = [['vistoriador', 'Vistoriador'], ['admin', 'Administrador'], ['dev', 'Desenvolvedor']]
      .filter(([v]) => souDev || v === 'vistoriador');

    const gerencia = Auth.pode('gerenciar_usuarios'); // gestão total (mover/remover)
    const dentro = perfis.filter((p) => p.departamento_id === id);
    const fora = perfis.filter((p) => p.departamento_id !== id);

    const rowDentro = (p) => `
      <div class="card user-row">
        <div class="ur-info"><b>${esc(p.nome || p.email || '')}</b><div class="muted">${esc(p.email || '')} · ${labelPapel(p.papel)}</div></div>
        ${gerencia ? `<div class="ur-acoes"><button class="btn btn-ghost btn-sm" data-remover="${p.id}">Remover</button></div>` : ''}
      </div>`;
    const rowFora = (p) => `
      <div class="card user-row">
        <div class="ur-info"><b>${esc(p.nome || p.email || '')}</b><div class="muted">${esc(p.email || '')} · ${labelPapel(p.papel)}${p.departamento_id ? ' · já em outro depto' : ''}</div></div>
        <div class="ur-acoes"><button class="btn btn-primary btn-sm" data-mover="${p.id}">Mover para cá</button></div>
      </div>`;

    root().querySelector('main').innerHTML = `
      <h2 class="section-title" style="margin-top:6px">🏢 ${esc(dept.nome)}</h2>

      <section class="card novo-user">
        <h3>Criar usuário neste departamento</h3>
        ${campo('du-nome', 'Nome', '', 'text', 'Ex.: João da Silva')}
        ${campo('du-email', 'E-mail', '', 'email', 'joao@empresa.com')}
        ${campo('du-senha', 'Senha', '', 'text', 'mínimo 6 caracteres')}
        <label class="field"><span>Papel</span>
          <select id="du-papel">${assignaveis.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
        </label>
        <button class="btn btn-primary btn-block" id="du-criar">Criar aqui</button>
        <p class="login-erro" id="du-erro"></p>
      </section>

      <h3 class="section-title">Usuários no departamento (${dentro.length})</h3>
      ${dentro.map(rowDentro).join('') || '<p class="muted center">Nenhum usuário aqui ainda.</p>'}

      ${gerencia ? `<h3 class="section-title">Mover para este departamento</h3>
      ${fora.length ? fora.map(rowFora).join('') : '<p class="muted center">Todos os usuários já estão neste departamento.</p>'}` : ''}`;

    // criar aqui
    document.getElementById('du-criar').onclick = async () => {
      const nome = document.getElementById('du-nome').value.trim();
      const email = document.getElementById('du-email').value.trim();
      const senha = document.getElementById('du-senha').value;
      const papel = document.getElementById('du-papel').value;
      const erro = document.getElementById('du-erro');
      erro.textContent = '';
      if (!nome || !email || senha.length < 6)
        return (erro.textContent = 'Preencha nome, e-mail e senha (mín. 6 caracteres).');
      const btn = document.getElementById('du-criar');
      btn.disabled = true;
      btn.textContent = 'Criando...';
      try {
        await criarUsuario(nome, email, senha, papel, escopoEmpresaId(), id);
        toast('Usuário criado no departamento');
        telaDepartamento(id);
      } catch (e) {
        const m = (e && e.message) || '';
        erro.textContent = /registered|already|exists/i.test(m) ? 'Este e-mail já está cadastrado.' : 'Erro: ' + m;
        btn.disabled = false;
        btn.textContent = 'Criar aqui';
      }
    };

    const mover = async (userId, destino) => {
      try {
        const { error } = await Auth.client().from('perfis').update({ departamento_id: destino }).eq('id', userId);
        if (error) throw error;
        toast(destino ? 'Usuário movido para cá' : 'Usuário removido do departamento');
        telaDepartamento(id);
      } catch (e) {
        toast('Erro ao mover (sem permissão?)');
      }
    };
    root().querySelectorAll('[data-mover]').forEach((b) => (b.onclick = () => mover(b.dataset.mover, id)));
    root().querySelectorAll('[data-remover]').forEach((b) => (b.onclick = () => mover(b.dataset.remover, null)));
  }

  /* --------------------- PLATAFORMA: EMPRESAS -------------------------- */
  async function criarEmpresa(nomeEmpresa, nome, email, senha) {
    const { data, error } = await Auth.client().functions.invoke('admin-usuarios', {
      body: { acao: 'criar_empresa', nomeEmpresa, nome, email, senha },
    });
    if (error) {
      let msg = error.message || 'Falha ao criar empresa';
      try { const ctx = await error.context.json(); if (ctx && ctx.error) msg = ctx.error; } catch (e) {}
      throw new Error(msg);
    }
    if (data && data.error) throw new Error(data.error);
    return data;
  }

  async function telaEmpresas() {
    root().innerHTML = `${barra('Plataforma · Minhas empresas', '/')}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    let empresas = [];
    try {
      const { data, error } = await Auth.client().from('empresas').select('*').order('nome');
      if (error) throw error;
      empresas = data || [];
    } catch (e) {
      root().querySelector('main').innerHTML = '<p class="muted center">Erro ao carregar empresas.</p>';
      return;
    }
    const cards = empresas
      .map((e) => {
        const iniciais = (e.nome || '?').trim().slice(0, 2).toUpperCase();
        const logo = e.logo
          ? `<img src="${esc(e.logo)}" class="emp-logo" alt="">`
          : `<div class="emp-logo emp-logo-ph">${esc(iniciais)}</div>`;
        const ativa = empresaAtiva && empresaAtiva.id === e.id;
        return `
      <div class="card emp-card${ativa ? ' emp-card-ativa' : ''}">
        ${logo}
        <div class="emp-info">
          <b>${esc(e.nome)}</b>
          <div class="muted">criada em ${fmtData((e.criado_em || '').slice(0, 10))}</div>
        </div>
        <div class="emp-acoes">
          <button class="btn btn-primary btn-sm" data-entrar="${e.id}">Entrar ›</button>
          <button class="btn btn-ghost btn-sm" data-logo="${e.id}">${e.logo ? 'Trocar logo' : 'Inserir logo'}</button>
          <input type="file" accept="image/*" class="emp-file" data-file="${e.id}" hidden>
        </div>
      </div>`;
      })
      .join('');
    root().querySelector('main').innerHTML = `
      <p class="muted">Cada empresa é isolada (usuários, locais e vistorias próprios), no mesmo sistema. Insira a logo de cada uma e toque em <b>Entrar</b> para gerenciar as vistorias e os usuários daquela empresa.</p>
      <h3 class="section-title">Empresas (${empresas.length})</h3>
      <div class="emp-grid">${cards || '<p class="muted center">Nenhuma empresa ainda.</p>'}</div>
      <section class="card novo-user" style="margin-top:18px">
        <h3>Nova empresa</h3>
        ${campo('ne-empresa', 'Nome da empresa', '', 'text', 'Ex.: Transportadora XYZ')}
        <p class="muted" style="margin:4px 0 10px">Dono da empresa (primeiro acesso):</p>
        ${campo('ne-nome', 'Nome do dono', '', 'text', 'Ex.: Maria Souza')}
        ${campo('ne-email', 'E-mail', '', 'email', 'maria@xyz.com')}
        ${campo('ne-senha', 'Senha', '', 'text', 'mínimo 6 caracteres')}
        <label class="field"><span>Logo da empresa (aparece no relatório)</span>
          <input type="file" id="ne-logo" accept="image/*">
        </label>
        <button class="btn btn-primary btn-block" id="ne-criar">Criar empresa</button>
        <p class="login-erro" id="ne-erro"></p>
      </section>`;

    // Entrar na empresa (define o contexto ativo e abre o workspace dela)
    root().querySelectorAll('[data-entrar]').forEach((b) => {
      b.onclick = () => {
        const emp = empresas.find((x) => x.id === b.dataset.entrar);
        if (!emp) return;
        entrarEmpresa(emp);
        nav('/todas');
      };
    });
    // Inserir/trocar logo
    root().querySelectorAll('[data-logo]').forEach((b) => {
      b.onclick = () => {
        const inp = root().querySelector('.emp-file[data-file="' + b.dataset.logo + '"]');
        if (inp) inp.click();
      };
    });
    root().querySelectorAll('.emp-file').forEach((inp) => {
      inp.onchange = async () => {
        const f = inp.files && inp.files[0];
        if (!f) return;
        toast('Enviando logo...');
        try {
          const dataURL = await ImageUtil.comprimir(f, 400, 0.85);
          const { error } = await Auth.client()
            .from('empresas')
            .update({ logo: dataURL })
            .eq('id', inp.dataset.file);
          if (error) throw error;
          if (empresaAtiva && empresaAtiva.id === inp.dataset.file)
            entrarEmpresa({ ...empresaAtiva, logo: dataURL });
          toast('Logo atualizada');
          telaEmpresas();
        } catch (e) {
          toast('Erro ao salvar a logo');
        }
      };
    });

    document.getElementById('ne-criar').onclick = async () => {
      const nomeEmpresa = document.getElementById('ne-empresa').value.trim();
      const nome = document.getElementById('ne-nome').value.trim();
      const email = document.getElementById('ne-email').value.trim();
      const senha = document.getElementById('ne-senha').value;
      const erro = document.getElementById('ne-erro');
      erro.textContent = '';
      if (!nomeEmpresa || !nome || !email || senha.length < 6)
        return (erro.textContent = 'Preencha empresa, nome, e-mail e senha (mín. 6).');
      const btn = document.getElementById('ne-criar');
      const logoFile = document.getElementById('ne-logo').files[0];
      btn.disabled = true;
      btn.textContent = 'Criando...';
      try {
        const res = await criarEmpresa(nomeEmpresa, nome, email, senha);
        // envia a logo escolhida (aparece no relatório e no painel)
        if (logoFile && res && res.empresa_id) {
          try {
            const dataURL = await ImageUtil.comprimir(logoFile, 500, 0.85);
            await Auth.client().from('empresas').update({ logo: dataURL }).eq('id', res.empresa_id);
          } catch (e) {}
        }
        toast('Empresa criada');
        telaEmpresas();
      } catch (e) {
        const m = (e && e.message) || '';
        erro.textContent = /registered|already|exists/i.test(m) ? 'Este e-mail já está cadastrado.' : 'Erro: ' + m;
        btn.disabled = false;
        btn.textContent = 'Criar empresa';
      }
    };
  }

  /* --------------------------- CONFIGURAÇÕES --------------------------- */
  async function telaConfig() {
    const u = Auth.atual() || {};
    const papelLabel =
      u.papel === 'dev' ? 'Desenvolvedor' : u.papel === 'admin' ? 'Administrador' : 'Vistoriador';
    const locais = await ensureLocais();
    let localPadrao = '';
    try { localPadrao = localStorage.getItem('vs_local_padrao') || ''; } catch (e) {}
    root().innerHTML = `
      ${barra('Configurações', '/')}
      <main class="container">
        <section class="card">
          <h3>Meu perfil</h3>
          ${campo('cfg-nome', 'Nome', u.nome)}
          <label class="field"><span>E-mail</span><input value="${esc(u.email || '')}" disabled></label>
          <label class="field"><span>Papel</span><input value="${papelLabel}" disabled></label>
          <button class="btn btn-primary btn-block" id="cfg-salvar-perfil">Salvar perfil</button>
        </section>

        <section class="card">
          <h3>Trocar senha</h3>
          ${campo('cfg-senha', 'Nova senha', '', 'text', 'mínimo 6 caracteres')}
          <button class="btn btn-ghost btn-block" id="cfg-salvar-senha">Alterar senha</button>
        </section>

        <section class="card">
          <h3>Preferências</h3>
          <label class="field"><span>Local padrão (pré-selecionado em nova vistoria)</span>
            <select id="cfg-local">
              <option value="">— nenhum —</option>
              ${locais
                .map((l) => `<option value="${l.id}" ${l.id === localPadrao ? 'selected' : ''}>${esc(l.nome)}</option>`)
                .join('')}
            </select>
          </label>
          <button class="btn btn-ghost btn-block" id="cfg-salvar-pref">Salvar preferências</button>
        </section>

        <section class="card">
          <h3>Aplicativo</h3>
          <p class="muted">Versão ${esc(APP_VERSION)} · ${Sync.temPendentes() ? Sync.temPendentes() + ' vistoria(s) aguardando envio' : 'tudo sincronizado'}</p>
          <button class="btn btn-danger-ghost btn-block" id="cfg-sair">Sair da conta</button>
        </section>
      </main>`;
    bindBack();

    document.getElementById('cfg-salvar-perfil').onclick = async () => {
      const nome = document.getElementById('cfg-nome').value.trim();
      if (!nome) return toast('Informe o nome');
      try {
        await Auth.client().from('perfis').update({ nome }).eq('id', u.id);
        await Auth.client().auth.updateUser({ data: { nome } });
        u.nome = nome;
        try { localStorage.setItem('vs_perfil_' + u.id, JSON.stringify({ nome, papel: u.papel })); } catch (e) {}
        toast('Perfil salvo');
      } catch (e) {
        toast('Erro ao salvar (verifique a conexão)');
      }
    };
    document.getElementById('cfg-salvar-senha').onclick = async () => {
      const senha = document.getElementById('cfg-senha').value;
      if (senha.length < 6) return toast('A senha precisa de ao menos 6 caracteres');
      try {
        const { error } = await Auth.client().auth.updateUser({ password: senha });
        if (error) throw error;
        document.getElementById('cfg-senha').value = '';
        toast('Senha alterada');
      } catch (e) {
        toast('Erro ao alterar senha');
      }
    };
    document.getElementById('cfg-salvar-pref').onclick = () => {
      const val = document.getElementById('cfg-local').value;
      try { localStorage.setItem('vs_local_padrao', val); } catch (e) {}
      toast('Preferências salvas');
    };
    document.getElementById('cfg-sair').onclick = async () => {
      if (!(await confirmar('Deseja sair da sua conta?', { titulo: 'Sair', okLabel: 'Sair', perigo: true }))) return;
      await Auth.sair();
      location.hash = '';
      telaLogin();
    };
  }

  /* ------------------------------- PDF ---------------------------------- */
  // Logo/nome da empresa para marcar o relatório (VRI usa a própria; senão VS).
  function brandingEmpresa() {
    if (Auth.ehPlataforma() && empresaAtiva) return { empresaLogo: empresaAtiva.logo || null, empresaNome: empresaAtiva.nome || null };
    const u = Auth.atual() || {};
    return { empresaLogo: u.empresaLogo || null, empresaNome: u.empresaNome || null };
  }

  async function gerarPDF() {
    toast('Gerando PDF...');
    try {
      // Se não preencheram as considerações, gera o resumo automático das não conformidades.
      const vpdf = { ...atual };
      if (!(vpdf.consideracoesFinais && vpdf.consideracoesFinais.trim())) {
        vpdf.consideracoesFinais = sugerirConsideracoes(atual);
      }
      await PDFLaudo.gerar(vpdf, { numerarItens, estatisticas, ...brandingEmpresa() });
    } catch (e) {
      console.error(e);
      toast('Erro ao gerar PDF: ' + e.message);
    }
  }

  /* --------------------------- EXPORT / IMPORT -------------------------- */
  // Exporta o CRONOGRAMA DE CORRETIVAS no modelo VSA (Excel).
  // Uma linha por não conformidade (Descrição + Categoria=risco); Início/Fim/
  // Dias/Cliente ficam em branco para preencher. Agrupado por sistema (Marco).
  // Gera uma tabela HTML que o Excel abre mantendo cores/colunas (offline).
  function exportarExcel(v) {
    const tipoInfo =
      typeof TIPOS_VISTORIA !== 'undefined' ? TIPOS_VISTORIA.find((t) => t.v === v.tipoVistoria) : null;
    const tipoCurto = ((tipoInfo && tipoInfo.label) || 'Anual').replace(/^Vistoria\s+/i, '').toUpperCase();
    const catRisco = { Minimo: 'Baixo risco', Medio: 'Médio risco', Critico: 'Alto risco' };
    const dataIni = v.periodoInicio ? fmtData(v.periodoInicio) : v.mesAnoRef || '';
    const ordem = typeof ORDEM_SISTEMAS !== 'undefined' ? ORDEM_SISTEMAS : Object.keys(SISTEMAS);

    const cel = (txt, st) => `<td style="border:1px solid #bbb;padding:4px 7px;${st || ''}">${esc(txt == null ? '' : txt)}</td>`;
    const corpo = [];
    ordem.forEach((s) => {
      const itensNC = (v.itens || []).filter((it) => it.sistema === s && it.situacao !== 'Conforme');
      if (!itensNC.length) return;
      const marcoSt = 'background:#7f7f7f;color:#fff;font-weight:bold';
      corpo.push(
        `<tr>${cel((SISTEMAS[s] && SISTEMAS[s].label) || s, marcoSt)}${cel('Marco', marcoSt)}${cel('', marcoSt)}${cel('', marcoSt)}${cel('', marcoSt)}${cel('', marcoSt)}</tr>`
      );
      itensNC.forEach((it) => {
        const areaSub = it.area && it.subarea ? it.area + ' — ' + it.subarea : it.area || it.subarea || '';
        const grupos = gruposDeItem(it);
        const linhasItem = grupos.length
          ? grupos.map((g) => ({ desc: areaSub + (g.descricao ? ': ' + g.descricao : ''), cat: g.risco ? catRisco[g.risco] : '' }))
          : [{ desc: areaSub + (it.descricao ? ': ' + it.descricao : ''), cat: catRisco[it.grauRisco] || '' }];
        linhasItem.forEach((l) => {
          corpo.push(`<tr>${cel(l.desc)}${cel(l.cat)}${cel('')}${cel('')}${cel('')}${cel('')}</tr>`);
        });
      });
    });

    const head = ['Descrição do marco', 'Categoria', 'Cliente', 'Início', 'Fim', 'Dias']
      .map((h) => `<td style="border:1px solid #333;background:#1a1a1a;color:#fff;font-weight:bold;padding:6px 7px">${h}</td>`)
      .join('');
    const html =
      `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body>` +
      `<table style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11px">` +
      `<tr><td colspan="6" style="font-size:16px;font-weight:bold;background:#f2f2f2;padding:8px">CRONOGRAMA DE CORRETIVAS VISTORIA ${esc(tipoCurto)}</td></tr>` +
      `<tr><td colspan="6" style="font-weight:bold">VS Empreendimentos</td></tr>` +
      `<tr><td colspan="6" style="font-weight:bold">${esc(v.vistoriador || '')}</td></tr>` +
      `<tr><td colspan="6">Cliente: ${esc(v.cliente || '')} &nbsp;·&nbsp; Data de Início do Projeto: ${esc(dataIni)}</td></tr>` +
      `<tr><td colspan="6"></td></tr>` +
      `<tr>${head}</tr>` +
      (corpo.join('') || `<tr>${cel('Nenhuma não conformidade registrada.')}${cel('')}${cel('')}${cel('')}${cel('')}${cel('')}</tr>`) +
      `</table></body></html>`;

    const blob = new Blob(['﻿' + html], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const nome = (v.empreendimento || 'vistoria').replace(/[^\w]+/g, '_').toLowerCase();
    a.href = url;
    a.download = `cronograma_corretivas_${nome}_${(v.mesAnoRef || '').replace('/', '-')}.xls`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Cronograma (Excel) exportado');
  }

  // Histórico: vistorias anteriores do mesmo cliente/empreendimento (nuvem).
  async function telaHistorico() {
    root().innerHTML = `${barra('Histórico', `/v/${atual.id}`)}<main class="container"><p class="muted center">Carregando...</p></main>`;
    bindBack();
    let lista = [];
    try {
      lista = await Sync.listarTodas(escopoEmpresaId());
    } catch (e) {
      root().querySelector('main').innerHTML = '<p class="muted center">Não foi possível carregar (verifique a conexão).</p>';
      return;
    }
    const norm = (s) => (s || '').trim().toLowerCase();
    const cli = norm(atual.cliente);
    const emp = norm(atual.empreendimento);
    const rel = lista
      .filter((x) => x.id !== atual.id && ((cli && norm(x.cliente) === cli) || (emp && norm(x.empreendimento) === emp)))
      .sort((a, b) => (b.atualizado_em || '').localeCompare(a.atualizado_em || ''));
    const quando = (x) =>
      x.periodo_inicio ? fmtData(x.periodo_inicio) : x.mes_ano_ref || (x.atualizado_em || '').slice(0, 10);
    const linhas = rel
      .map(
        (x, i) => `
      <div class="card user-row">
        <div class="ur-info">
          <b>${esc(x.empreendimento || '—')}</b>${i === 0 ? ' <span class="badge badge-ok">mais recente</span>' : ''}
          <div class="muted">${esc(rotuloTipoVist(x.tipo_vistoria))} · ${esc(quando(x))} · ${esc(x.vistoriador_nome || '—')} · ${x.status === 'finalizada' ? 'Finalizada' : 'Em andamento'}</div>
        </div>
        <div class="ur-acoes"><button class="btn btn-ghost btn-sm" data-pdf="${x.id}">📄 PDF</button></div>
      </div>`
      )
      .join('');
    root().querySelector('main').innerHTML = `
      <p class="muted">Vistorias anteriores de <b>${esc(atual.cliente || atual.empreendimento || 'este local')}</b>. A mais recente indica quando foi a última.</p>
      ${rel.length ? linhas : '<p class="muted center">Nenhuma vistoria anterior encontrada.</p>'}`;
    root().querySelectorAll('[data-pdf]').forEach((b) => {
      b.onclick = async () => {
        b.disabled = true;
        await gerarConsolidado([b.dataset.pdf]);
        b.disabled = false;
      };
    });
  }

  function exportarJSON() {
    const blob = new Blob([JSON.stringify(atual, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const nome = (atual.empreendimento || 'vistoria')
      .replace(/[^\w]+/g, '_')
      .toLowerCase();
    a.href = url;
    a.download = `vistoria_${nome}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('JSON exportado');
  }

  async function importarJSON(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const v = JSON.parse(txt);
      if (!v.id) v.id = uid();
      v.subareasCustom = v.subareasCustom || {};
      v.assinaturas = v.assinaturas || { responsavel: null, vistoriador: null };
      v.itens = v.itens || [];
      await DB.salvar(v);
      toast('Vistoria importada');
      nav('/v/' + v.id);
    } catch (err) {
      toast('Arquivo inválido');
    }
    e.target.value = '';
  }

  /* ------------------------------ HELPERS UI ---------------------------- */
  function barra(titulo, back) {
    return `
      <header class="topbar">
        <button class="back-btn" data-back="${back}">‹</button>
        <div class="topbar-title">${esc(titulo)}</div>
        <button class="home-btn" data-home="1" title="Início" aria-label="Início">⌂</button>
      </header>`;
  }

  /* Barra de busca + filtros reutilizável (client-side, sem re-render).
   * `filtros` (opcional): [{ label, valor }] vira chips que casam com
   * data-filtro dos itens. Wire depois com wireBusca(). */
  function barraBusca(id, placeholder, filtros) {
    const chips = (filtros || []).length
      ? `<div class="busca-chips" id="${id}-chips">
           <button type="button" class="chip-f sel" data-f="">Todos</button>
           ${filtros.map((f) => `<button type="button" class="chip-f" data-f="${esc(f.valor)}">${esc(f.label)}</button>`).join('')}
         </div>`
      : '';
    return `<div class="busca-wrap">
      <input type="search" class="busca-input" id="${id}" placeholder="${esc(placeholder || 'Buscar...')}" autocomplete="off">
      ${chips}
      <p class="busca-vazio muted center" id="${id}-vazio" hidden>Nada encontrado.</p>
    </div>`;
  }
  /* Liga a barra de busca aos itens. Cada item precisa de data-busca (texto
   * pesquisável, minúsculo) e, se houver chips, data-filtro. */
  function wireBusca(id, seletorItens, grupoSel) {
    const input = document.getElementById(id);
    if (!input) return;
    const vazio = document.getElementById(id + '-vazio');
    const chipsBox = document.getElementById(id + '-chips');
    let fAtivo = '';
    const aplica = () => {
      const q = (input.value || '').trim().toLowerCase();
      let visiveis = 0;
      root().querySelectorAll(seletorItens).forEach((el) => {
        const txt = (el.getAttribute('data-busca') || '').toLowerCase();
        const fil = el.getAttribute('data-filtro') || '';
        const ok = (!q || txt.includes(q)) && (!fAtivo || fil === fAtivo);
        el.hidden = !ok;
        if (ok) visiveis++;
      });
      // Esconde grupos (ex.: cliente em "Todas") que ficaram sem itens visíveis.
      if (grupoSel) root().querySelectorAll(grupoSel).forEach((g) => {
        g.hidden = ![...g.querySelectorAll(seletorItens)].some((el) => !el.hidden);
      });
      if (vazio) vazio.hidden = visiveis !== 0;
    };
    input.oninput = aplica;
    if (chipsBox) chipsBox.querySelectorAll('.chip-f').forEach((c) => {
      c.onclick = () => {
        chipsBox.querySelectorAll('.chip-f').forEach((x) => x.classList.remove('sel'));
        c.classList.add('sel');
        fAtivo = c.getAttribute('data-f') || '';
        aplica();
      };
    });
  }

  function bindGo() {
    root()
      .querySelectorAll('[data-go]')
      .forEach((el) => (el.onclick = () => nav(el.dataset.go)));
  }
  function bindBack() {
    // Reunião 29/09: o "voltar" (‹) vai SEMPRE para a tela-pai (data-back),
    // de forma determinística — antes usava a pilha de histórico e às vezes
    // "voltava tudo" ou exigia clicar duas vezes (ex.: novo ambiente).
    root()
      .querySelectorAll('[data-back]')
      .forEach((el) => (el.onclick = (ev) => { ev.preventDefault(); nav(el.dataset.back || '/'); }));
    // Botão Home (⌂): volta direto para a tela inicial.
    root()
      .querySelectorAll('[data-home]')
      .forEach((el) => (el.onclick = (ev) => { ev.preventDefault(); nav('/'); }));
  }

  /* --------------------- SERVICE WORKER / AUTO-UPDATE ------------------- */
  function registrarSW() {
    if (!('serviceWorker' in navigator)) return;
    let recarregando = false;
    // Quando um novo service worker assume o controle, recarrega uma vez para
    // que o app passe a rodar a versão mais recente automaticamente.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (recarregando) return;
      recarregando = true;
      window.location.reload();
    });
    navigator.serviceWorker
      .register('sw.js')
      .then((reg) => {
        reg.update();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update();
        });
      })
      .catch(() => {});
  }

  /* --------------------- CONVITE DE INSTALAÇÃO (PWA) ------------------- */
  let promptInstalar = null;

  function ehStandalone() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  }
  function ehIOS() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent);
  }

  function mostrarBannerInstalar(tipo) {
    if (ehStandalone()) return;
    if (document.getElementById('install-banner')) return;
    try { if (sessionStorage.getItem('vs_install_dismiss')) return; } catch (e) {}
    const bar = document.createElement('div');
    bar.id = 'install-banner';
    bar.className = 'install-banner';
    bar.innerHTML =
      tipo === 'ios'
        ? `<div class="ib-txt">📲 Instale o app: toque em <b>Compartilhar</b> e depois em <b>"Adicionar à Tela de Início"</b>.</div>
           <button class="ib-x" id="ib-x" aria-label="Fechar">✕</button>`
        : `<div class="ib-txt">📲 Instale o aplicativo neste dispositivo para usar como app.</div>
           <div class="ib-acoes"><button class="btn btn-sm" id="ib-inst">Instalar</button>
           <button class="ib-x" id="ib-x" aria-label="Fechar">✕</button></div>`;
    document.body.appendChild(bar);
    const fechar = () => {
      bar.remove();
      try { sessionStorage.setItem('vs_install_dismiss', '1'); } catch (e) {}
    };
    document.getElementById('ib-x').onclick = fechar;
    const inst = document.getElementById('ib-inst');
    if (inst)
      inst.onclick = async () => {
        if (!promptInstalar) return;
        promptInstalar.prompt();
        try { await promptInstalar.userChoice; } catch (e) {}
        promptInstalar = null;
        bar.remove();
      };
  }

  function configurarInstalacao() {
    if (ehStandalone()) return; // já instalado
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      promptInstalar = e;
      mostrarBannerInstalar('prompt');
    });
    window.addEventListener('appinstalled', () => {
      const b = document.getElementById('install-banner');
      if (b) b.remove();
    });
    // iOS/Safari não dispara beforeinstallprompt → mostra instruções.
    if (ehIOS()) mostrarBannerInstalar('ios');
  }

  /* ------------------------------- INIT --------------------------------- */
  async function init() {
    registrarSW();
    configurarInstalacao();
    // Pede armazenamento persistente (reduz risco do navegador apagar dados offline).
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    } catch (e) {}
    // Ao sair (em qualquer aba), volta para o login.
    try {
      Auth.onMudanca((ev) => {
        if (ev === 'SIGNED_OUT') {
          location.hash = '';
          telaLogin();
        }
      });
    } catch (e) {}
    await Auth.carregarSessao();
    await carregarEmpresaAtiva();
    window.addEventListener('hashchange', (e) => {
      // Guarda a tela que estamos deixando, para o botão "voltar" (‹).
      try {
        const antigo = new URL(e.oldURL).hash.replace(/^#/, '') || '/';
        registrarHistoria(antigo);
      } catch (_) {}
      router();
    });
    ensureLocais();
    registrarAutoSalvar();
    registrarFotoAmpliar();
    router();
    // Reenvia vistorias pendentes (feitas offline) quando houver conexão.
    if (Auth.atual()) {
      const retomar = async () => {
        try {
          await Sync.sincronizarPendentes();
        } catch (e) {}
        atualizarBannerSync();
      };
      retomar();
      window.addEventListener('online', retomar);
      // reenvio automático periódico enquanto houver pendências
      setInterval(() => {
        if (navigator.onLine && Auth.atual() && Sync.temPendentes()) retomar();
      }, 60000);
    }
  }

  // Atualiza o aviso de sincronização na tela inicial (se estiver visível).
  function atualizarBannerSync() {
    const el = document.getElementById('sync-banner');
    if (!el) return;
    const n = Sync.temPendentes();
    if (!n) {
      el.remove();
      return;
    }
    const cnt = el.querySelector('.sb-count');
    if (cnt) cnt.textContent = n;
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', App.init);
