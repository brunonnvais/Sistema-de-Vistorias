/* =========================================================================
 * auth.js — Autenticação via Supabase (login por e-mail/senha) e papel do
 * usuário (vistoriador / admin / dev). A sessão é persistida localmente, então
 * depois do 1º login o app continua logado mesmo offline.
 * ========================================================================= */
const Auth = (() => {
  let sb = null;
  let usuario = null; // { id, email, nome, papel }

  function client() {
    if (!sb) {
      sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      });
    }
    return sb;
  }

  function cachePapel(id, obj) {
    try {
      localStorage.setItem('vs_perfil_' + id, JSON.stringify(obj));
    } catch (e) {}
  }
  function lerCache(id) {
    try {
      return JSON.parse(localStorage.getItem('vs_perfil_' + id) || 'null');
    } catch (e) {
      return null;
    }
  }

  async function carregarPerfil(user) {
    let papel = 'vistoriador';
    let nome = user.email;
    let ativo = true;
    let empresaId = null;
    let plataforma = false;
    let departamentoId = null;
    let permissoes = null;
    let empresaNome = null;
    let empresaLogo = null;
    let empresaModo = 'predial';
    try {
      const { data, error } = await client()
        .from('perfis')
        .select('nome,papel,ativo,empresa_id,plataforma,departamento_id,permissoes,empresas(nome,logo,modo)')
        .eq('id', user.id)
        .single();
      if (!error && data) {
        papel = data.papel || papel;
        nome = data.nome || nome;
        ativo = data.ativo !== false;
        empresaId = data.empresa_id || null;
        plataforma = !!data.plataforma;
        departamentoId = data.departamento_id || null;
        permissoes = data.permissoes || null;
        empresaNome = (data.empresas && data.empresas.nome) || null;
        empresaLogo = (data.empresas && data.empresas.logo) || null;
        empresaModo = (data.empresas && data.empresas.modo) || 'predial';
        cachePapel(user.id, { nome, papel, ativo, empresaId, plataforma, departamentoId, permissoes, empresaNome, empresaLogo, empresaModo });
      } else {
        const c = lerCache(user.id);
        if (c) { papel = c.papel || papel; nome = c.nome || nome; ativo = c.ativo !== false; empresaId = c.empresaId || null; plataforma = !!c.plataforma; departamentoId = c.departamentoId || null; permissoes = c.permissoes || null; empresaNome = c.empresaNome || null; empresaLogo = c.empresaLogo || null; empresaModo = c.empresaModo || 'predial'; }
      }
    } catch (e) {
      const c = lerCache(user.id);
      if (c) { papel = c.papel || papel; nome = c.nome || nome; ativo = c.ativo !== false; empresaId = c.empresaId || null; plataforma = !!c.plataforma; departamentoId = c.departamentoId || null; permissoes = c.permissoes || null; empresaNome = c.empresaNome || null; empresaLogo = c.empresaLogo || null; empresaModo = c.empresaModo || 'predial'; }
    }
    usuario = { id: user.id, email: user.email, nome, papel, ativo, empresaId, plataforma, departamentoId, permissoes, empresaNome, empresaLogo, empresaModo };
    return usuario;
  }

  // Permissões padrão por papel (usadas quando o usuário não tem 'permissoes' definidas).
  const ACOES = ['criar_vistorias', 'ver_departamento', 'ver_todos', 'gestor_departamento', 'gerenciar_usuarios', 'gerenciar_locais', 'finalizar_exportar',
    'abrir_os', 'executar_os', 'gerir_os', 'aprovar', 'demandar_corretiva'];
  function permsPadrao(u) {
    const gestor = !!(u && (u.plataforma || u.papel === 'dev' || u.papel === 'admin'));
    return {
      criar_vistorias: true,
      ver_departamento: gestor,
      ver_todos: gestor,
      gestor_departamento: false, // opt-in: cria usuários só do próprio departamento
      gerenciar_usuarios: gestor,
      gerenciar_locais: gestor,
      finalizar_exportar: true,
      // Ordem de Serviço — mesmos padrões de public.pode_os() em supabase/os.sql.
      abrir_os: true,
      executar_os: true,
      gerir_os: gestor,
      // Aprovar vistorias (documento oficial). Padrão: gestores; ajustável por usuário.
      aprovar: gestor,
    };
  }
  // Permissão efetiva: usa o valor explícito do usuário; senão o padrão do papel.
  function pode(acao) {
    if (!usuario) return false;
    if (usuario.plataforma || usuario.papel === 'dev') return true; // dev/plataforma: tudo
    const p = usuario.permissoes;
    if (p && Object.prototype.hasOwnProperty.call(p, acao)) return !!p[acao];
    return !!permsPadrao(usuario)[acao];
  }

  // Restaura a sessão (offline-friendly). Retorna o usuário ou null.
  async function carregarSessao() {
    try {
      const { data } = await client().auth.getSession();
      if (!data || !data.session) { usuario = null; return null; }
      const u = await carregarPerfil(data.session.user);
      if (u && u.ativo === false) { await sair(); return null; }
      return u;
    } catch (e) {
      usuario = null;
      return null;
    }
  }

  async function entrar(email, senha) {
    const { data, error } = await client().auth.signInWithPassword({
      email,
      password: senha,
    });
    if (error) throw error;
    const u = await carregarPerfil(data.user);
    if (u && u.ativo === false) {
      await sair();
      const err = new Error('Conta desativada');
      err.code = 'conta_desativada';
      throw err;
    }
    return u;
  }

  async function sair() {
    try { await client().auth.signOut(); } catch (e) {}
    usuario = null;
  }

  function atual() { return usuario; }
  function ehAdmin() { return usuario && (usuario.papel === 'admin' || usuario.papel === 'dev'); }
  function ehPlataforma() { return !!(usuario && usuario.plataforma); }
  function onMudanca(cb) { client().auth.onAuthStateChange((ev) => cb(ev)); }

  return { client, carregarSessao, entrar, sair, atual, ehAdmin, ehPlataforma, onMudanca, pode, permsPadrao, ACOES };
})();
