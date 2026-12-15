-- =========================================================================
-- os-departamento.sql — Roteamento de OS por departamento (fluxo VSA/predial).
-- A OS é aberta direcionada a um DEPARTAMENTO; o gestor daquele departamento a
-- vê na grade dele e atribui o executor (2 etapas). Coluna opcional: a VRI
-- (imóvel) simplesmente não usa. Aplicar: node tools/migrar.mjs supabase/os-departamento.sql
-- =========================================================================
alter table public.ordens_servico
  add column if not exists departamento_id uuid references public.departamentos(id);

create index if not exists ordens_servico_departamento_idx
  on public.ordens_servico (empresa_id, departamento_id);
