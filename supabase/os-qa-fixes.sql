-- Correções do QA do módulo de OS (30/10/2026). Idempotente (parte DDL).
-- NOTA: os ajustes de DADOS (permissões do QA Admin e limpeza de valores legados
-- em ferramentas/insumos) foram aplicados via REST com service_role — a conexão
-- direta (migrar.mjs) é barrada pela RLS forçada em perfis/ordens_servico.
-- Ver scratchpad/qa-datafix.mjs.

-- 1) BUG GRAVE: admin/gestor precisa ENXERGAR os colegas da empresa para atribuir
--    executor. Antes o admin via só quem ele mesmo criou (criado_por = auth.uid())
--    e o gestor comum (gerir_os) não via ninguém. Mantém o isolamento por empresa.
drop policy if exists "perfis_select" on public.perfis;
create policy "perfis_select" on public.perfis for select using (
  id = auth.uid()
  or public.eh_plataforma()
  or (empresa_id = public.minha_empresa() and (
        public.meu_papel() in ('dev', 'admin')
        or public.pode_os('gerir_os')
        or (public.eh_gestor() and public.meu_departamento() is not null and departamento_id = public.meu_departamento())
     ))
);

-- 2) BUG GRAVE: OS concluída deve ser FINAL (ninguém edita; só dá para (in)ativar).
create or replace function public.os_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  gestor  boolean := auth.role() = 'service_role' or public.pode_os('gerir_os');
  sistema boolean := coalesce(current_setting('os.sistema', true), '') = 'on';
begin
  new.numero        := old.numero;
  new.codigo        := old.codigo;
  new.empresa_id    := old.empresa_id;
  new.origem        := old.origem;
  new.vistoria_id   := old.vistoria_id;
  new.aberta_por    := old.aberta_por;
  new.aberta_em     := old.aberta_em;
  new.criado_em     := old.criado_em;
  new.atualizado_em := now();

  -- Concluída = fim. Só permite (in)ativar (campo ativo) e marcações internas.
  if old.status = 'concluida' and not sistema then
    if (new.status, new.responsabilidade, new.prioridade, new.complexidade, new.especialidades,
        new.ferramentas, new.insumos, new.mao_de_obra, new.executor_id, new.previsao_inicio,
        new.previsao_termino, new.cv_cg_rq, new.fase, new.imovel, new.endereco, new.area_locada,
        new.locatario, new.observacoes, new.abertura_status)
       is distinct from
       (old.status, old.responsabilidade, old.prioridade, old.complexidade, old.especialidades,
        old.ferramentas, old.insumos, old.mao_de_obra, old.executor_id, old.previsao_inicio,
        old.previsao_termino, old.cv_cg_rq, old.fase, old.imovel, old.endereco, old.area_locada,
        old.locatario, old.observacoes, old.abertura_status) then
      raise exception 'OS concluída não pode ser editada. Abra uma nova OS para refazer.';
    end if;
  end if;

  if not (gestor or sistema) then
    if (new.status, new.responsabilidade, new.prioridade, new.complexidade, new.especialidades,
        new.ferramentas, new.insumos, new.mao_de_obra, new.executor_id,
        new.previsao_inicio, new.previsao_termino, new.inicio_real, new.termino_real,
        new.fechada_por, new.fechada_em)
       is distinct from
       (old.status, old.responsabilidade, old.prioridade, old.complexidade, old.especialidades,
        old.ferramentas, old.insumos, old.mao_de_obra, old.executor_id,
        old.previsao_inicio, old.previsao_termino, old.inicio_real, old.termino_real,
        old.fechada_por, old.fechada_em) then
      raise exception 'Só o gestor de OS pode classificar, atribuir ou mudar o status da OS.';
    end if;
    if old.abertura_status = 'concluida'
       and (new.imovel, new.endereco, new.area_locada, new.locatario, new.observacoes, new.abertura_status)
           is distinct from
           (old.imovel, old.endereco, old.area_locada, old.locatario, old.observacoes, old.abertura_status) then
      raise exception 'A abertura desta OS já foi concluída; só o gestor pode alterar.';
    end if;
  end if;

  if new.abertura_status = 'concluida' and old.abertura_status <> 'concluida' then
    new.abertura_concluida_em := coalesce(new.abertura_concluida_em, now());
  end if;

  if new.status in ('concluida', 'parcialmente_concluida')
     and old.status not in ('concluida', 'parcialmente_concluida') then
    new.fechada_por  := coalesce(auth.uid(), new.fechada_por);
    new.fechada_em   := now();
    new.termino_real := coalesce(
      (select max(coalesce(s.fim, s.inicio)) from public.os_sessoes s
        where s.os_id = new.id and s.fase = 'execucao'),
      now());
  elsif old.status in ('concluida', 'parcialmente_concluida')
        and new.status not in ('concluida', 'parcialmente_concluida') then
    new.fechada_por  := null;
    new.fechada_em   := null;
    new.termino_real := null;
  end if;
  return new;
end; $$;

-- (3) QA Admin acesso completo e (4) limpeza de ferramentas/insumos legados:
-- aplicados via REST/service_role (scratchpad/qa-datafix.mjs), não por aqui.
-- As OS já CONCLUÍDAS mantêm o valor legado — concluída é imutável (por desenho).
