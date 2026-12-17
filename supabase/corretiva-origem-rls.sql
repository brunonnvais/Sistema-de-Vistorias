-- =========================================================================
-- Corrige: "Não foi possível carregar a vistoria de origem" ao ACEITAR uma
-- corretiva demandada a outro usuário/departamento (relato de 16/12/2026).
--
-- Causa: a policy "vistorias_select" (supabase/multiempresa.sql) só deixa ler a
-- vistoria o próprio vistoriador / dev / admin-que-criou-o-vistoriador. Quem
-- RECEBE a corretiva (gestor/executor do depto-alvo) não é o vistoriador da
-- origem, então o SELECT da origem é recusado e o aceite falha
-- (app.js: aceitarDemandaCorretiva -> Sync.obter).
--
-- Correção (só banco, idempotente, ADITIVA): nova policy permissiva de SELECT
-- em public.vistorias que libera a leitura de UMA vistoria quando existe uma
-- demanda de corretiva apontando para ela (origem_vistoria_id) e o usuário atual
-- pode ver essa demanda — exatamente a mesma regra do "demandas_select"
-- (criado_por / atribuido_a / admin / gestor do departamento_id), sempre dentro
-- da própria empresa. Políticas permissivas se somam (OR): isto só CONCEDE
-- leitura das origens dessas demandas, não amplia nada além disso.
--
-- Rodar no banco ANTES de (re)publicar o app. Não requer mudança no app.
-- =========================================================================

drop policy if exists "vistorias_select_origem_corretiva" on public.vistorias;
create policy "vistorias_select_origem_corretiva" on public.vistorias for select using (
  empresa_id = public.minha_empresa()
  and exists (
    select 1 from public.demandas d
    where d.origem_vistoria_id = public.vistorias.id
      and d.tipo = 'corretiva'
      and d.empresa_id = public.minha_empresa()
      and (
        public.eh_admin()
        or d.criado_por = auth.uid()
        or d.atribuido_a = auth.uid()
        or (public.eh_gestor() and d.departamento_id = public.meu_departamento())
      )
  )
);
