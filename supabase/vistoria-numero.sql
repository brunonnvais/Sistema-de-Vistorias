-- Número de identificação sequencial por empresa para VISTORIAS (pedido: o gestor
-- precisa saber de que trata cada vistoria). Gera "VRI0001", "VSA0001"... na
-- criação (prefixo = sigla da empresa). Mesmo padrão da numeração de OS. Idempotente.

-- Sigla da empresa usada no prefixo do código (editável). As siglas de VRI/VSA
-- são semeadas via service_role (empresas pode ter RLS forçada); há fallback na função.
alter table public.empresas add column if not exists sigla text;

-- Contador por empresa (acessado só pela função SECURITY DEFINER abaixo).
create table if not exists public.vistoria_numeracao (
  empresa_id uuid primary key,
  ultimo     integer not null default 0
);
alter table public.vistoria_numeracao enable row level security;
revoke all on public.vistoria_numeracao from anon, authenticated;

alter table public.vistorias add column if not exists numero integer;
alter table public.vistorias add column if not exists codigo text;
create index if not exists vistorias_numero_idx on public.vistorias (empresa_id, numero);

-- Na INSERÇÃO de uma vistoria nova, atribui número/código sequencial da empresa.
-- No reenvio (upsert de uma vistoria que já existe), não mexe (preserva).
create or replace function public.vistoria_numerar()
returns trigger language plpgsql security definer set search_path = public as $$
declare n integer; emp uuid; sig text;
begin
  if new.numero is not null then return new; end if;
  if exists (select 1 from public.vistorias where id = new.id) then return new; end if;
  emp := coalesce(new.empresa_id, public.minha_empresa());
  if emp is null then return new; end if;
  insert into public.vistoria_numeracao as c (empresa_id, ultimo) values (emp, 1)
    on conflict (empresa_id) do update set ultimo = c.ultimo + 1
    returning c.ultimo into n;
  -- Prefixo: sigla cadastrada; senão VRI/VSA conhecidas; senão 1as letras do nome; senão V.
  sig := coalesce(
    (select nullif(trim(e.sigla), '') from public.empresas e where e.id = emp),
    case emp
      when 'cc1eb5e3-94f6-43cc-84ac-65315451809f'::uuid then 'VRI'
      when 'fff1fa8e-0132-4071-8c5c-8740b38d89be'::uuid then 'VSA'
      else null end,
    (select upper(substr(regexp_replace(e.nome, '[^A-Za-z]', '', 'g'), 1, 3)) from public.empresas e where e.id = emp),
    'V');
  new.numero := n;
  new.codigo := sig || lpad(n::text, 4, '0');
  return new;
end; $$;

drop trigger if exists vistoria_numerar_trg on public.vistorias;
create trigger vistoria_numerar_trg before insert on public.vistorias
  for each row execute function public.vistoria_numerar();
