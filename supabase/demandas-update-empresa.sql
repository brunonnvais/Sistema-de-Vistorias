-- =========================================================================
-- demandas-update-empresa.sql — Fecha brecha de isolamento multi-tenant na
-- política de UPDATE do atribuído de uma demanda.
--
-- Antes: demandas_update_atribuido permitia UPDATE apenas com
--   using/with check = (atribuido_a = auth.uid())
-- Sem cláusula de empresa, o atribuído podia mudar empresa_id da demanda para
-- a outra empresa (mover/poluir dado entre VRI e VSA). Como políticas
-- permissivas do mesmo comando se combinam por OR, este with check frouxo
-- bastava para gravar a linha.
--
-- Depois: exige que a demanda seja da própria empresa, no using e no check.
-- Mantém o caso legítimo (atribuído da mesma empresa atualiza a demanda) e
-- bloqueia o cross-tenant.
--
-- Idempotente. Aplicar no online.
-- =========================================================================
drop policy if exists "demandas_update_atribuido" on public.demandas;
create policy "demandas_update_atribuido" on public.demandas for update using (
  empresa_id = public.minha_empresa() and atribuido_a = auth.uid()
) with check (
  empresa_id = public.minha_empresa() and atribuido_a = auth.uid()
);
