-- =========================================================================
-- vistoria-gestor-departamento.sql
-- O GESTOR do departamento passa a ENXERGAR (ler) as vistorias feitas pelos
-- vistoriadores do SEU departamento — não só as próprias. Assim ele vê as
-- vistorias que demandou à equipe, inclusive as que já estão em andamento.
--
-- Mudança SOMENTE de LEITURA (policy de SELECT). Continua isolado por empresa.
-- Usa as funções que já existem: eh_gestor() e meu_departamento().
-- Aplicar com: node tools/migrar.mjs supabase/vistoria-gestor-departamento.sql
--
-- ROLLBACK (policy anterior, capturada do banco vivo em 02/12/2026):
-- drop policy if exists "vistorias_select" on public.vistorias;
-- create policy "vistorias_select" on public.vistorias for select using (
--   public.eh_plataforma()
--   or (empresa_id = public.minha_empresa() and (
--         vistoriador_id = auth.uid()
--         or public.meu_papel() = 'dev'
--         or (public.meu_papel() = 'admin' and vistoriador_id in (select id from public.perfis where criado_por = auth.uid()))
--      ))
-- );
-- =========================================================================

drop policy if exists "vistorias_select" on public.vistorias;
create policy "vistorias_select" on public.vistorias for select using (
  public.eh_plataforma()
  or (empresa_id = public.minha_empresa() and (
        vistoriador_id = auth.uid()
        or public.meu_papel() = 'dev'
        or (public.meu_papel() = 'admin'
            and vistoriador_id in (select id from public.perfis where criado_por = auth.uid()))
        or (public.eh_gestor() and public.meu_departamento() is not null
            and vistoriador_id in (select id from public.perfis
                                   where departamento_id = public.meu_departamento()))
     ))
);
