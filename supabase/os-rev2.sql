-- OS rev.2 — reunião 26/10/2026 (Antonio, Eduardo, Rafael).
-- Insumos vira texto livre; MDO própria/terceiros; novos campos CV/CG/RQ, fase (1-4)
-- e ativo (inativar). Idempotente — pode rodar mais de uma vez.
-- Ver memória os-spec-rev2.

-- Insumos: era enum fechado (na/disponivel/nao_disponivel); agora TEXTO LIVRE
-- (ex.: "3 sacos de cimento; 40 sacos de areia").
alter table public.ordens_servico drop constraint if exists ordens_servico_insumos_check;

-- Mão de obra: própria ou terceiros. Mantém os valores legados para não quebrar
-- linhas antigas já gravadas.
alter table public.ordens_servico drop constraint if exists ordens_servico_mao_de_obra_check;
alter table public.ordens_servico add constraint ordens_servico_mao_de_obra_check
  check (mao_de_obra is null or mao_de_obra in ('propria', 'terceiros', 'na', 'disponivel', 'nao_disponivel'));

-- CV/CG/RQ: campo livre OPCIONAL (códigos do sistema financeiro de compras — Rafael).
alter table public.ordens_servico add column if not exists cv_cg_rq text;

-- Fase do fluxo: 1 abertura · 2 gestão · 3 execução · 4 finalização (gestor).
alter table public.ordens_servico add column if not exists fase smallint not null default 1;
alter table public.ordens_servico drop constraint if exists ordens_servico_fase_check;
alter table public.ordens_servico add constraint ordens_servico_fase_check check (fase between 1 and 4);

-- Inativar (soft-delete): a OS some da grade normal e vai para "OS inativas".
-- Exclusão de fato só pelo administrador (tratado na aplicação).
alter table public.ordens_servico add column if not exists ativo boolean not null default true;
create index if not exists ordens_servico_ativo_idx on public.ordens_servico (empresa_id, ativo);
