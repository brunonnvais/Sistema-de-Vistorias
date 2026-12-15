-- Nomes dos usuários da empresa para a OS (quem abriu, executor, histórico).
-- SECURITY DEFINER: resolve o nome sem depender da política restritiva de perfis
-- (qualquer membro da empresa vê só id+nome+ativo dos colegas, não os demais dados).
-- Idempotente.
create or replace function public.os_nomes_empresa()
returns table(id uuid, nome text, ativo boolean)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(p.nome, p.email) as nome, p.ativo
    from public.perfis p
   where public.eh_plataforma() or p.empresa_id = public.minha_empresa();
$$;
grant execute on function public.os_nomes_empresa() to authenticated;
