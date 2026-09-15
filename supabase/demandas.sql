-- =========================================================================
-- Demandas (ordens de vistoria): o gestor cria e atribui a um vistoriador do
-- seu departamento. O vistoriador vê as demandas dele e inicia a vistoria.
-- =========================================================================
create table if not exists public.demandas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  departamento_id uuid references public.departamentos(id),
  criado_por uuid references public.perfis(id),
  atribuido_a uuid references public.perfis(id),
  cliente text,
  empreendimento text,
  localizacao text,
  checklist jsonb,          -- ["verificar X","verificar Y", ...]
  prazo date,
  observacao text,
  status text not null default 'aberta',   -- aberta | em_andamento | concluida
  vistoria_id text,         -- vistoria gerada a partir da demanda
  criado_em timestamptz not null default now()
);

alter table public.demandas enable row level security;

drop policy if exists "demandas_select" on public.demandas;
create policy "demandas_select" on public.demandas for select using (
  public.eh_plataforma() or (empresa_id = public.minha_empresa() and (
    public.eh_admin()
    or atribuido_a = auth.uid()
    or criado_por = auth.uid()
    or (public.eh_gestor() and departamento_id = public.meu_departamento())
  ))
);

-- gestor do departamento / admin / plataforma gerenciam
drop policy if exists "demandas_manage" on public.demandas;
create policy "demandas_manage" on public.demandas for all using (
  public.eh_plataforma()
  or (empresa_id = public.minha_empresa() and (
        public.eh_admin()
        or (public.eh_gestor() and departamento_id = public.meu_departamento())
     ))
) with check (
  public.eh_plataforma()
  or (empresa_id = public.minha_empresa() and (
        public.eh_admin()
        or (public.eh_gestor() and departamento_id = public.meu_departamento())
     ))
);

-- vistoriador atribuído pode atualizar (status / checklist / vistoria_id).
-- Escopo de empresa obrigatório: sem ele, o atribuído poderia mover a demanda
-- para outra empresa (cross-tenant). Ver supabase/demandas-update-empresa.sql.
drop policy if exists "demandas_update_atribuido" on public.demandas;
create policy "demandas_update_atribuido" on public.demandas for update using (
  empresa_id = public.minha_empresa() and atribuido_a = auth.uid()
) with check (
  empresa_id = public.minha_empresa() and atribuido_a = auth.uid()
);

grant select, insert, update, delete on public.demandas to authenticated;
