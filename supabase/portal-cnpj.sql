-- =========================================================================
-- portal-cnpj.sql — Portal do cliente por CNPJ.
-- O cliente entra numa página pública (cliente.html), digita SÓ o CNPJ e o
-- sistema lista as VISTORIAS (galerias publicadas) e as OS atreladas àquele
-- documento. A leitura roda por função SECURITY DEFINER que só devolve o que
-- bate EXATAMENTE com o documento informado (não dá para listar o banco).
-- Aplicar com: node tools/migrar.mjs supabase/portal-cnpj.sql
-- =========================================================================

-- PDF do laudo guardado no Storage (link público) p/ baixar sem login.
alter table public.galerias add column if not exists pdf_url text;

-- OS atrelada a um cliente (CNPJ, só dígitos) + PDF publicado p/ o cliente.
alter table public.ordens_servico add column if not exists cnpj_cliente text;
alter table public.ordens_servico add column if not exists pdf_cliente_url text;
create index if not exists ordens_servico_cnpj_idx
  on public.ordens_servico (regexp_replace(coalesce(cnpj_cliente, ''), '\D', '', 'g'));

-- Busca por documento (CPF/CNPJ, só dígitos). Devolve vistorias e OS do cliente.
-- Roda como dona (ignora RLS) e só retorna linhas cujo documento confere.
create or replace function public.portal_por_cnpj(p_doc text)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'vistorias', coalesce((
      select jsonb_agg(jsonb_build_object(
               'token', g.id, 'titulo', g.titulo,
               'data', g.atualizado_em, 'pdf', g.pdf_url) order by g.atualizado_em desc)
      from public.galerias g
      where regexp_replace(coalesce(p_doc, ''), '\D', '', 'g') <> ''
        and regexp_replace(coalesce(p_doc, ''), '\D', '', 'g') = any (g.docs)
    ), '[]'::jsonb),
    'os', coalesce((
      select jsonb_agg(jsonb_build_object(
               'codigo', o.codigo, 'titulo', coalesce(o.imovel, o.endereco, ''),
               'status', o.status, 'data', o.aberta_em, 'pdf', o.pdf_cliente_url) order by o.aberta_em desc)
      from public.ordens_servico o
      where o.pdf_cliente_url is not null
        and regexp_replace(coalesce(p_doc, ''), '\D', '', 'g') <> ''
        and regexp_replace(coalesce(o.cnpj_cliente, ''), '\D', '', 'g')
            = regexp_replace(coalesce(p_doc, ''), '\D', '', 'g')
    ), '[]'::jsonb)
  )
$$;

revoke all on function public.portal_por_cnpj(text) from public;
grant execute on function public.portal_por_cnpj(text) to anon, authenticated;
