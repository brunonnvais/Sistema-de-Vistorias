-- =========================================================================
-- vistoria-gestor-demanda.sql
-- Escopo de leitura do GESTOR = próprias + o DEPARTAMENTO dele + as vistorias
-- que nasceram de DEMANDAS que ele mesmo criou (mesmo que para fora da área).
-- Decisão do Bruno em 02/12/2026: "as dele + demandadas + Risco".
--
-- Acrescenta UMA cláusula à vistorias_select (a de demandas). Continua isolado
-- por empresa e segue só LEITURA (SELECT). update/delete seguem restritos.
-- Aplicar com: node tools/migrar.mjs supabase/vistoria-gestor-demanda.sql
--
-- ROLLBACK -> reaplicar supabase/vistoria-gestor-departamento.sql
-- (aquela versão tem o mesmo texto SEM a cláusula de demandas).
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
        or (id in (select d.vistoria_id from public.demandas d
                   where d.criado_por = auth.uid() and d.vistoria_id is not null))
     ))
);
