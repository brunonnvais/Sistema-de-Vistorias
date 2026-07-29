-- =========================================================================
-- Departamentos (por empresa) + permissões por usuário.
-- Cada usuário pertence a 1 departamento (perfis.departamento_id).
-- Permissões individuais em perfis.permissoes (jsonb de booleans).
-- =========================================================================

create table if not exists public.departamentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  nome text not null,
  criado_em timestamptz not null default now()
);

alter table public.departamentos enable row level security;

drop policy if exists "departamentos_select" on public.departamentos;
create policy "departamentos_select" on public.departamentos for select using (
  public.eh_plataforma() or empresa_id = public.minha_empresa()
);

drop policy if exists "departamentos_manage" on public.departamentos;
create policy "departamentos_manage" on public.departamentos for all using (
  public.eh_plataforma() or (public.eh_admin() and empresa_id = public.minha_empresa())
) with check (
  public.eh_plataforma() or (public.eh_admin() and empresa_id = public.minha_empresa())
);

grant select, insert, update, delete on public.departamentos to authenticated;

-- vínculo do usuário ao departamento + permissões individuais
alter table public.perfis add column if not exists departamento_id uuid references public.departamentos(id);
alter table public.perfis add column if not exists permissoes jsonb;
