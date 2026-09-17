-- =========================================================================
-- os-tarefas.sql — Checklist de tarefas por item da OS.
--
-- Guarda [{id, texto, feito}] em jsonb no item. Executor/gestor editam
-- (os_itens_update usa os_visivel). Aditivo e idempotente. Aplicar no online.
-- =========================================================================
alter table public.os_itens
  add column if not exists tarefas jsonb not null default '[]'::jsonb;
