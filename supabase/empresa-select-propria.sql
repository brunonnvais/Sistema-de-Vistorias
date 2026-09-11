-- =========================================================================
-- empresa-select-propria.sql — Deixa qualquer usuário LER a própria empresa.
--
-- Bug latente: a única política de 'empresas' era `empresas_all USING
-- eh_plataforma()`, então só usuários de plataforma liam empresas. Mas o app
-- (js/auth.js) lê, para TODO usuário, `empresas(nome,logo,modo)` no login —
-- é isso que define o modo da empresa (predial x imóvel). Sem poder ler a
-- própria empresa, um admin/vistoriador não-plataforma ficava preso no modo
-- predial, sem acesso às telas de imóvel (VRI) nem à Ordem de Serviço.
--
-- Esta política é só de LEITURA e só da PRÓPRIA empresa (id = minha_empresa()).
-- As escritas continuam restritas a plataforma pela política existente.
-- Idempotente. Aplicar no local; no online, só com autorização.
-- =========================================================================
drop policy if exists "empresas_select_propria" on public.empresas;
create policy "empresas_select_propria" on public.empresas
  for select using (public.eh_plataforma() or id = public.minha_empresa());
