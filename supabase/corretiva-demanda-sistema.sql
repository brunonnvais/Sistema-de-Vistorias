-- =========================================================================
-- Demandar corretiva POR ÁREA/SISTEMA (ajuste 15/12/2026).
-- Ao demandar, escolhe-se a ÁREA (sistema) da vistoria: só as não
-- conformidades daquele sistema entram na corretiva. A coluna guarda o
-- sistema escolhido (null = todas as áreas). O destino continua sendo o
-- departamento (quem aceita/recusa). Complementa supabase/corretiva-demanda.sql.
-- Aditivo e idempotente.
-- =========================================================================

alter table public.demandas add column if not exists sistema text;  -- chave de SISTEMAS (CIVIL/AREA_FRIA/ELETRICO/INCENDIO); null = todas
