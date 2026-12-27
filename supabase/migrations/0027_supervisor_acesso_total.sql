-- ============================================================
-- 0027_supervisor_acesso_total.sql
-- Supervisor passa a ter o MESMO acesso do admin em todo o
-- sistema, EXCETO a gestão de Configurações:
--   * usuarios            -> continua admin
--   * usuario_hubs         -> continua admin
--   * configuracoes        -> continua admin
--
-- O que muda:
--   1) Supervisor enxerga TODOS os HUBs (sem depender de usuario_hubs).
--   2) Supervisor pode criar/editar Cidades e HUBs.
--   3) Supervisor pode ver o status da integração do Gmail.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Perfil: admin OU supervisor
-- ------------------------------------------------------------
create or replace function public.is_admin_or_supervisor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.get_user_perfil() in ('admin', 'supervisor'), false);
$$;

-- ------------------------------------------------------------
-- 2) Supervisor não tem restrição de HUB: vê todos
-- ------------------------------------------------------------
create or replace function public.get_user_hub_ids()
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.get_user_perfil() in ('admin', 'supervisor')
      then (select array_agg(id) from public.hubs)
    else (
      select coalesce(array_agg(hub_id), array[]::uuid[])
      from public.usuario_hubs
      where usuario_id = auth.uid()
    )
  end;
$$;

create or replace function public.user_can_access_hub(hub uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.get_user_perfil() in ('admin', 'supervisor')
      or hub = any(public.get_user_hub_ids());
$$;

-- ------------------------------------------------------------
-- 3) Cidades e HUBs: supervisor também pode escrever
-- ------------------------------------------------------------
drop policy if exists "cidades_write_admin" on public.cidades;
create policy "cidades_write_admin" on public.cidades
  for all using (public.is_admin_or_supervisor())
  with check (public.is_admin_or_supervisor());

drop policy if exists "hubs_write_admin" on public.hubs;
create policy "hubs_write_admin" on public.hubs
  for all using (public.is_admin_or_supervisor())
  with check (public.is_admin_or_supervisor());

-- ------------------------------------------------------------
-- 4) Integração Gmail: supervisor também visualiza
-- ------------------------------------------------------------
drop policy if exists "gmail_sync_state_select_admin" on public.gmail_sync_state;
create policy "gmail_sync_state_select_admin" on public.gmail_sync_state
  for select using (public.is_admin_or_supervisor());

comment on function public.is_admin_or_supervisor() is
'True para admin ou supervisor. Supervisor tem acesso total, exceto as telas de Configurações.';
