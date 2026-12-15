-- =========================================================================
-- vistoria-fotos.sql — Bucket para as FOTOS das vistorias (tirar o base64 de
-- dentro de vistorias.dados, que estava deixando o app lento no celular).
-- Bucket PÚBLICO (URL longa/estável, cacheável pelo navegador → abre rápido);
-- a descoberta das vistorias continua protegida pelo login do app/RLS.
-- Aplicar: node tools/migrar.mjs supabase/vistoria-fotos.sql
-- =========================================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('vistoria-fotos', 'vistoria-fotos', true, 15728640)   -- 15 MB por arquivo
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit;

-- Upload/gerência por usuário autenticado (o app grava novas fotos aqui).
drop policy if exists "vistoria_fotos_insert" on storage.objects;
create policy "vistoria_fotos_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'vistoria-fotos');
drop policy if exists "vistoria_fotos_update" on storage.objects;
create policy "vistoria_fotos_update" on storage.objects
  for update to authenticated using (bucket_id = 'vistoria-fotos');
drop policy if exists "vistoria_fotos_delete" on storage.objects;
create policy "vistoria_fotos_delete" on storage.objects
  for delete to authenticated using (bucket_id = 'vistoria-fotos');
-- Leitura pública (as imagens aparecem via <img src> e ficam em cache).
drop policy if exists "vistoria_fotos_read" on storage.objects;
create policy "vistoria_fotos_read" on storage.objects
  for select to anon, authenticated using (bucket_id = 'vistoria-fotos');
