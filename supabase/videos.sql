-- =========================================================================
-- videos.sql — ETAPA 2: Armazenamento de vídeos de vistoria (evidências).
-- Arquitetura validada em POC local (ver tools/videos-poc/). Características:
--   • vistoria_id é TEXT (tipo REAL confirmado no banco vivo; schema.sql dizia
--     uuid, mas a coluna divergiu para text — ver tools/videos-poc/README.md).
--   • Nenhum vídeo em base64 no Postgres; bytes só no Storage (bucket privado).
--   • RLS POR VISTORIA (não só por empresa), reutilizando os helpers reais
--     minha_empresa()/meu_papel()/eh_plataforma() + novo pode_ver_vistoria().
--   • Cliente NUNCA lê bytes nem assina URL: só o servidor (service_role) assina.
--   • Definitivo é write-once (sem policy de cliente); exclusão é LÓGICA.
--
-- APLICAÇÃO (NÃO rodar agora; aguardar autorização):
--   node tools/migrar.mjs supabase/videos.sql
-- Rollback não destrutivo: supabase/videos_rollback.sql
-- =========================================================================

-- pgcrypto já instalado (gen_random_uuid); garante de qualquer forma.
create extension if not exists pgcrypto;

-- -------------------------------------------------------------------------
-- 1) Portão de autorização POR VISTORIA (espelha a regra de vistorias_select).
--    SECURITY DEFINER + search_path fixo (mesmo padrão dos helpers reais).
-- -------------------------------------------------------------------------
create or replace function public.pode_ver_vistoria(p_vid text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.vistorias v
    where v.id = p_vid and (
      public.eh_plataforma()
      or (v.empresa_id = public.minha_empresa() and (
            v.vistoriador_id = auth.uid()
            or public.meu_papel() = 'dev'
            or (public.meu_papel() = 'admin'
                and v.vistoriador_id in (select id from public.perfis where criado_por = auth.uid()))
      ))
    )
  );
$$;
revoke all on function public.pode_ver_vistoria(text) from public, anon;
grant execute on function public.pode_ver_vistoria(text) to authenticated, service_role;

-- -------------------------------------------------------------------------
-- 2) Tabela de metadados das evidências de vídeo.
-- -------------------------------------------------------------------------
create table if not exists public.videos_vistoria (
  id                uuid primary key default gen_random_uuid(),           -- = video_id
  vistoria_id       text not null references public.vistorias(id) on delete restrict,
  empresa_id        uuid not null references public.empresas(id),
  autor_id          uuid not null references public.perfis(id),
  escopo            text not null default 'vistoria'
                      check (escopo in ('vistoria','ambiente','item','midia_extra')),
  ambiente_id       text,                    -- = dados.ambientes[].id (uid), opcional
  item_id           text,                    -- = ambientes[].itens[].id (uid), opcional
  titulo            text,
  descricao         text,
  upload_attempt_id uuid not null default gen_random_uuid(),
  storage_bucket    text not null default 'evidencias-video',
  storage_key_temp  text not null,
  storage_key_final text not null,
  mime              text,
  tamanho_bytes     bigint,
  duracao_s         integer,
  largura           integer,
  altura            integer,
  sha256_cliente    text,
  sha256_servidor   text,
  status            text not null default 'pendente'
                      check (status in ('pendente','enviando','enviado','verificado','disponivel','erro','excluido')),
  erro_msg          text,
  capturado_em      timestamptz,
  enviado_em        timestamptz,
  verificado_em     timestamptz,
  disponivel_em     timestamptz,
  excluido_em       timestamptz,
  excluido_por      uuid references public.perfis(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Índices e restrições
create index if not exists ix_vv_vistoria   on public.videos_vistoria (vistoria_id);
create index if not exists ix_vv_empresa    on public.videos_vistoria (empresa_id);
create index if not exists ix_vv_escopo     on public.videos_vistoria (vistoria_id, ambiente_id, item_id);
create index if not exists ix_vv_status     on public.videos_vistoria (status);
create unique index if not exists ux_vv_key_temp  on public.videos_vistoria (storage_key_temp);
create unique index if not exists ux_vv_key_final on public.videos_vistoria (storage_bucket, storage_key_final);
-- anti-duplicidade lógica: mesmo arquivo no mesmo ponto não duplica
create unique index if not exists ux_vv_dedup on public.videos_vistoria
  (vistoria_id, coalesce(item_id,''), sha256_cliente)
  where excluido_em is null and sha256_cliente is not null;

-- -------------------------------------------------------------------------
-- 3) Triggers de integridade / imutabilidade / máquina de estados.
-- -------------------------------------------------------------------------
-- Extensão do caminho a partir do mime (fallback mp4)
create or replace function public.vv_ext(p_mime text) returns text language sql immutable as $$
  select case
    when p_mime ilike 'video/webm%' then 'webm'
    when p_mime ilike 'video/quicktime%' then 'mov'
    when p_mime ilike 'video/mp4%' then 'mp4'
    else 'mp4' end;
$$;

create or replace function public.vv_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_emp uuid;
begin
  select empresa_id into v_emp from public.vistorias where id = new.vistoria_id;
  if v_emp is null then raise exception 'vistoria % inexistente', new.vistoria_id; end if;

  -- Campos definidos pelo SERVIDOR, não pelo cliente:
  if auth.role() <> 'service_role' then
    new.autor_id := auth.uid();               -- ignora autor_id vindo do cliente
  else
    new.autor_id := coalesce(new.autor_id, auth.uid());
  end if;
  new.empresa_id := v_emp;                      -- sempre a empresa da vistoria
  new.upload_attempt_id := coalesce(new.upload_attempt_id, gen_random_uuid());
  new.storage_bucket := 'evidencias-video';
  new.storage_key_temp  := '_pending/'||v_emp||'/'||new.vistoria_id||'/'||new.id||'/'||new.upload_attempt_id||'.part';
  new.storage_key_final := v_emp||'/'||new.vistoria_id||'/'||new.id||'.'||public.vv_ext(new.mime);
  new.status := coalesce(new.status, 'pendente');
  -- cliente não cria já verificado/disponível
  if auth.role() <> 'service_role' and new.status not in ('pendente','enviando') then
    new.status := 'pendente';
  end if;
  new.created_at := now(); new.updated_at := now();
  return new;
end; $$;

create or replace function public.vv_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.role() = 'service_role' then
    return new;                                 -- Edge Functions (service role) conduzem o ciclo
  end if;
  -- Campos protegidos: imutáveis para o cliente
  if new.empresa_id        is distinct from old.empresa_id
     or new.autor_id       is distinct from old.autor_id
     or new.vistoria_id    is distinct from old.vistoria_id
     or new.storage_bucket is distinct from old.storage_bucket
     or new.storage_key_temp  is distinct from old.storage_key_temp
     or new.storage_key_final is distinct from old.storage_key_final
     or new.sha256_servidor   is distinct from old.sha256_servidor then
    raise exception 'campo protegido imutável para o cliente';
  end if;
  -- hash do cliente só pode ser gravado uma vez (antes de enviado)
  if old.sha256_cliente is not null and new.sha256_cliente is distinct from old.sha256_cliente then
    raise exception 'sha256_cliente imutável';
  end if;
  -- cliente só pode mover status dentro de pendente/enviando/enviado
  if new.status is distinct from old.status
     and not (old.status in ('pendente','enviando') and new.status in ('pendente','enviando','enviado')) then
    raise exception 'transição de status não permitida ao cliente (% -> %)', old.status, new.status;
  end if;
  -- linha confirmada não regride
  if old.status in ('verificado','disponivel','excluido') then
    raise exception 'evidência confirmada é imutável';
  end if;
  return new;
end; $$;

-- Bloqueia DELETE físico (exceto plataforma) — exclusão é lógica.
create or replace function public.vv_before_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'service_role' or public.eh_plataforma() then return old; end if;
  raise exception 'exclusão física proibida; use exclusão lógica (excluido_em)';
end; $$;

drop trigger if exists vv_bi on public.videos_vistoria;
create trigger vv_bi before insert on public.videos_vistoria
  for each row execute function public.vv_before_insert();
drop trigger if exists vv_bu on public.videos_vistoria;
create trigger vv_bu before update on public.videos_vistoria
  for each row execute function public.vv_before_update();
drop trigger if exists vv_bd on public.videos_vistoria;
create trigger vv_bd before delete on public.videos_vistoria
  for each row execute function public.vv_before_delete();

-- -------------------------------------------------------------------------
-- 4) RLS — por vistoria (não por empresa).
-- -------------------------------------------------------------------------
alter table public.videos_vistoria enable row level security;

drop policy if exists vv_select on public.videos_vistoria;
create policy vv_select on public.videos_vistoria for select to authenticated
  using (excluido_em is null and public.pode_ver_vistoria(vistoria_id));

drop policy if exists vv_insert on public.videos_vistoria;
create policy vv_insert on public.videos_vistoria for insert to authenticated
  with check (public.pode_ver_vistoria(vistoria_id) and autor_id = auth.uid());

drop policy if exists vv_update on public.videos_vistoria;
create policy vv_update on public.videos_vistoria for update to authenticated
  using (public.pode_ver_vistoria(vistoria_id)
         and (autor_id = auth.uid() or public.eh_admin() or public.eh_plataforma()))
  with check (public.pode_ver_vistoria(vistoria_id));
-- Sem policy de DELETE para authenticated (bloqueado por RLS + trigger).

grant select, insert, update on public.videos_vistoria to authenticated;
grant select on public.vistorias, public.perfis, public.empresas to authenticated;

-- -------------------------------------------------------------------------
-- 5) Bucket PRIVADO de evidências + policies de storage.objects.
--    NÃO altera buckets existentes (ex.: galeria-midia permanece como está).
-- -------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('evidencias-video', 'evidencias-video', false, 314572800)   -- 300MB (requer plano que suporte)
on conflict (id) do nothing;   -- não sobrescreve se já existir

-- INSERT/UPDATE só no temporário reservado por uma linha 'pendente/enviando'
-- do PRÓPRIO autor (amarra a escrita à vistoria autorizada). Sem SELECT/DELETE.
drop policy if exists evid_insert_temp on storage.objects;
create policy evid_insert_temp on storage.objects for insert to authenticated
with check (
  bucket_id = 'evidencias-video' and name like '\_pending/%'
  and exists (select 1 from public.videos_vistoria vv
              where vv.storage_key_temp = storage.objects.name
                and vv.autor_id = auth.uid()
                and vv.status in ('pendente','enviando')));

drop policy if exists evid_update_temp on storage.objects;
create policy evid_update_temp on storage.objects for update to authenticated
using (
  bucket_id = 'evidencias-video' and name like '\_pending/%'
  and exists (select 1 from public.videos_vistoria vv
              where vv.storage_key_temp = storage.objects.name
                and vv.autor_id = auth.uid()
                and vv.status in ('pendente','enviando')));

-- Objeto DEFINITIVO: nenhuma policy de cliente (write-once pelo service_role).
-- Leitura: nenhuma para authenticated/anon → só URL assinada emitida pelo servidor.
