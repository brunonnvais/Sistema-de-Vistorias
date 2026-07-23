-- =========================================================================
-- Sistema de Vistorias VS — schema inicial (Supabase / Postgres)
-- Rode este script UMA VEZ no SQL Editor do projeto de vistorias.
-- Cria: perfis (papéis), locais, vistorias + permissões (RLS).
-- =========================================================================

-- 1) PERFIS — papel de cada usuário (vistoriador / admin / dev)
create table if not exists public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text,
  email text,
  papel text not null default 'vistoriador' check (papel in ('vistoriador','admin','dev')),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- cria o perfil automaticamente quando um usuário é criado no Auth
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (id, nome, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'nome', new.email), new.email)
  on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- helpers de papel (security definer p/ ler o próprio papel sem recursão de RLS)
create or replace function public.meu_papel()
returns text language sql stable security definer set search_path = public as $$
  select papel from public.perfis where id = auth.uid();
$$;

create or replace function public.eh_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.meu_papel() in ('admin','dev'), false);
$$;

-- 2) LOCAIS — cada local define planta e mapa do relatório (compartilhado)
create table if not exists public.locais (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  endereco text,
  tipo_imovel text,
  planta text,   -- imagem (data URL). Otimizar para Storage numa fase futura.
  mapa text,
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- 3) VISTORIAS — metadados em colunas + conteúdo (itens/fotos) em 'dados'
create table if not exists public.vistorias (
  id uuid primary key default gen_random_uuid(),
  vistoriador_id uuid not null references auth.users(id) on delete cascade,
  vistoriador_nome text,
  cliente text,
  empreendimento text,
  local_id uuid references public.locais(id),
  tipo_vistoria text,
  tipo_imovel text,
  localizacao text,
  periodo_inicio date,
  periodo_fim date,
  mes_ano_ref text,
  status text default 'em_andamento',
  consideracoes_finais text,
  assinaturas jsonb,
  dados jsonb,   -- itens da vistoria (com fotos) e demais dados
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_vistorias_vistoriador on public.vistorias(vistoriador_id);
create index if not exists idx_vistorias_cliente on public.vistorias(cliente);

-- 4) PERMISSÕES (RLS)
alter table public.perfis enable row level security;
alter table public.locais enable row level security;
alter table public.vistorias enable row level security;

-- PERFIS: cada um vê o próprio; admin/dev vê todos e gerencia papéis
drop policy if exists "perfis_select" on public.perfis;
create policy "perfis_select" on public.perfis for select
  using (id = auth.uid() or public.eh_admin());
drop policy if exists "perfis_update" on public.perfis;
create policy "perfis_update" on public.perfis for update
  using (public.eh_admin()) with check (public.eh_admin());

-- LOCAIS: todos autenticados leem; admin/dev gerencia
drop policy if exists "locais_select" on public.locais;
create policy "locais_select" on public.locais for select
  using (auth.role() = 'authenticated');
drop policy if exists "locais_admin" on public.locais;
create policy "locais_admin" on public.locais for all
  using (public.eh_admin()) with check (public.eh_admin());

-- VISTORIAS: dono vê/edita as suas; admin/dev vê/edita todas (consolidação)
drop policy if exists "vistorias_select" on public.vistorias;
create policy "vistorias_select" on public.vistorias for select
  using (vistoriador_id = auth.uid() or public.eh_admin());
drop policy if exists "vistorias_insert" on public.vistorias;
create policy "vistorias_insert" on public.vistorias for insert
  with check (vistoriador_id = auth.uid());
drop policy if exists "vistorias_update" on public.vistorias;
create policy "vistorias_update" on public.vistorias for update
  using (vistoriador_id = auth.uid() or public.eh_admin())
  with check (vistoriador_id = auth.uid() or public.eh_admin());
drop policy if exists "vistorias_delete" on public.vistorias;
create policy "vistorias_delete" on public.vistorias for delete
  using (vistoriador_id = auth.uid() or public.eh_admin());

-- 5) GRANTS (o acesso real é controlado pelas policies acima)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.perfis, public.locais, public.vistorias to authenticated;

-- =========================================================================
-- DEPOIS de criar seu login no app, rode isto (troque o e-mail) para virar dev:
--   update public.perfis set papel = 'dev' where email = 'SEU-EMAIL-AQUI';
-- =========================================================================
