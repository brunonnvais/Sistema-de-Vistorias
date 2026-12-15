// =========================================================================
// Edge Function: admin-usuarios (multiempresa)
// Ações:
//   - "criar_empresa": (só dono da plataforma) cria empresa + 1º admin (dev).
//   - "criar": cria usuário na MESMA empresa de quem chamou (admin/dev/plataforma).
//   - "excluir": apaga usuário (dev/plataforma), respeitando empresa e hierarquia.
// =========================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const authHeader = req.headers.get('Authorization') ?? '';
    const asUser = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData } = await asUser.auth.getUser();
    const uid = userData?.user?.id;
    if (!uid) return json({ error: 'Não autenticado' }, 401);

    const admin = createClient(url, serviceKey);
    const { data: perfil } = await admin
      .from('perfis')
      .select('papel, empresa_id, plataforma, departamento_id, permissoes')
      .eq('id', uid)
      .single();
    const papel = perfil?.papel;
    const empresaId = perfil?.empresa_id;
    const plataforma = !!perfil?.plataforma;
    const departamentoId = perfil?.departamento_id ?? null;
    const ehGestor = !!(perfil?.permissoes && perfil.permissoes.gestor_departamento);

    const body = await req.json().catch(() => ({}));
    const acao = body?.acao;

    // ---- criar empresa (só plataforma) ----
    if (acao === 'criar_empresa') {
      if (!plataforma) return json({ error: 'Apenas o dono da plataforma pode criar empresas' }, 403);
      const { nomeEmpresa, nome, email, senha } = body;
      if (!nomeEmpresa || !email || !senha) return json({ error: 'nomeEmpresa, email e senha obrigatórios' }, 400);
      const { data: emp, error: e1 } = await admin.from('empresas').insert({ nome: nomeEmpresa }).select('id').single();
      if (e1) return json({ error: e1.message }, 400);
      const empId = emp.id;
      const { data, error } = await admin.auth.admin.createUser({
        email, password: senha, email_confirm: true, user_metadata: { nome },
      });
      if (error) return json({ error: error.message }, 400);
      const novoId = data.user?.id;
      if (novoId) {
        await admin.from('perfis').update({
          nome, papel: 'dev', empresa_id: empId, criado_por: uid,
        }).eq('id', novoId);
      }
      return json({ ok: true, empresa_id: empId, id: novoId });
    }

    // ---- criar usuário na mesma empresa ----
    if (acao === 'criar') {
      const gestorPuro = ehGestor && !(plataforma || papel === 'admin' || papel === 'dev');
      if (!(plataforma || papel === 'admin' || papel === 'dev' || ehGestor)) return json({ error: 'Sem permissão' }, 403);
      if (gestorPuro && !departamentoId) return json({ error: 'Gestor sem departamento definido' }, 400);
      const { email, senha, nome, papel: novoPapel } = body;
      if (!email || !senha) return json({ error: 'email e senha obrigatórios' }, 400);
      // admin e gestor só criam vistoriadores
      if ((papel === 'admin' || gestorPuro) && (novoPapel || 'vistoriador') !== 'vistoriador') {
        return json({ error: 'Sem permissão para criar este papel' }, 403);
      }
      const { data, error } = await admin.auth.admin.createUser({
        email, password: senha, email_confirm: true, user_metadata: { nome },
      });
      if (error) return json({ error: error.message }, 400);
      const novoId = data.user?.id;
      // Plataforma pode escolher a empresa; gestor herda empresa+departamento próprios.
      const alvoEmpresa = gestorPuro ? empresaId : ((plataforma && body.empresa_id) ? body.empresa_id : empresaId);
      const alvoDepto = gestorPuro ? departamentoId : (body.departamento_id || null);
      if (novoId) {
        const patch: Record<string, unknown> = {
          nome, papel: gestorPuro ? 'vistoriador' : (novoPapel || 'vistoriador'), criado_por: uid, empresa_id: alvoEmpresa,
        };
        if (alvoDepto) patch.departamento_id = alvoDepto;
        await admin.from('perfis').update(patch).eq('id', novoId);
      }
      return json({ ok: true, id: novoId });
    }

    // ---- excluir usuário ----
    if (acao === 'excluir') {
      if (!(plataforma || papel === 'dev')) return json({ error: 'Sem permissão para excluir' }, 403);
      const alvo = body?.id;
      if (!alvo) return json({ error: 'id obrigatório' }, 400);
      if (alvo === uid) return json({ error: 'Você não pode excluir a si mesmo' }, 400);
      const { data: alvoPerfil } = await admin.from('perfis').select('papel, empresa_id').eq('id', alvo).single();
      if (!plataforma) {
        if (alvoPerfil?.papel === 'dev') return json({ error: 'Não é permitido excluir um desenvolvedor pelo app' }, 403);
        if (alvoPerfil?.empresa_id !== empresaId) return json({ error: 'Usuário de outra empresa' }, 403);
      }
      const { error } = await admin.auth.admin.deleteUser(alvo);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    // ---- trocar senha de um usuário ----
    if (acao === 'senha') {
      const gestorPuro = ehGestor && !(plataforma || papel === 'admin' || papel === 'dev');
      if (!(plataforma || papel === 'admin' || papel === 'dev' || ehGestor)) return json({ error: 'Sem permissão' }, 403);
      const alvo = body?.id;
      const nova = body?.senha;
      if (!alvo || !nova) return json({ error: 'id e senha obrigatórios' }, 400);
      if (String(nova).length < 6) return json({ error: 'A senha deve ter ao menos 6 caracteres' }, 400);
      const { data: alvoPerfil } = await admin.from('perfis').select('papel, empresa_id, departamento_id').eq('id', alvo).single();
      if (!alvoPerfil) return json({ error: 'Usuário não encontrado' }, 404);
      if (!plataforma) {
        if (alvoPerfil.empresa_id !== empresaId) return json({ error: 'Usuário de outra empresa' }, 403);
        // ninguém (exceto dev/plataforma) troca a senha de um dev
        if (alvoPerfil.papel === 'dev') return json({ error: 'Não é permitido alterar a senha de um desenvolvedor pelo app' }, 403);
        // admin não troca a senha de outro admin; gestor puro só do próprio departamento
        if (papel === 'admin' && alvoPerfil.papel === 'admin' && alvo !== uid) return json({ error: 'Sem permissão para este usuário' }, 403);
        if (gestorPuro && departamentoId && alvoPerfil.departamento_id !== departamentoId) return json({ error: 'Usuário de outro departamento' }, 403);
      }
      const { error } = await admin.auth.admin.updateUserById(alvo, { password: String(nova) });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: 'ação inválida' }, 400);
  } catch (e) {
    return json({ error: (e as Error)?.message ?? String(e) }, 500);
  }
});
