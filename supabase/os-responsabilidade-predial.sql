-- =========================================================================
-- os-responsabilidade-predial.sql — Amplia os valores de responsabilidade da OS
-- para atender as duas empresas.
--
-- A OS nasceu para a VRI (imóvel): responsabilidade Proprietário/Locatário/
-- Contratada. Ao tornar a OS geral, a VSA (predial/Anhanguera) usa VS/Ambos/
-- Terceiro (além de Locatário), valores que já aparecem nas vistorias prediais.
-- Sem isto, gerar OS de uma vistoria predial falha no CHECK da coluna.
--
-- Idempotente. Aplicar no online (ou onde a OS já estiver instalada).
-- =========================================================================
alter table public.ordens_servico drop constraint if exists ordens_servico_responsabilidade_check;
alter table public.ordens_servico
  add constraint ordens_servico_responsabilidade_check
  check (responsabilidade in ('Proprietário', 'Locatário', 'Contratada', 'VS', 'Ambos', 'Terceiro'));
