-- =========================================================================
-- Visão por time: admin enxerga a si + os usuários que ELE criou (e as
-- vistorias deles). dev enxerga tudo. Vistoriador só as próprias.
-- =========================================================================

-- quem criou cada usuário
alter table public.perfis add column if not exists criado_por uuid references auth.users(id);

-- PERFIS: admin vê a si + quem criou; dev vê todos.
drop policy if exists "perfis_select" on public.perfis;
create policy "perfis_select" on public.perfis for select
  using (
    id = auth.uid()
    or public.meu_papel() = 'dev'
    or (public.meu_papel() = 'admin' and criado_por = auth.uid())
  );

-- VISTORIAS: dono; dev (todas); admin (as do seu time).
drop policy if exists "vistorias_select" on public.vistorias;
create policy "vistorias_select" on public.vistorias for select
  using (
    vistoriador_id = auth.uid()
    or public.meu_papel() = 'dev'
    or (public.meu_papel() = 'admin'
        and vistoriador_id in (select id from public.perfis where criado_por = auth.uid()))
  );

drop policy if exists "vistorias_update" on public.vistorias;
create policy "vistorias_update" on public.vistorias for update
  using (
    vistoriador_id = auth.uid()
    or public.meu_papel() = 'dev'
    or (public.meu_papel() = 'admin'
        and vistoriador_id in (select id from public.perfis where criado_por = auth.uid()))
  )
  with check (
    vistoriador_id = auth.uid()
    or public.meu_papel() = 'dev'
    or (public.meu_papel() = 'admin'
        and vistoriador_id in (select id from public.perfis where criado_por = auth.uid()))
  );

drop policy if exists "vistorias_delete" on public.vistorias;
create policy "vistorias_delete" on public.vistorias for delete
  using (
    vistoriador_id = auth.uid()
    or public.meu_papel() = 'dev'
    or (public.meu_papel() = 'admin'
        and vistoriador_id in (select id from public.perfis where criado_por = auth.uid()))
  );
