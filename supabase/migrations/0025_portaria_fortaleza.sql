-- Adiciona a portaria de Fortaleza (HFOR), com a mesma estrutura de
-- Belo Horizonte e Guarulhos. Apenas amplia o dominio permitido;
-- nao altera dados existentes nem as regras de agendamento.
alter table public.portaria_condutores
  drop constraint if exists portaria_condutores_portaria_check;

alter table public.portaria_condutores
  add constraint portaria_condutores_portaria_check
  check (portaria in ('belo_horizonte', 'guarulhos', 'fortaleza'));

comment on table public.portaria_condutores is
  'Status e dados operacionais de liberacao de condutores nas portarias de Belo Horizonte, Guarulhos e Fortaleza';
