-- =========================================================================
-- os-assinaturas.sql — Assinaturas de conclusão da OS (prova de serviço).
--
-- Guarda { executor:{nome,img,em}, cliente:{nome,img,em} } em jsonb.
-- Executor e gestor podem gravar (os_update já os permite; os_guard não
-- restringe esta coluna). Aditivo e idempotente. Aplicar no online.
-- =========================================================================
alter table public.ordens_servico
  add column if not exists assinaturas jsonb not null default '{}'::jsonb;
