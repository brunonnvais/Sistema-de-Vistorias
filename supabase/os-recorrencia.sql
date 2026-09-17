-- =========================================================================
-- os-recorrencia.sql — Recorrência da OS (manutenção preventiva).
--
-- Guarda { meses } em jsonb: a cada N meses a OS se repete. Ao concluir uma OS
-- recorrente, o app cria a próxima automaticamente (não há cron no servidor).
-- Aditivo e idempotente. Aplicar no online.
-- =========================================================================
alter table public.ordens_servico
  add column if not exists recorrencia jsonb not null default '{}'::jsonb;
