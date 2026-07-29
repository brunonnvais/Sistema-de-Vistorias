-- =========================================================================
-- Gestor de departamento: pode LISTAR os usuários do próprio departamento.
-- (Criar usuários é via Edge Function/service role; mover/remover continua
--  restrito a admin/dev/plataforma.)
-- =========================================================================

create or replace function public.meu_departamento()
returns uuid language sql stable security definer set search_path = public as $$
  select departamento_id from public.perfis where id = auth.uid();
$$;

create or replace function public.eh_gestor()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select (permissoes->>'gestor_departamento')::boolean from public.perfis where id = auth.uid()),
    false
  );
$$;

drop policy if exists "perfis_select" on public.perfis;
create policy "perfis_select" on public.perfis for select using (
  id = auth.uid()
  or public.eh_plataforma()
  or (empresa_id = public.minha_empresa() and (
        public.meu_papel() = 'dev'
        or (public.meu_papel() = 'admin' and criado_por = auth.uid())
        or (public.eh_gestor() and public.meu_departamento() is not null and departamento_id = public.meu_departamento())
     ))
);
