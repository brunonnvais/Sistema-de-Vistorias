-- =========================================================================
-- galeria-midia.sql — Storage para mídia extra da galeria (fotos, vídeos e
-- áudios anexados), balde PÚBLICO (link longo); descoberta continua protegida
-- pelo login da galeria (token + CPF/CNPJ). Adiciona 'audios' em galerias e
-- faz a função galeria_abrir devolver também os áudios.
-- Aplicar: node tools/migrar.mjs supabase/galeria-midia.sql
-- =========================================================================

-- Balde público para a mídia (limite ~75 MB por arquivo).
insert into storage.buckets (id, name, public, file_size_limit)
values ('galeria-midia', 'galeria-midia', true, 78643200)
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit;

-- Upload/gerência só por usuário autenticado (no balde da galeria).
drop policy if exists "galeria_midia_insert" on storage.objects;
create policy "galeria_midia_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'galeria-midia');
drop policy if exists "galeria_midia_update" on storage.objects;
create policy "galeria_midia_update" on storage.objects
  for update to authenticated using (bucket_id = 'galeria-midia');
drop policy if exists "galeria_midia_delete" on storage.objects;
create policy "galeria_midia_delete" on storage.objects
  for delete to authenticated using (bucket_id = 'galeria-midia');
-- Leitura pública do balde.
drop policy if exists "galeria_midia_read" on storage.objects;
create policy "galeria_midia_read" on storage.objects
  for select to anon, authenticated using (bucket_id = 'galeria-midia');

-- Áudios na galeria + função atualizada (agora também devolve audios).
alter table public.galerias add column if not exists audios jsonb not null default '[]'::jsonb;

create or replace function public.galeria_abrir(p_token text, p_doc text)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object('titulo', g.titulo, 'fotos', g.fotos, 'videos', g.videos, 'audios', g.audios)
  from public.galerias g
  where g.id = p_token
    and regexp_replace(coalesce(p_doc, ''), '\D', '', 'g') <> ''
    and regexp_replace(coalesce(p_doc, ''), '\D', '', 'g') = any (g.docs)
  limit 1
$$;
grant execute on function public.galeria_abrir(text, text) to anon, authenticated;
