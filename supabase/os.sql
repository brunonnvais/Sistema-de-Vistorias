-- =========================================================================
-- os.sql — Sistema de Ordem de Serviço (OS), 1ª entrega.
--
-- Fontes: BLOCO 1.docx (seção "BLOCO 3 — ORDEM DE SERVIÇO") e a planilha
-- "Sistema Ordem Servico OS.xlsx". Decisões de 11/09/2026: ciclo básico
-- completo, fotos e texto (sem áudio/vídeo), mesma OS com várias sessões de
-- campo, prioridade Urgente/Alta/Média/Baixa e funcionamento offline.
--
-- Por que várias tabelas, e não um jsonb único como as vistorias: gestor e
-- executor mexem na mesma OS ao mesmo tempo, muitas vezes offline. Com o
-- cabeçalho, os itens e as sessões em linhas separadas, um não sobrescreve o
-- que o outro gravou.
--
-- Os ids de OS, itens e sessões são gerados no aparelho (UUID), para a OS
-- existir antes de sincronizar. O número (OS0001) é dado pelo banco.
--
-- Pode ser executado de novo sem perder dados. Aplicar primeiro na cópia
-- local; no projeto online, só com autorização.
-- =========================================================================

-- 1) Permissões -------------------------------------------------------------
-- Espelha Auth.pode()/permsPadrao() do app (js/auth.js): plataforma e dev
-- podem tudo; valor explícito em perfis.permissoes vence; senão, gerir_os é
-- do admin e abrir_os/executar_os valem para todos.
create or replace function public.pode_os(acao text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.plataforma or p.papel = 'dev'      then true
      when p.permissoes ? acao                  then (p.permissoes ->> acao)::boolean
      when acao = 'gerir_os'                    then p.papel = 'admin'
      when acao in ('abrir_os', 'executar_os')  then true
      else false
    end
    from public.perfis p
    where p.id = auth.uid() and p.ativo
  ), false);
$$;

-- 2) Tabelas ----------------------------------------------------------------

-- Contador por empresa. Sem políticas de acesso: só a trigger de numeração
-- (security definer) lê e grava.
create table if not exists public.os_numeracao (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  ultimo     integer not null default 0
);
alter table public.os_numeracao enable row level security;

create table if not exists public.ordens_servico (
  id                     uuid primary key default gen_random_uuid(),
  empresa_id             uuid not null references public.empresas(id) on delete cascade,
  numero                 integer,
  codigo                 text,                     -- 'OS0001'
  origem                 text not null default 'manual' check (origem in ('manual', 'vistoria')),
  vistoria_id            text,                     -- vistorias.id é text ('x…'); sem FK: a OS pode sincronizar antes da vistoria

  -- Fase 1 — abertura (campo livre nesta entrega, como a planilha permite)
  imovel                 text,
  endereco               text,
  area_locada            text,
  locatario              text,
  observacoes            text,
  abertura_status        text not null default 'em_andamento' check (abertura_status in ('em_andamento', 'concluida')),
  aberta_por             uuid references public.perfis(id),
  aberta_em              timestamptz not null default now(),   -- hora do aparelho ao abrir
  abertura_concluida_em  timestamptz,

  -- Fase 2 — gestão (só o gestor altera)
  status                 text not null default 'aberta' check (status in (
                           'aberta', 'em_execucao', 'pendente', 'parcialmente_concluida', 'concluida',
                           'aguardando_material', 'aguardando_insumo', 'aguardando_ferramenta')),
  -- VRI (imóvel): Proprietário/Locatário/Contratada · VSA (predial): VS/Ambos/Terceiro
  responsabilidade       text check (responsabilidade in ('Proprietário', 'Locatário', 'Contratada', 'VS', 'Ambos', 'Terceiro')),
  prioridade             text check (prioridade in ('urgente', 'alta', 'media', 'baixa')),
  complexidade           text check (complexidade in ('alta', 'media', 'baixa')),
  especialidades         text[] not null default '{}',
  ferramentas            text check (ferramentas in ('na', 'disponivel', 'nao_disponivel')),
  insumos                text check (insumos     in ('na', 'disponivel', 'nao_disponivel')),
  mao_de_obra            text check (mao_de_obra in ('na', 'disponivel', 'nao_disponivel')),
  executor_id            uuid references public.perfis(id),
  previsao_inicio        date,
  previsao_termino       date,

  -- Fase 3 — execução (preenchido pelo sistema a partir das sessões)
  inicio_real            timestamptz,
  termino_real           timestamptz,

  -- Fase 4 — fechamento
  fechada_por            uuid references public.perfis(id),
  fechada_em             timestamptz,

  criado_em              timestamptz not null default now(),
  atualizado_em          timestamptz not null default now()
);
create unique index if not exists ordens_servico_numero_uq on public.ordens_servico (empresa_id, numero);
create index if not exists ordens_servico_executor_idx on public.ordens_servico (executor_id);
create index if not exists ordens_servico_vistoria_idx on public.ordens_servico (vistoria_id);
create index if not exists ordens_servico_status_idx   on public.ordens_servico (empresa_id, status);

create table if not exists public.os_itens (
  id                  uuid primary key default gen_random_uuid(),
  os_id               uuid not null references public.ordens_servico(id) on delete cascade,
  empresa_id          uuid not null references public.empresas(id) on delete cascade,  -- copiado da OS pela trigger
  ordem               integer not null default 0,
  codigo              text,                    -- 1.1.1 quando vem da vistoria
  ambiente            text not null,
  item                text not null,
  observacao          text,
  classificacao       text,                    -- grau que veio da vistoria (Critico, Medio, Minimo, Ruim…)
  fotos_antes         jsonb not null default '[]',   -- [{id, url, descricao}] da abertura
  fotos_depois        jsonb not null default '[]',   -- [{id, url, descricao}] da execução
  nota_execucao       text,
  status_item         text not null default 'pendente' check (status_item in ('pendente', 'em_execucao', 'concluido', 'nao_concluido')),
  status_por          uuid references public.perfis(id),
  status_em           timestamptz,
  origem_vistoria_id  text,
  origem_item_id      text,
  origem_foto_id      text,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now()
);
create index if not exists os_itens_os_idx on public.os_itens (os_id, ordem);
-- Gerar de novo a partir da mesma vistoria não duplica a não conformidade.
create unique index if not exists os_itens_origem_uq
  on public.os_itens (empresa_id, origem_vistoria_id, origem_item_id, coalesce(origem_foto_id, ''))
  where origem_vistoria_id is not null;

-- Cada ida a campo: quem, quando e onde (decisão: mesma OS, várias sessões).
create table if not exists public.os_sessoes (
  id          uuid primary key default gen_random_uuid(),
  os_id       uuid not null references public.ordens_servico(id) on delete cascade,
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  fase        text not null check (fase in ('abertura', 'execucao')),
  usuario_id  uuid not null references public.perfis(id),
  inicio      timestamptz not null,
  fim         timestamptz,
  latitude    double precision,
  longitude   double precision,
  precisao_m  double precision,
  criado_em   timestamptz not null default now()
);
create index if not exists os_sessoes_os_idx on public.os_sessoes (os_id, inicio);

-- Cadastro editável: a planilha lista ofícios e a reunião, disciplinas.
create table if not exists public.os_especialidades (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  nome        text not null,
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  unique (empresa_id, nome)
);

create table if not exists public.os_historico (
  id          bigint generated always as identity primary key,
  os_id       uuid not null references public.ordens_servico(id) on delete cascade,
  empresa_id  uuid not null,
  usuario_id  uuid references public.perfis(id),
  campo       text not null,
  de          text,
  para        text,
  criado_em   timestamptz not null default now()
);
create index if not exists os_historico_os_idx on public.os_historico (os_id, criado_em);

-- 3) Visibilidade -----------------------------------------------------------
-- Uma regra só, usada pelas políticas de todas as tabelas de OS. Vê a OS: a
-- plataforma; e, na própria empresa, o gestor, quem abriu, o executor e quem
-- pode abrir OS enquanto a abertura está em andamento (para outra pessoa dar
-- sequência a uma abertura começada em outro dia).
create or replace function public.os_pode_ver(p_empresa uuid, p_aberta_por uuid, p_executor uuid, p_abertura text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.eh_plataforma()
      or (p_empresa = public.minha_empresa()
          and (public.pode_os('gerir_os')
               or p_aberta_por = auth.uid()
               or p_executor = auth.uid()
               or (p_abertura = 'em_andamento' and public.pode_os('abrir_os'))));
$$;

create or replace function public.os_visivel(p_os uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.ordens_servico o
    where o.id = p_os
      and public.os_pode_ver(o.empresa_id, o.aberta_por, o.executor_id, o.abertura_status)
  );
$$;

-- 4) Travas -----------------------------------------------------------------

-- Inserção de OS: número sequencial por empresa e o que quem abre pode definir.
create or replace function public.os_antes_inserir()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  -- Reenvio pela fila offline (upsert): a OS já existe, não gasta número.
  if exists (select 1 from public.ordens_servico where id = new.id) then
    return new;
  end if;

  insert into public.os_numeracao as c (empresa_id, ultimo) values (new.empresa_id, 1)
  on conflict (empresa_id) do update set ultimo = c.ultimo + 1
  returning c.ultimo into n;
  new.numero        := n;
  new.codigo        := 'OS' || lpad(n::text, 4, '0');
  new.aberta_por    := coalesce(auth.uid(), new.aberta_por);
  new.criado_em     := now();
  new.atualizado_em := now();
  if new.abertura_status = 'concluida' then
    new.abertura_concluida_em := coalesce(new.abertura_concluida_em, now());
  end if;

  if auth.role() = 'service_role' or public.pode_os('gerir_os') then
    return new;
  end if;

  -- Quem abre não classifica (decisão da reunião). Da vistoria vêm só a
  -- responsabilidade, que agrupa as não conformidades, e a sugestão de
  -- prioridade e prazo pelo grau de risco.
  new.status         := 'aberta';
  new.complexidade   := null;
  new.especialidades := '{}';
  new.ferramentas    := null;
  new.insumos        := null;
  new.mao_de_obra    := null;
  new.executor_id    := null;
  new.inicio_real    := null;
  new.termino_real   := null;
  new.fechada_por    := null;
  new.fechada_em     := null;
  if new.origem <> 'vistoria' then
    new.responsabilidade := null;
    new.prioridade       := null;
    new.previsao_inicio  := null;
    new.previsao_termino := null;
  end if;
  return new;
end; $$;

drop trigger if exists os_antes_inserir_trg on public.ordens_servico;
create trigger os_antes_inserir_trg before insert on public.ordens_servico
  for each row execute function public.os_antes_inserir();

-- Alteração de OS: classificação, atribuição e status são só do gestor.
create or replace function public.os_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  gestor  boolean := auth.role() = 'service_role' or public.pode_os('gerir_os');
  -- ligado pelas triggers internas (ex.: executor iniciou a execução)
  sistema boolean := coalesce(current_setting('os.sistema', true), '') = 'on';
begin
  -- Numeração, empresa, origem e autoria não mudam depois de criadas.
  new.numero        := old.numero;
  new.codigo        := old.codigo;
  new.empresa_id    := old.empresa_id;
  new.origem        := old.origem;
  new.vistoria_id   := old.vistoria_id;
  new.aberta_por    := old.aberta_por;
  new.aberta_em     := old.aberta_em;
  new.criado_em     := old.criado_em;
  new.atualizado_em := now();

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

  -- Fechamento registra quem e quando; o término real vem da última sessão.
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
    -- Reaberta pelo gestor.
    new.fechada_por  := null;
    new.fechada_em   := null;
    new.termino_real := null;
  end if;
  return new;
end; $$;

drop trigger if exists os_guard_trg on public.ordens_servico;
create trigger os_guard_trg before update on public.ordens_servico
  for each row execute function public.os_guard();

-- Itens: quem abre descreve; o executor registra a execução; o gestor faz tudo.
create or replace function public.os_itens_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o      public.ordens_servico;
  gestor boolean := auth.role() = 'service_role' or public.pode_os('gerir_os');
begin
  select * into o from public.ordens_servico where id = new.os_id;
  if not found then
    raise exception 'OS não encontrada.';
  end if;
  new.empresa_id    := o.empresa_id;
  new.atualizado_em := now();

  if tg_op = 'INSERT' then
    -- Reenvio pela fila offline: segue para o conflito e é tratado como alteração.
    if exists (select 1 from public.os_itens where id = new.id) then
      return new;
    end if;
    new.criado_em := now();
    if gestor then
      return new;
    end if;
    if (o.abertura_status = 'em_andamento' and public.pode_os('abrir_os'))
       or (o.origem = 'vistoria' and o.aberta_por = auth.uid()) then
      new.status_item  := 'pendente';
      new.status_por   := null;
      new.status_em    := null;
      new.fotos_depois := '[]';
      new.nota_execucao := null;
      return new;
    end if;
    raise exception 'Sem permissão para incluir itens nesta OS.';
  end if;

  -- UPDATE
  new.os_id              := old.os_id;
  new.criado_em          := old.criado_em;
  new.origem_vistoria_id := old.origem_vistoria_id;
  new.origem_item_id     := old.origem_item_id;
  new.origem_foto_id     := old.origem_foto_id;
  if new.status_item is distinct from old.status_item then
    new.status_por := coalesce(auth.uid(), new.status_por);
    new.status_em  := now();
  end if;
  if gestor then
    return new;
  end if;

  if o.executor_id = auth.uid() and public.pode_os('executar_os') then
    if (new.codigo, new.ambiente, new.item, new.observacao, new.classificacao, new.fotos_antes, new.ordem)
       is distinct from
       (old.codigo, old.ambiente, old.item, old.observacao, old.classificacao, old.fotos_antes, old.ordem) then
      raise exception 'O executor só registra a execução do item (fotos do depois, nota e status).';
    end if;
    return new;
  end if;

  if o.abertura_status = 'em_andamento' and public.pode_os('abrir_os') then
    if (new.status_item, new.fotos_depois, new.nota_execucao)
       is distinct from (old.status_item, old.fotos_depois, old.nota_execucao) then
      raise exception 'A execução do item é registrada pelo executor.';
    end if;
    return new;
  end if;

  raise exception 'Sem permissão para alterar este item.';
end; $$;

drop trigger if exists os_itens_guard_trg on public.os_itens;
create trigger os_itens_guard_trg before insert or update on public.os_itens
  for each row execute function public.os_itens_guard();

-- Sessões: cada um registra a própria; execução só do executor atribuído.
create or replace function public.os_sessoes_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o public.ordens_servico;
begin
  select * into o from public.ordens_servico where id = new.os_id;
  if not found then
    raise exception 'OS não encontrada.';
  end if;
  new.empresa_id := o.empresa_id;
  if auth.role() = 'service_role' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if exists (select 1 from public.os_sessoes where id = new.id) then
      return new;
    end if;
    new.usuario_id := coalesce(auth.uid(), new.usuario_id);
    new.criado_em  := now();
    if new.fase = 'execucao'
       and not (o.executor_id = new.usuario_id or public.pode_os('gerir_os')) then
      raise exception 'Só o executor atribuído registra sessão de execução.';
    end if;
    if new.fase = 'abertura' and o.abertura_status = 'concluida' and o.origem <> 'vistoria' then
      raise exception 'A abertura desta OS já foi concluída.';
    end if;
    return new;
  end if;

  -- UPDATE: só encerra a própria sessão.
  if old.usuario_id is distinct from auth.uid() and auth.uid() is not null then
    raise exception 'Só quem abriu a sessão pode encerrá-la.';
  end if;
  new.os_id      := old.os_id;
  new.usuario_id := old.usuario_id;
  new.fase       := old.fase;
  new.inicio     := old.inicio;
  new.criado_em  := old.criado_em;
  return new;
end; $$;

drop trigger if exists os_sessoes_guard_trg on public.os_sessoes;
create trigger os_sessoes_guard_trg before insert or update on public.os_sessoes
  for each row execute function public.os_sessoes_guard();

-- Primeira sessão de execução: OS passa a "Em execução" e ganha início real.
create or replace function public.os_sessoes_depois()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.fase = 'execucao' then
    perform set_config('os.sistema', 'on', true);
    update public.ordens_servico
       set status = case
                      when status in ('aberta', 'pendente', 'aguardando_material', 'aguardando_insumo', 'aguardando_ferramenta')
                      then 'em_execucao' else status
                    end,
           inicio_real = coalesce(inicio_real, new.inicio)
     where id = new.os_id;
    perform set_config('os.sistema', 'off', true);
  end if;
  return null;
end; $$;

drop trigger if exists os_sessoes_depois_trg on public.os_sessoes;
create trigger os_sessoes_depois_trg after insert on public.os_sessoes
  for each row execute function public.os_sessoes_depois();

-- Histórico: criação, mudanças de status, executor, abertura e status de item.
create or replace function public.os_registrar_historico()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'ordens_servico' then
    if tg_op = 'INSERT' then
      insert into public.os_historico (os_id, empresa_id, usuario_id, campo, de, para)
      values (new.id, new.empresa_id, auth.uid(), 'criada', null, new.origem);
      return null;
    end if;
    if new.status is distinct from old.status then
      insert into public.os_historico (os_id, empresa_id, usuario_id, campo, de, para)
      values (new.id, new.empresa_id, auth.uid(), 'status', old.status, new.status);
    end if;
    if new.executor_id is distinct from old.executor_id then
      insert into public.os_historico (os_id, empresa_id, usuario_id, campo, de, para)
      values (new.id, new.empresa_id, auth.uid(), 'executor', old.executor_id::text, new.executor_id::text);
    end if;
    if new.abertura_status is distinct from old.abertura_status then
      insert into public.os_historico (os_id, empresa_id, usuario_id, campo, de, para)
      values (new.id, new.empresa_id, auth.uid(), 'abertura', old.abertura_status, new.abertura_status);
    end if;
  elsif tg_table_name = 'os_itens' and tg_op = 'UPDATE' then
    if new.status_item is distinct from old.status_item then
      insert into public.os_historico (os_id, empresa_id, usuario_id, campo, de, para)
      values (new.os_id, new.empresa_id, auth.uid(), 'item ' || coalesce(new.codigo, new.item), old.status_item, new.status_item);
    end if;
  end if;
  return null;
end; $$;

drop trigger if exists os_historico_trg on public.ordens_servico;
create trigger os_historico_trg after insert or update on public.ordens_servico
  for each row execute function public.os_registrar_historico();
drop trigger if exists os_itens_historico_trg on public.os_itens;
create trigger os_itens_historico_trg after update on public.os_itens
  for each row execute function public.os_registrar_historico();

-- 5) Políticas de acesso (RLS) ----------------------------------------------
alter table public.ordens_servico    enable row level security;
alter table public.os_itens          enable row level security;
alter table public.os_sessoes        enable row level security;
alter table public.os_especialidades enable row level security;
alter table public.os_historico      enable row level security;

drop policy if exists "os_select" on public.ordens_servico;
create policy "os_select" on public.ordens_servico for select
  using (public.os_pode_ver(empresa_id, aberta_por, executor_id, abertura_status));

drop policy if exists "os_insert" on public.ordens_servico;
create policy "os_insert" on public.ordens_servico for insert
  with check (
    (public.eh_plataforma() or empresa_id = public.minha_empresa())
    and (public.pode_os('abrir_os') or public.pode_os('gerir_os'))
  );

drop policy if exists "os_update" on public.ordens_servico;
create policy "os_update" on public.ordens_servico for update
  using (public.os_pode_ver(empresa_id, aberta_por, executor_id, abertura_status))
  with check (public.eh_plataforma() or empresa_id = public.minha_empresa());

drop policy if exists "os_delete" on public.ordens_servico;
create policy "os_delete" on public.ordens_servico for delete
  using (public.eh_plataforma() or (empresa_id = public.minha_empresa() and public.pode_os('gerir_os')));

drop policy if exists "os_itens_select" on public.os_itens;
create policy "os_itens_select" on public.os_itens for select using (public.os_visivel(os_id));
drop policy if exists "os_itens_insert" on public.os_itens;
create policy "os_itens_insert" on public.os_itens for insert with check (public.os_visivel(os_id));
drop policy if exists "os_itens_update" on public.os_itens;
create policy "os_itens_update" on public.os_itens for update
  using (public.os_visivel(os_id)) with check (public.os_visivel(os_id));
drop policy if exists "os_itens_delete" on public.os_itens;
create policy "os_itens_delete" on public.os_itens for delete
  using (public.os_visivel(os_id) and (
    public.pode_os('gerir_os')
    or exists (select 1 from public.ordens_servico o where o.id = os_id and o.abertura_status = 'em_andamento')
  ));

drop policy if exists "os_sessoes_select" on public.os_sessoes;
create policy "os_sessoes_select" on public.os_sessoes for select using (public.os_visivel(os_id));
drop policy if exists "os_sessoes_insert" on public.os_sessoes;
create policy "os_sessoes_insert" on public.os_sessoes for insert
  with check (usuario_id = auth.uid() and public.os_visivel(os_id));
drop policy if exists "os_sessoes_update" on public.os_sessoes;
create policy "os_sessoes_update" on public.os_sessoes for update
  using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());

drop policy if exists "os_especialidades_select" on public.os_especialidades;
create policy "os_especialidades_select" on public.os_especialidades for select
  using (public.eh_plataforma() or empresa_id = public.minha_empresa());
drop policy if exists "os_especialidades_manage" on public.os_especialidades;
create policy "os_especialidades_manage" on public.os_especialidades for all
  using (public.eh_plataforma() or (empresa_id = public.minha_empresa() and public.pode_os('gerir_os')))
  with check (public.eh_plataforma() or (empresa_id = public.minha_empresa() and public.pode_os('gerir_os')));

drop policy if exists "os_historico_select" on public.os_historico;
create policy "os_historico_select" on public.os_historico for select using (public.os_visivel(os_id));

grant select, insert, update, delete on public.ordens_servico, public.os_itens, public.os_sessoes, public.os_especialidades to authenticated;
grant select on public.os_historico to authenticated;
revoke all on public.os_numeracao from anon, authenticated;

-- 6) Especialidades iniciais das empresas de imóvel (VRI) -------------------
insert into public.os_especialidades (empresa_id, nome)
select e.id, s.nome
  from public.empresas e
 cross join (values ('Pedreiro'), ('Encanador'), ('Eletricista'), ('Calheiro'), ('Carpinteiro'),
                    ('Azulejista'), ('Esquadrias'), ('Civil'), ('Elétrica'), ('Hidráulica'),
                    ('Geral / Generalista')) as s(nome)
 where e.modo = 'imovel'
on conflict (empresa_id, nome) do nothing;
