-- ============================================================
-- 0023_grupos_hub.sql
-- O grupo passa a ter um HUB (sigla). Regra: um grupo so pode ser
-- liberado em coletas (e usado para elegibilidade) do MESMO HUB.
-- Evita, por exemplo, liberar uma coleta de HCPQ (Campinas) para o
-- grupo de HBHZ (BH) e os entregadores de BH enxergarem vagas de
-- Campinas no link publico.
--
-- Aditivo: grupo com hub_id null nao entra na validacao (compatibilidade
-- com grupos antigos que ainda nao foram associados).
-- ============================================================

alter table public.grupos
  add column if not exists hub_id uuid references public.hubs(id) on delete set null;

create index if not exists idx_grupos_hub on public.grupos(hub_id);

comment on column public.grupos.hub_id is
'HUB do grupo. Um grupo so pode ser liberado em coletas do mesmo HUB.';

-- Backfill: associa cada grupo ao unico HUB cuja sigla aparece no nome
-- (ex.: "HCPQ - Campinas" -> HCPQ). Grupos ambiguos ou sem sigla ficam null
-- e podem ser ajustados na tela de Grupos.
update public.grupos g
set hub_id = m.hub_id
from (
  select g2.id as grupo_id, (array_agg(h.id))[1] as hub_id
  from public.grupos g2
  join public.hubs h on upper(g2.nome) like '%' || upper(h.sigla) || '%'
  where g2.hub_id is null
  group by g2.id
  having count(*) = 1
) m
where g.id = m.grupo_id;

-- ============================================================
-- Enforcement no banco: impede liberar um grupo em coleta de outro HUB.
-- Vale mesmo para gravacoes via API direta (contorna a validacao da UI).
-- Grupo sem hub_id (null) nao entra na regra (compatibilidade).
-- ============================================================
create or replace function public.validar_coleta_grupo_hub()
returns trigger
language plpgsql
as $$
declare
  v_grupo_hub uuid;
  v_coleta_hub uuid;
begin
  select hub_id into v_grupo_hub from public.grupos where id = new.grupo_id;
  select hub_id into v_coleta_hub from public.coletas where id = new.coleta_id;

  if v_grupo_hub is not null and v_coleta_hub is not null and v_grupo_hub <> v_coleta_hub then
    raise exception 'Grupo de outro HUB nao pode ser liberado nesta coleta.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validar_coleta_grupo_hub on public.coleta_grupos;
create trigger trg_validar_coleta_grupo_hub
  before insert or update on public.coleta_grupos
  for each row execute function public.validar_coleta_grupo_hub();
