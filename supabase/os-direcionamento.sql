-- Direcionamento de OS a um departamento com ACEITE/RECUSA (pedido 17/11/2026).
-- Quem direciona manda a OS para um depto (ex.: Engenharia); o depto aceita (cai
-- na grade dele para tratar) ou recusa com justificativa (volta para quem enviou
-- ver o motivo). O depto-alvo já é o departamento_id; aqui entram o estado e o motivo.
-- Idempotente.

alter table public.ordens_servico add column if not exists direcionamento text;
alter table public.ordens_servico drop constraint if exists ordens_servico_direcionamento_check;
alter table public.ordens_servico add constraint ordens_servico_direcionamento_check
  check (direcionamento is null or direcionamento in ('pendente', 'aceita', 'recusada'));
alter table public.ordens_servico add column if not exists direcionamento_motivo text;
alter table public.ordens_servico add column if not exists direcionado_por uuid references public.perfis(id);
alter table public.ordens_servico add column if not exists direcionado_em timestamptz;
alter table public.ordens_servico add column if not exists respondido_por uuid references public.perfis(id);
alter table public.ordens_servico add column if not exists respondido_em timestamptz;

create index if not exists ordens_servico_direc_idx
  on public.ordens_servico (empresa_id, departamento_id, direcionamento);
