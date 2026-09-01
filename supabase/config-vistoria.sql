-- Configuracao do termo de vistoria por empresa (modo imovel / VRI).
-- Guarda a escala de classificacao de cada tipo de vistoria e os textos
-- (subtitulo, objetivo e clausulas finais) que a operacao pode editar sem
-- depender de alteracao no codigo.
--
-- Formato de config_vistoria:
-- {
--   "tipos": {
--     "inicial":       { "escala": "conservacao", "subtitulo": "...", "objetivo": "..." },
--     "intermediaria": { "escala": "risco",       "subtitulo": "...", "objetivo": "..." },
--     "final":         { "escala": "conservacao", "subtitulo": "...", "objetivo": "..." },
--     "obra":          { "escala": "nenhuma",     "subtitulo": "...", "objetivo": "..." }
--   },
--   "textoFinal": { "inicial": ["paragrafo 1", "paragrafo 2"], "final": [], ... }
-- }
-- Campos ausentes caem no padrao definido em js/data.js (MODELO_VRI).

alter table public.empresas
  add column if not exists config_vistoria jsonb;

comment on column public.empresas.config_vistoria is
  'Configuracao do Termo de Vistoria (modo imovel): escala e textos por tipo.';
