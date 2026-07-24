// =========================================================================
// Edge Function: admin-usuarios
// Gerencia usuários com a service_role (com segurança, no servidor).
// Ações: "criar" (cria já confirmado) e "excluir" (apaga a conta).
// Regras: quem chama precisa estar logado; "excluir" só para papel 'dev';
// "criar" para 'admin' ou 'dev'.
// =========================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    // Cliente com o JWT do chamador, só para descobrir quem é.
    const authHeader = req.headers.get('Authorization') ?? '';
    const asUser = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await asUser.auth.getUser();
    const uid = userData?.user?.id;
    if (!uid) return json({ error: 'Não autenticado' }, 401);

    // Cliente admin (service_role) — verifica papel e executa a ação.
    const admin = createClient(url, serviceKey);
    const { data: perfil } = await admin.from('perfis').select('papel').eq('id', uid).single();
    const papel = perfil?.papel;
    if (papel !== 'dev' && papel !== 'admin') return json({ error: 'Sem permissão' }, 403);

    const body = await req.json().catch(() => ({}));
    const acao = body?.acao;

    if (acao === 'excluir') {
      if (papel !== 'dev') return json({ error: 'Apenas o desenvolvedor pode excluir usuários' }, 403);
      const alvo = body?.id;
      if (!alvo) return json({ error: 'id obrigatório' }, 400);
      if (alvo === uid) return json({ error: 'Você não pode excluir a si mesmo' }, 400);
      // Proteção do topo: não excluir um desenvolvedor pelo app.
      const { data: alvoPerfil } = await admin.from('perfis').select('papel').eq('id', alvo).single();
      if (alvoPerfil?.papel === 'dev') return json({ error: 'Não é permitido excluir um desenvolvedor pelo app' }, 403);
      const { error } = await admin.auth.admin.deleteUser(alvo);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (acao === 'criar') {
      const { email, senha, nome, papel: novoPapel } = body;
      if (!email || !senha) return json({ error: 'email e senha obrigatórios' }, 400);
      // Hierarquia: admin só cria vistoriador; dev cria qualquer papel.
      if (papel === 'admin' && (novoPapel || 'vistoriador') !== 'vistoriador') {
        return json({ error: 'Administrador só pode criar vistoriadores' }, 403);
      }
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: senha,
        email_confirm: true,
        user_metadata: { nome },
      });
      if (error) return json({ error: error.message }, 400);
      const novoId = data.user?.id;
      if (novoId) {
        await admin
          .from('perfis')
          .update({ nome, papel: novoPapel || 'vistoriador', criado_por: uid })
          .eq('id', novoId);
      }
      return json({ ok: true, id: novoId });
    }

    return json({ error: 'ação inválida' }, 400);
  } catch (e) {
    return json({ error: (e as Error)?.message ?? String(e) }, 500);
  }
});
