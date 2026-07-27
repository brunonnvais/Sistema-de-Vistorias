-- =========================================================================
-- Logo por empresa (aparece no painel da plataforma e pode ir ao relatório).
-- A imagem é guardada como data URL (base64) reduzida no app.
-- =========================================================================
alter table public.empresas add column if not exists logo text;
