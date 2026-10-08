-- =========================================================================
-- galeria-midia-limite.sql — Aumenta o limite de tamanho por arquivo do balde
-- da galeria (vídeos da vistoria). 300 MB. Aplicar:
--   node tools/migrar.mjs supabase/galeria-midia-limite.sql
-- Obs.: se o plano do Supabase for gratuito, há um teto global (~50 MB) que
-- prevalece sobre este valor — nesse caso é preciso o plano pago.
-- =========================================================================
update storage.buckets set file_size_limit = 314572800 where id = 'galeria-midia';
