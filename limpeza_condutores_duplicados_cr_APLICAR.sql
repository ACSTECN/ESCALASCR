-- ============================================================
-- APLICAR — Limpeza de condutores duplicados — CR / ESCALASCR
-- Rode no SQL Editor do Supabase (executa como postgres, sem RLS).
--
-- RODE SOMENTE DEPOIS de conferir limpeza_condutores_duplicados_cr_PREVIA.sql.
--
-- Criterio (conservador, igual a previa):
--   mesmo CPF (11 digitos) E mesmo nome normalizado.
-- SOBREVIVENTE = linha com agendamento (1), depois a que tem cidade (2),
-- depois o MENOR id (3). Assim o entregador agendado nunca some do
-- calendario e a linha mais completa e preservada.
--
-- O que faz, em uma unica transacao (qualquer erro => rollback total):
--   1) grava o mapa sobrevivente/duplicado em private.mapa_dup_cr
--   2) faz backup em private.bk_*_dup_cr (condutores + vinculos afetados)
--   3) redireciona os vinculos dos duplicados para o sobrevivente
--   4) remove vinculos em colisao (o sobrevivente ja tinha o mesmo)
--   5) apaga os condutores duplicados
--
-- Tabelas de vinculo tratadas: agendamentos, coleta_condutores,
-- grupo_condutores, portaria_condutores. As que ainda nao existirem
-- (migracoes 0018/0021 pendentes) sao ignoradas automaticamente.
--
-- Se existir algum FK com ON DELETE RESTRICT para condutores, o
-- DELETE falharia e a transacao inteira seria cancelada (sem perda).
-- ============================================================

begin;

create schema if not exists private;

-- ------------------------------------------------------------
-- 1) MAPA: sobrevivente (agendado > com cidade > menor id) x duplicados
-- ------------------------------------------------------------
drop table if exists private.mapa_dup_cr;
create table private.mapa_dup_cr as
with base as (
  select c.id, c.cidade_id,
         public.only_digits(c.cpf) as cpf_d,
         upper(regexp_replace(btrim(c.nome_completo), '\s+', ' ', 'g')) as nome_norm
  from public.condutores c
),
rn as (
  select b.id, b.cpf_d, b.nome_norm,
         row_number() over (
           partition by b.cpf_d, b.nome_norm
           order by (select count(*) from public.agendamentos a where a.condutor_id = b.id) desc,
                    (b.cidade_id is not null) desc,
                    b.id
         ) as r,
         count(*)      over (partition by b.cpf_d, b.nome_norm)             as qtd
  from base b
  where b.cpf_d is not null and length(b.cpf_d) = 11
)
select r.id as dup_id, s.id as survivor_id
from rn r
join rn s on s.cpf_d = r.cpf_d and s.nome_norm = r.nome_norm and s.r = 1
where r.id <> s.id and r.qtd > 1;

create unique index if not exists uq_mapa_dup_cr on private.mapa_dup_cr(dup_id);

-- ------------------------------------------------------------
-- 2) BACKUP
-- ------------------------------------------------------------
drop table if exists private.bk_condutores_dup_cr;
create table private.bk_condutores_dup_cr as
select c.*
from public.condutores c
join private.mapa_dup_cr m on m.dup_id = c.id;

-- ------------------------------------------------------------
-- 3) VINCULOS: backup -> remove colisoes -> redireciona
-- ------------------------------------------------------------
do $$
begin
  -- agendamentos (unique coleta_id, condutor_id) ---------------
  if to_regclass('public.agendamentos') is not null then
    execute 'drop table if exists private.bk_agendamentos_dup_cr';
    execute 'create table private.bk_agendamentos_dup_cr as
               select a.* from public.agendamentos a
               join private.mapa_dup_cr m on m.dup_id = a.condutor_id';

    -- Remove agendamentos do duplicado quando o survivor JA tem
    -- agendamento na mesma coleta.
    delete from public.agendamentos a
     using private.mapa_dup_cr m
     where a.condutor_id = m.dup_id
       and exists (select 1 from public.agendamentos b
                   where b.coleta_id = a.coleta_id
                     and b.condutor_id = m.survivor_id);

    -- Remove colisoes ENTRE duplicados do mesmo survivor na mesma
    -- coleta: mantem apenas 1 (confirmado > compareceu > demais,
    -- depois o mais recente). Sem isso, dois duplicados com
    -- agendamento na mesma coleta causariam unique violation no
    -- update abaixo.
    with ranked as (
      select a.id,
             row_number() over (
               partition by a.coleta_id, m.survivor_id
               order by case a.status
                          when 'confirmado' then 1
                          when 'compareceu' then 2
                          else 3
                        end,
                        a.created_at desc
             ) as rn
      from public.agendamentos a
      join private.mapa_dup_cr m on m.dup_id = a.condutor_id
    )
    delete from public.agendamentos a
     using ranked r
     where a.id = r.id and r.rn > 1;

    update public.agendamentos a
       set condutor_id = m.survivor_id
      from private.mapa_dup_cr m
     where a.condutor_id = m.dup_id;
  end if;

  -- coleta_condutores (unique coleta_id, condutor_id) ----------
  if to_regclass('public.coleta_condutores') is not null then
    execute 'drop table if exists private.bk_coleta_condutores_dup_cr';
    execute 'create table private.bk_coleta_condutores_dup_cr as
               select x.* from public.coleta_condutores x
               join private.mapa_dup_cr m on m.dup_id = x.condutor_id';

    delete from public.coleta_condutores x
     using private.mapa_dup_cr m
     where x.condutor_id = m.dup_id
       and exists (select 1 from public.coleta_condutores y
                   where y.coleta_id = x.coleta_id
                     and y.condutor_id = m.survivor_id);

    with ranked as (
      select x.id,
             row_number() over (
               partition by x.coleta_id, m.survivor_id
               order by x.id
             ) as rn
      from public.coleta_condutores x
      join private.mapa_dup_cr m on m.dup_id = x.condutor_id
    )
    delete from public.coleta_condutores x
     using ranked r
     where x.id = r.id and r.rn > 1;

    update public.coleta_condutores x
       set condutor_id = m.survivor_id
      from private.mapa_dup_cr m
     where x.condutor_id = m.dup_id;
  end if;

  -- grupo_condutores (unique grupo_id, condutor_id) ------------
  if to_regclass('public.grupo_condutores') is not null then
    execute 'drop table if exists private.bk_grupo_condutores_dup_cr';
    execute 'create table private.bk_grupo_condutores_dup_cr as
               select x.* from public.grupo_condutores x
               join private.mapa_dup_cr m on m.dup_id = x.condutor_id';

    delete from public.grupo_condutores x
     using private.mapa_dup_cr m
     where x.condutor_id = m.dup_id
       and exists (select 1 from public.grupo_condutores y
                   where y.grupo_id = x.grupo_id
                     and y.condutor_id = m.survivor_id);

    with ranked as (
      select x.id,
             row_number() over (
               partition by x.grupo_id, m.survivor_id
               order by x.id
             ) as rn
      from public.grupo_condutores x
      join private.mapa_dup_cr m on m.dup_id = x.condutor_id
    )
    delete from public.grupo_condutores x
     using ranked r
     where x.id = r.id and r.rn > 1;

    update public.grupo_condutores x
       set condutor_id = m.survivor_id
      from private.mapa_dup_cr m
     where x.condutor_id = m.dup_id;
  end if;

  -- portaria_condutores (unique portaria, condutor_id) ---------
  if to_regclass('public.portaria_condutores') is not null then
    execute 'drop table if exists private.bk_portaria_condutores_dup_cr';
    execute 'create table private.bk_portaria_condutores_dup_cr as
               select p.* from public.portaria_condutores p
               join private.mapa_dup_cr m on m.dup_id = p.condutor_id';

    delete from public.portaria_condutores p
     using private.mapa_dup_cr m
     where p.condutor_id = m.dup_id
       and exists (select 1 from public.portaria_condutores q
                   where q.portaria = p.portaria
                     and q.condutor_id = m.survivor_id);

    with ranked as (
      select p.id,
             row_number() over (
               partition by p.portaria, m.survivor_id
               order by p.id
             ) as rn
      from public.portaria_condutores p
      join private.mapa_dup_cr m on m.dup_id = p.condutor_id
    )
    delete from public.portaria_condutores p
     using ranked r
     where p.id = r.id and r.rn > 1;

    update public.portaria_condutores p
       set condutor_id = m.survivor_id
      from private.mapa_dup_cr m
     where p.condutor_id = m.dup_id;
  end if;
end $$;

-- ------------------------------------------------------------
-- 4) APAGA OS DUPLICADOS
-- ------------------------------------------------------------
delete from public.condutores c
 using private.mapa_dup_cr m
 where c.id = m.dup_id;

-- ------------------------------------------------------------
-- 5) VERIFICACAO (rode e confira antes do commit)
-- ------------------------------------------------------------
-- 5a) resumo
select
  (select count(*) from private.mapa_dup_cr)                as duplicados_removidos,
  (select count(distinct survivor_id) from private.mapa_dup_cr) as grupos_mesclados,
  (select count(*) from private.bk_condutores_dup_cr)       as linhas_backup,
  (select count(*) from public.condutores)                  as total_apos;

-- 5b) deve retornar 0 linhas
with base as (
  select public.only_digits(cpf) as cpf_d,
         upper(regexp_replace(btrim(nome_completo), '\s+', ' ', 'g')) as nome_norm
  from public.condutores
)
select cpf_d, nome_norm, count(*) as qtd
from base
where cpf_d is not null and length(cpf_d) = 11
group by cpf_d, nome_norm
having count(*) > 1;

commit;

-- ============================================================
-- REVERSAO (se precisar desfazer):
--   insert into public.condutores
--   select * from private.bk_condutores_dup_cr;
--   -- e repor os vinculos usando o id original guardado no backup:
--   update public.agendamentos a
--      set condutor_id = b.condutor_id
--     from private.bk_agendamentos_dup_cr b
--    where a.id = b.id;
--   -- (idem para coleta_condutores, grupo_condutores, portaria_condutores,
--   --  se os respectivos private.bk_*_dup_cr existirem)
-- ============================================================
