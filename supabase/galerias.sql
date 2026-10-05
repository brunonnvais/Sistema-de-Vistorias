-- =========================================================================
-- galerias.sql — Galeria pública (web) das fotos da vistoria, acessível pelos
-- signatários via LINK (token) + documento (CPF/CNPJ). Acesso de leitura é
-- feito por uma função SECURITY DEFINER (dois fatores: token + documento),
-- para o anônimo NÃO conseguir listar nem ler nada sem os dois.
-- Aplicar com: node tools/migrar.mjs supabase/galerias.sql
-- =========================================================================

create table if not exists public.galerias (
  id          text primary key,                       -- token longo (inadivinhável)
  vistoria_id text,
  empresa_id  uuid,
  titulo      text,
  fotos       jsonb       not null default '[]'::jsonb, -- [{url, legenda}]
  videos      jsonb       not null default '[]'::jsonb, -- [{url, legenda}] (Fase 2)
  docs        text[]      not null default '{}',        -- documentos autorizados (só dígitos)
  criado_por  uuid,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table public.galerias enable row level security;

-- O dono (autenticado) gerencia as próprias galerias.
drop policy if exists galerias_owner_all on public.galerias;
create policy galerias_owner_all on public.galerias
  for all to authenticated
  using (criado_por = auth.uid())
  with check (criado_por = auth.uid());

-- Leitura pública com DOIS fatores: token + documento. A função roda como dona
-- (ignora o RLS) e só devolve a galeria quando o documento informado bate com
-- um dos documentos autorizados. Não permite listar (sempre exige o token).
create or replace function public.galeria_abrir(p_token text, p_doc text)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object('titulo', g.titulo, 'fotos', g.fotos, 'videos', g.videos)
  from public.galerias g
  where g.id = p_token
    and regexp_replace(coalesce(p_doc, ''), '\D', '', 'g') <> ''
    and regexp_replace(coalesce(p_doc, ''), '\D', '', 'g') = any (g.docs)
  limit 1
$$;

revoke all on function public.galeria_abrir(text, text) from public;
grant execute on function public.galeria_abrir(text, text) to anon, authenticated;
