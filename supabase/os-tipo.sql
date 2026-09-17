-- =========================================================================
-- os-tipo.sql — Tipo da Ordem de Serviço (corretiva/preventiva/emergencial).
--
-- Recurso de sistema de OS moderno: categorizar a OS. Aditivo e idempotente;
-- default 'corretiva' para as OS já existentes. Só o gestor altera via UI
-- (os_guard não precisa mudar: 'tipo' não é campo sensível e a UI de
-- classificação é exclusiva do gestor).
--
-- Aplicar no online.
-- =========================================================================
alter table public.ordens_servico
  add column if not exists tipo text not null default 'corretiva'
  check (tipo in ('corretiva', 'preventiva', 'emergencial'));
