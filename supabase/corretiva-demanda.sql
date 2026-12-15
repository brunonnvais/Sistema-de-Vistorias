-- =========================================================================
-- Demandar CORRETIVA a um departamento (pedido 11/12/2026).
-- Da vistoria finalizada com não conformidades, quem tem o flag
-- 'demandar_corretiva' direciona a corretiva a um departamento. O gestor do
-- depto ACEITA (cria a corretiva p/ a equipe fazer) ou RECUSA com motivo
-- (volta para quem demandou ver o porquê). Reusa a tabela public.demandas.
-- Estados da corretiva: pendente -> aceita | recusada; depois em_andamento/concluida.
-- Idempotente. Rodar no banco ANTES de publicar o app.
-- =========================================================================

alter table public.demandas add column if not exists tipo text not null default 'vistoria';
alter table public.demandas add column if not exists origem_vistoria_id text;  -- vistorias.id (text) de origem
alter table public.demandas add column if not exists motivo text;              -- justificativa da recusa
alter table public.demandas add column if not exists respondido_por uuid references public.perfis(id);
alter table public.demandas add column if not exists respondido_em timestamptz;

create index if not exists demandas_corretiva_idx
  on public.demandas (empresa_id, departamento_id, tipo, status);

-- INSERT extra: quem tem o flag 'demandar_corretiva' (perfis.permissoes) pode
-- criar uma demanda de corretiva da PRÓPRIA empresa, mesmo sem ser gestor/admin.
-- Soma-se (OR) à política demandas_manage (gestor/admin continuam podendo).
-- public.pode_os() é genérica: lê perfis.permissoes->>acao (ver supabase/os.sql).
drop policy if exists "demandas_insert_corretiva" on public.demandas;
create policy "demandas_insert_corretiva" on public.demandas for insert
  with check (
    empresa_id = public.minha_empresa()
    and criado_por = auth.uid()
    and tipo = 'corretiva'
    and public.pode_os('demandar_corretiva')
  );

-- SELECT/UPDATE de quem demandou e do gestor do depto-alvo já são cobertos
-- pelas políticas existentes (demandas_select: criado_por / atribuido_a /
-- gestor do departamento_id; demandas_manage: gestor do departamento_id).
