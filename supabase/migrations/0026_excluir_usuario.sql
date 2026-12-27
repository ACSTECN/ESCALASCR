-- ============================================================
-- 0026_excluir_usuario.sql
-- Exclusão de usuário direto pelo banco (sem depender de Edge Function).
--
-- Motivo: a exclusão via Edge Function (delete-user) falhava com
-- "Failed to fetch" quando a função não estava publicada. Esta RPC
-- faz o mesmo trabalho, rodando como SECURITY DEFINER (owner postgres),
-- que tem permissão para remover de auth.users.
--
-- A tabela public.usuarios referencia auth.users(id) on delete cascade,
-- então o perfil também é removido automaticamente.
-- ============================================================

create or replace function public.excluir_usuario(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_caller uuid := auth.uid();
begin
  if v_caller is null then
    raise exception 'Sessão expirada. Entre novamente para continuar.';
  end if;

  if not public.is_admin() then
    raise exception 'Apenas administradores podem excluir usuários';
  end if;

  if p_id = v_caller then
    raise exception 'Você não pode excluir sua própria conta';
  end if;

  if not exists (select 1 from auth.users where id = p_id) then
    raise exception 'Usuário não encontrado';
  end if;

  -- Solta as referências que NÃO têm cascade: agendamentos e coletas guardam
  -- quem criou o registro (created_by). Sem isso o delete falha por foreign key.
  -- As demais (usuario_hubs, historico_alteracoes) já são cascade/set null.
  update public.agendamentos set created_by = null where created_by = p_id;
  update public.coletas      set created_by = null where created_by = p_id;

  -- Remove o usuário do auth; o perfil em public.usuarios cai por cascade.
  delete from auth.users where id = p_id;
end;
$$;

-- Permite que usuários autenticados (validados como admin dentro da função) chamem a RPC.
revoke all on function public.excluir_usuario(uuid) from public;
grant execute on function public.excluir_usuario(uuid) to authenticated;

comment on function public.excluir_usuario(uuid) is
'Exclui um usuário do auth.users (e o perfil por cascade). Somente admin; não permite auto-exclusão.';
