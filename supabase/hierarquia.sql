-- =========================================================================
-- Hierarquia de acesso (perfis): quem pode alterar papel/status de quem.
-- Níveis: vistoriador < admin < dev.
--  - Cliente só altera o PRÓPRIO nome.
--  - Mudança de papel/ativo: dev pode em qualquer um; admin só em vistoriador
--    (e sem promover acima de vistoriador). A Edge Function (service_role)
--    faz a gestão com hierarquia própria e passa direto pelo trigger.
-- =========================================================================

drop policy if exists "perfis_update" on public.perfis;
create policy "perfis_update" on public.perfis for update
  using (id = auth.uid() or public.eh_admin())
  with check (id = auth.uid() or public.eh_admin());

create or replace function public.perfis_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Edge Function usa service_role e cuida da hierarquia no código.
  if auth.role() = 'service_role' then return new; end if;

  -- Mudança de papel ou de status (ativo)?
  if (new.papel is distinct from old.papel)
     or (coalesce(new.ativo, true) is distinct from coalesce(old.ativo, true)) then
    if public.meu_papel() = 'dev' then
      return new; -- dev pode tudo
    elsif public.meu_papel() = 'admin' and old.papel = 'vistoriador' and new.papel = 'vistoriador' then
      return new; -- admin gerencia apenas vistoriadores (ativar/desativar), sem promover
    else
      raise exception 'Sem permissão hierárquica para alterar este usuário.';
    end if;
  end if;

  -- Só o nome mudou: o próprio usuário pode; admin/dev também.
  if old.id = auth.uid() or public.eh_admin() then return new; end if;
  raise exception 'Sem permissão.';
end; $$;

drop trigger if exists perfis_guard_trg on public.perfis;
create trigger perfis_guard_trg before update on public.perfis
  for each row execute function public.perfis_guard();
