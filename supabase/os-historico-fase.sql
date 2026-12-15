-- Histórico da OS: registrar as transições de FASE (envios 1→2→3→4), inclusive
-- quando a OS nasce já além da Fase 1 (rascunho criado e enviado antes do 1º
-- sync, que chega como um único INSERT). A fila agora sincroniza sob o autor
-- certo (v122), então auth.uid() no trigger já é quem agiu. Idempotente.
create or replace function public.os_registrar_historico()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'ordens_servico' then
    if tg_op = 'INSERT' then
      insert into public.os_historico (os_id, empresa_id, usuario_id, campo, de, para)
      values (new.id, new.empresa_id, auth.uid(), 'criada', null, new.origem);
      -- OS criada já enviada além da abertura (rascunho + enviar antes do 1º sync).
      if coalesce(new.fase, 1) > 1 then
        insert into public.os_historico (os_id, empresa_id, usuario_id, campo, de, para)
        values (new.id, new.empresa_id, auth.uid(), 'fase', null, new.fase::text);
      end if;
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
    -- Transição de fase (envios entre fases) — a linha que faltava no histórico.
    if coalesce(new.fase, 1) is distinct from coalesce(old.fase, 1) then
      insert into public.os_historico (os_id, empresa_id, usuario_id, campo, de, para)
      values (new.id, new.empresa_id, auth.uid(), 'fase', old.fase::text, new.fase::text);
    end if;
    -- (A mudança de abertura_status deixou de gerar linha própria: a fase cobre
    --  "enviada para a Gestão". Entradas antigas 'abertura' seguem exibíveis.)
  elsif tg_table_name = 'os_itens' and tg_op = 'UPDATE' then
    if new.status_item is distinct from old.status_item then
      insert into public.os_historico (os_id, empresa_id, usuario_id, campo, de, para)
      values (new.os_id, new.empresa_id, auth.uid(), 'item ' || coalesce(new.codigo, new.item), old.status_item, new.status_item);
    end if;
  end if;
  return null;
end; $$;
