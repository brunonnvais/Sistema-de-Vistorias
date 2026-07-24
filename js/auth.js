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
    try {
      const { data, error } = await client()
        .from('perfis')
        .select('nome,papel,ativo,empresa_id,plataforma')
        .eq('id', user.id)
        .single();
      if (!error && data) {
        papel = data.papel || papel;
        nome = data.nome || nome;
        ativo = data.ativo !== false;
        empresaId = data.empresa_id || null;
        plataforma = !!data.plataforma;
        cachePapel(user.id, { nome, papel, ativo, empresaId, plataforma });
      } else {
        const c = lerCache(user.id);
        if (c) { papel = c.papel || papel; nome = c.nome || nome; ativo = c.ativo !== false; empresaId = c.empresaId || null; plataforma = !!c.plataforma; }
      }
    } catch (e) {
      const c = lerCache(user.id);
      if (c) { papel = c.papel || papel; nome = c.nome || nome; ativo = c.ativo !== false; empresaId = c.empresaId || null; plataforma = !!c.plataforma; }
    }
    usuario = { id: user.id, email: user.email, nome, papel, ativo, empresaId, plataforma };
    return usuario;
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

  return { client, carregarSessao, entrar, sair, atual, ehAdmin, ehPlataforma, onMudanca };
})();
