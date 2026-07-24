-- =========================================================================
-- MULTIEMPRESA (multi-tenant): cada empresa isolada; um "dono da plataforma"
-- (flag plataforma) cria empresas. A Serbom vira a empresa nº 1 e todos os
-- dados atuais são vinculados a ela.
-- =========================================================================

-- 0) Desliga o trigger de proteção durante a migração (recriado no passo 5)
drop trigger if exists perfis_guard_trg on public.perfis;

-- 1) Tabela de empresas
create table if not exists public.empresas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  ativa boolean not null default true,
  criado_em timestamptz not null default now()
);

-- 2) Coluna empresa_id nas tabelas + Serbom como empresa atual + backfill
do $$
declare eid uuid;
begin
  select id into eid from public.empresas where nome = 'Serbom / VS Empreendimentos' limit 1;
  if eid is null then
    insert into public.empresas (nome) values ('Serbom / VS Empreendimentos') returning id into eid;
  end if;

  alter table public.perfis    add column if not exists empresa_id uuid references public.empresas(id);
  alter table public.locais    add column if not exists empresa_id uuid references public.empresas(id);
  alter table public.vistorias add column if not exists empresa_id uuid references public.empresas(id);

  update public.perfis    set empresa_id = eid where empresa_id is null;
  update public.locais    set empresa_id = eid where empresa_id is null;
  update public.vistorias set empresa_id = eid where empresa_id is null;
end $$;

-- 3) Dono da plataforma (super-admin) — só você
alter table public.perfis add column if not exists plataforma boolean not null default false;
update public.perfis set plataforma = true where email = 'bsnovais@serbom.com.br';

-- 4) Helpers
create or replace function public.minha_empresa()
returns uuid language sql stable security definer set search_path = public as $$
  select empresa_id from public.perfis where id = auth.uid();
$$;
create or replace function public.eh_plataforma()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select plataforma from public.perfis where id = auth.uid()), false);
$$;

-- 5) Trigger de proteção (hierarquia + empresa imutável para não-plataforma)
create or replace function public.perfis_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'service_role' then return new; end if;
  if (new.empresa_id is distinct from old.empresa_id) and not public.eh_plataforma() then
    raise exception 'Sem permissão para mudar a empresa do usuário.';
  end if;
  if (new.papel is distinct from old.papel)
     or (coalesce(new.ativo, true) is distinct from coalesce(old.ativo, true)) then
    if public.eh_plataforma() or public.meu_papel() = 'dev' then
      return new;
    elsif public.meu_papel() = 'admin' and old.papel = 'vistoriador' and new.papel = 'vistoriador' then
      return new;
    else
      raise exception 'Sem permissão hierárquica para alterar este usuário.';
    end if;
  end if;
  if old.id = auth.uid() or public.eh_admin() or public.eh_plataforma() then return new; end if;
  raise exception 'Sem permissão.';
end; $$;
drop trigger if exists perfis_guard_trg on public.perfis;
create trigger perfis_guard_trg before update on public.perfis
  for each row execute function public.perfis_guard();

-- 6) RLS com escopo de empresa
-- PERFIS
drop policy if exists "perfis_select" on public.perfis;
create policy "perfis_select" on public.perfis for select using (
  id = auth.uid()
  or public.eh_plataforma()
  or (empresa_id = public.minha_empresa() and (
        public.meu_papel() = 'dev'
        or (public.meu_papel() = 'admin' and criado_por = auth.uid())
     ))
);
drop policy if exists "perfis_update" on public.perfis;
create policy "perfis_update" on public.perfis for update using (
  id = auth.uid()
  or public.eh_plataforma()
  or (public.eh_admin() and empresa_id = public.minha_empresa())
) with check (
  id = auth.uid()
  or public.eh_plataforma()
  or (public.eh_admin() and empresa_id = public.minha_empresa())
);

-- VISTORIAS
drop policy if exists "vistorias_select" on public.vistorias;
create policy "vistorias_select" on public.vistorias for select using (
  public.eh_plataforma()
  or (empresa_id = public.minha_empresa() and (
        vistoriador_id = auth.uid()
        or public.meu_papel() = 'dev'
        or (public.meu_papel() = 'admin' and vistoriador_id in (select id from public.perfis where criado_por = auth.uid()))
     ))
);
drop policy if exists "vistorias_insert" on public.vistorias;
create policy "vistorias_insert" on public.vistorias for insert with check (
  vistoriador_id = auth.uid() and empresa_id = public.minha_empresa()
);
drop policy if exists "vistorias_update" on public.vistorias;
create policy "vistorias_update" on public.vistorias for update using (
  public.eh_plataforma()
  or (empresa_id = public.minha_empresa() and (
        vistoriador_id = auth.uid()
        or public.meu_papel() = 'dev'
        or (public.meu_papel() = 'admin' and vistoriador_id in (select id from public.perfis where criado_por = auth.uid()))
     ))
) with check (
  public.eh_plataforma() or empresa_id = public.minha_empresa()
);
drop policy if exists "vistorias_delete" on public.vistorias;
create policy "vistorias_delete" on public.vistorias for delete using (
  public.eh_plataforma()
  or (empresa_id = public.minha_empresa() and (
        vistoriador_id = auth.uid()
        or public.meu_papel() = 'dev'
        or (public.meu_papel() = 'admin' and vistoriador_id in (select id from public.perfis where criado_por = auth.uid()))
     ))
);

-- LOCAIS
drop policy if exists "locais_select" on public.locais;
create policy "locais_select" on public.locais for select using (
  public.eh_plataforma() or empresa_id = public.minha_empresa()
);
drop policy if exists "locais_admin" on public.locais;
create policy "locais_admin" on public.locais for all using (
  public.eh_plataforma() or (public.eh_admin() and empresa_id = public.minha_empresa())
) with check (
  public.eh_plataforma() or (public.eh_admin() and empresa_id = public.minha_empresa())
);

-- EMPRESAS: só o dono da plataforma
alter table public.empresas enable row level security;
drop policy if exists "empresas_all" on public.empresas;
create policy "empresas_all" on public.empresas for all
  using (public.eh_plataforma()) with check (public.eh_plataforma());

grant select, insert, update, delete on public.empresas to authenticated;
