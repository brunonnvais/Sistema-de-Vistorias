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

  function cachePapel(id, nome, papel) {
    try {
      localStorage.setItem('vs_perfil_' + id, JSON.stringify({ nome, papel }));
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
    try {
      const { data, error } = await client()
        .from('perfis')
        .select('nome,papel')
        .eq('id', user.id)
        .single();
      if (!error && data) {
        papel = data.papel || papel;
        nome = data.nome || nome;
        cachePapel(user.id, nome, papel);
      } else {
        const c = lerCache(user.id);
        if (c) { papel = c.papel || papel; nome = c.nome || nome; }
      }
    } catch (e) {
      const c = lerCache(user.id);
      if (c) { papel = c.papel || papel; nome = c.nome || nome; }
    }
    usuario = { id: user.id, email: user.email, nome, papel };
    return usuario;
  }

  // Restaura a sessão (offline-friendly). Retorna o usuário ou null.
  async function carregarSessao() {
    try {
      const { data } = await client().auth.getSession();
      if (!data || !data.session) { usuario = null; return null; }
      return await carregarPerfil(data.session.user);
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
    return carregarPerfil(data.user);
  }

  async function sair() {
    try { await client().auth.signOut(); } catch (e) {}
    usuario = null;
  }

  function atual() { return usuario; }
  function ehAdmin() { return usuario && (usuario.papel === 'admin' || usuario.papel === 'dev'); }
  function onMudanca(cb) { client().auth.onAuthStateChange((ev) => cb(ev)); }

  return { client, carregarSessao, entrar, sair, atual, ehAdmin, onMudanca };
})();
