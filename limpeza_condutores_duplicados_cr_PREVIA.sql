-- ============================================================
-- PREVIA (SOMENTE LEITURA) — Condutores duplicados — CR / ESCALASCR
-- Rode este arquivo no SQL Editor do Supabase. Ele NAO altera nada.
--
-- Causa dos duplicados: a importacao montava o indice de deduplicacao
-- com a listagem capada em 1.000 linhas do Supabase. Nomes depois do
-- corte (aprox. a partir de "NICOLAS...") nunca eram encontrados e
-- eram recriados a cada importacao.
--
-- Criterio de duplicidade usado aqui (conservador):
--   mesmo CPF (11 digitos)  E  mesmo nome normalizado.
-- Registros com mesmo CPF mas nome diferente sao apenas listados
-- para revisao manual (nao serao mesclados automaticamente).
--
-- SOBREVIVENTE: a linha mantida e escolhida nesta ordem:
--   1) a que TEM agendamento (o agendado nunca some do calendario);
--   2) a que tem cidade cadastrada;
--   3) o MENOR id (registro original).
-- As demais linhas do grupo sao mescladas nessa e removidas, com os
-- vinculos (agendamentos etc.) redirecionados para ela.
-- ============================================================


-- 1) RESUMO GERAL -------------------------------------------------
with base as (
  select c.id, c.created_at,
         public.only_digits(c.cpf) as cpf_d,
         upper(regexp_replace(btrim(c.nome_completo), '\s+', ' ', 'g')) as nome_norm
  from public.condutores c
),
grupos as (
  select cpf_d, nome_norm, count(*) as qtd
  from base
  where cpf_d is not null and length(cpf_d) = 11
  group by cpf_d, nome_norm
  having count(*) > 1
)
select
  (select count(*) from public.condutores)                     as total_condutores,
  (select count(*) from grupos)                                as grupos_duplicados,
  (select coalesce(sum(qtd), 0) from grupos)                   as linhas_envolvidas,
  (select coalesce(sum(qtd) - count(*), 0) from grupos)        as registros_a_remover;


-- 2) TOP 50 GRUPOS DUPLICADOS -----------------------------------
with base as (
  select c.id, c.created_at,
         public.only_digits(c.cpf) as cpf_d,
         upper(regexp_replace(btrim(c.nome_completo), '\s+', ' ', 'g')) as nome_norm
  from public.condutores c
)
select cpf_d as cpf, nome_norm as nome, count(*) as qtd,
       min(created_at) as primeira_criacao,
       max(created_at) as ultima_criacao
from base
where cpf_d is not null and length(cpf_d) = 11
group by cpf_d, nome_norm
having count(*) > 1
order by qtd desc, nome
limit 50;


-- 3) VINCULOS QUE SERAO REDIRECIONADOS --------------------------
with base as (
  select c.id, c.cidade_id, public.only_digits(c.cpf) as cpf_d,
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
         count(*) over (partition by b.cpf_d, b.nome_norm) as qtd
  from base b
  where b.cpf_d is not null and length(b.cpf_d) = 11
),
mapa as (
  select r.id as dup_id
  from rn r
  join rn s on s.cpf_d = r.cpf_d and s.nome_norm = r.nome_norm and s.r = 1
  where r.id <> s.id and r.qtd > 1
)
select 'agendamentos' as tabela, count(*) as vinculos
from public.agendamentos a where a.condutor_id in (select dup_id from mapa)
union all
select 'coleta_condutores', count(*)
from public.coleta_condutores x where x.condutor_id in (select dup_id from mapa)
union all
select 'grupo_condutores', count(*)
from public.grupo_condutores x where x.condutor_id in (select dup_id from mapa)
union all
select 'portaria_condutores', count(*)
from public.portaria_condutores x where x.condutor_id in (select dup_id from mapa);


-- 4) COLISOES QUE SERAO REMOVIDAS (nao redirecionadas) ----------
-- Onde o sobrevivente JA tem o mesmo vinculo, a linha do duplicado
-- e descartada (evita violar unique).
with base as (
  select c.id, c.cidade_id, public.only_digits(c.cpf) as cpf_d,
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
         count(*) over (partition by b.cpf_d, b.nome_norm) as qtd
  from base b
  where b.cpf_d is not null and length(b.cpf_d) = 11
),
mapa as (
  select r.id as dup_id, s.id as survivor_id
  from rn r
  join rn s on s.cpf_d = r.cpf_d and s.nome_norm = r.nome_norm and s.r = 1
  where r.id <> s.id and r.qtd > 1
)
select 'agendamentos' as tabela, count(*) as colisoes
from public.agendamentos a join mapa m on m.dup_id = a.condutor_id
where exists (select 1 from public.agendamentos b
              where b.coleta_id = a.coleta_id and b.condutor_id = m.survivor_id)
union all
select 'coleta_condutores', count(*)
from public.coleta_condutores x join mapa m on m.dup_id = x.condutor_id
where exists (select 1 from public.coleta_condutores y
              where y.coleta_id = x.coleta_id and y.condutor_id = m.survivor_id)
union all
select 'grupo_condutores', count(*)
from public.grupo_condutores x join mapa m on m.dup_id = x.condutor_id
where exists (select 1 from public.grupo_condutores y
              where y.grupo_id = x.grupo_id and y.condutor_id = m.survivor_id)
union all
select 'portaria_condutores', count(*)
from public.portaria_condutores x join mapa m on m.dup_id = x.condutor_id
where exists (select 1 from public.portaria_condutores y
              where y.portaria = x.portaria and y.condutor_id = m.survivor_id);


-- 5) MESMO CPF, NOME DIFERENTE (REVISAO MANUAL — nao mescla) -----
with base as (
  select public.only_digits(c.cpf) as cpf_d,
         upper(regexp_replace(btrim(c.nome_completo), '\s+', ' ', 'g')) as nome_norm
  from public.condutores c
)
select cpf_d as cpf, count(distinct cpf_d) as linhas,
       count(distinct nome_norm) as variacoes_de_nome,
       string_agg(distinct nome_norm, ' | ') as nomes
from base
where cpf_d is not null and length(cpf_d) = 11
group by cpf_d
having count(distinct nome_norm) > 1
order by variacoes_de_nome desc, cpf;


-- 6) GARANTIA DE AGENDAMENTOS (o que NAO pode sumir) -------------
-- Confere que nenhum entregador agendado desaparece do calendario.
--  - agendamentos_criados_por_duplicado: serao REDIRECIONADOS p/ sobrevivente
--  - colisoes_removidas: o sobrevivente JA tinha o mesmo agendamento nessa
--    coleta; a copia do duplicado e descartada (o agendamento permanece).
-- Resultado esperado: agendamentos_hoje - colisoes_agendamentos = agendamentos_apos.
with base as (
  select c.id,
         public.only_digits(c.cpf) as cpf_d,
         upper(regexp_replace(btrim(c.nome_completo), '\s+', ' ', 'g')) as nome_norm
  from public.condutores c
),
rn as (
  select b.id, b.cpf_d, b.nome_norm,
         row_number() over (
           partition by b.cpf_d, b.nome_norm
           order by (select count(*) from public.agendamentos a where a.condutor_id = b.id) desc,
                    b.id
         ) as r,
         count(*) over (partition by b.cpf_d, b.nome_norm) as qtd
  from base b
  where b.cpf_d is not null and length(b.cpf_d) = 11
),
mapa as (
  select r.id as dup_id, s.id as survivor_id
  from rn r
  join rn s on s.cpf_d = r.cpf_d and s.nome_norm = r.nome_norm and s.r = 1
  where r.id <> s.id and r.qtd > 1
),
colisoes as (
  select count(*) as n
  from public.agendamentos a
  join mapa m on m.dup_id = a.condutor_id
  where exists (select 1 from public.agendamentos b
                where b.coleta_id = a.coleta_id and b.condutor_id = m.survivor_id)
)
select
  (select count(*) from public.agendamentos)                    as agendamentos_hoje,
  (select count(*) from public.agendamentos a
     join mapa m on m.dup_id = a.condutor_id)                   as em_duplicados,
  (select n from colisoes)                                      as colisoes_removidas,
  (select count(*) from public.agendamentos) - (select n from colisoes) as agendamentos_apos;
