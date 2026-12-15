-- Cadastro de ferramentas por empresa (reunião 26/10/2026): o gestor seleciona
-- ferramentas de um cadastro (como as especialidades), em vez do enum
-- na/disponivel/nao_disponivel. Idempotente. Ver memória os-spec-rev2.

create table if not exists public.os_ferramentas (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  nome        text not null,
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  unique (empresa_id, nome)
);
alter table public.os_ferramentas enable row level security;
drop policy if exists "os_ferramentas_select" on public.os_ferramentas;
create policy "os_ferramentas_select" on public.os_ferramentas for select
  using (public.eh_plataforma() or empresa_id = public.minha_empresa());
drop policy if exists "os_ferramentas_manage" on public.os_ferramentas;
create policy "os_ferramentas_manage" on public.os_ferramentas for all
  using (public.eh_plataforma() or (empresa_id = public.minha_empresa() and public.pode_os('gerir_os')))
  with check (public.eh_plataforma() or (empresa_id = public.minha_empresa() and public.pode_os('gerir_os')));
grant select, insert, update, delete on public.os_ferramentas to authenticated;

-- ferramentas da OS passa a guardar a LISTA escolhida (nomes separados por vírgula),
-- então o enum fechado sai de cena.
alter table public.ordens_servico drop constraint if exists ordens_servico_ferramentas_check;

-- Ferramentas iniciais (comuns) para todas as empresas.
insert into public.os_ferramentas (empresa_id, nome)
select e.id, s.nome
  from public.empresas e
 cross join (values ('Furadeira'), ('Martelete / Rompedor'), ('Serra mármore'), ('Escada'),
                    ('Andaime'), ('Betoneira'), ('Lixadeira'), ('Jogo de chaves'),
                    ('Alicate / ferramentas manuais'), ('Multímetro'), ('Esmerilhadeira')) as s(nome)
on conflict (empresa_id, nome) do nothing;
