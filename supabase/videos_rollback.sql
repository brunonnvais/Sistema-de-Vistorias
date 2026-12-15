-- =========================================================================
-- videos_rollback.sql — Rollback NÃO DESTRUTIVO da ETAPA 2 (vídeos).
-- NUNCA apaga evidências. Apenas desativa o acesso (desliga policies) e remove
-- os objetos SOMENTE se a tabela estiver vazia e o bucket sem objetos.
-- Aplicar (com autorização expressa):  node tools/migrar.mjs supabase/videos_rollback.sql
-- =========================================================================

-- 1) Desliga o acesso do cliente (reversível), sem perder dados:
drop policy if exists evid_insert_temp on storage.objects;
drop policy if exists evid_update_temp on storage.objects;
drop policy if exists vv_select on public.videos_vistoria;
drop policy if exists vv_insert on public.videos_vistoria;
drop policy if exists vv_update on public.videos_vistoria;

-- 2) Remoção da estrutura APENAS se não houver evidência alguma.
do $$
declare n_rows bigint; n_obj bigint;
begin
  select count(*) into n_rows from public.videos_vistoria;
  select count(*) into n_obj  from storage.objects where bucket_id = 'evidencias-video';
  if n_rows = 0 and n_obj = 0 then
    drop table if exists public.videos_vistoria cascade;
    delete from storage.buckets where id = 'evidencias-video';
    drop function if exists public.pode_ver_vistoria(text);
    drop function if exists public.vv_ext(text);
    raise notice 'Rollback completo: estrutura vazia removida.';
  else
    raise notice 'PRESERVADO: % linhas e % objetos de evidência. Nada foi apagado (só policies desligadas).', n_rows, n_obj;
  end if;
end $$;
