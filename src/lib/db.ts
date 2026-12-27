import { createClient } from '@supabase/supabase-js';
import { supabase, supabaseUrl, supabaseAnonKey } from '@/lib/supabase';
import { startOfWeek, addDays, formatISO } from 'date-fns';
import type {
  Cidade,
  Hub,
  Condutor,
  RotaFixa,
  Coleta,
  MetaColeta,
  Agendamento,
  Usuario,
  InteresseEntregador,
  StatusAgendamento,
  StatusInteresse,
  GmailStatus,
  Grupo,
  GrupoCondutor,
  EntregadorAgenda,
  PortariaCondutor,
  TipoPortaria,
} from '@/types';

// ============================================================
// CIDADES
// ============================================================
export const dbCidades = {
  list: () => supabase.from('cidades').select('*').order('nome'),
  listAtivas: () => supabase.from('cidades').select('*').eq('ativo', true).order('nome'),
  create: (data: Partial<Cidade>) => supabase.from('cidades').insert(data).select().single(),
  update: (id: string, data: Partial<Cidade>) =>
    supabase.from('cidades').update(data).eq('id', id).select().single(),
  remove: (id: string) => supabase.from('cidades').delete().eq('id', id),
};

// ============================================================
// HUBS
// ============================================================
export const dbHubs = {
  list: () =>
    supabase
      .from('hubs')
      .select('*, cidade:cidades(*)')
      .order('sigla'),
  listAtivos: () =>
    supabase
      .from('hubs')
      .select('*, cidade:cidades(*)')
      .eq('ativo', true)
      .order('sigla'),
  listByCidade: (cidadeId: string) =>
    supabase
      .from('hubs')
      .select('*, cidade:cidades(*)')
      .eq('cidade_id', cidadeId)
      .order('sigla'),
  create: (data: Partial<Hub>) => supabase.from('hubs').insert(data).select().single(),
  update: (id: string, data: Partial<Hub>) =>
    supabase.from('hubs').update(data).eq('id', id).select().single(),
  // Define/limpa o horário de corte do autoagendamento em vários HUBs de uma vez
  setHorarioCorte: (hubIds: string[], horario: string | null) =>
    supabase
      .from('hubs')
      .update({ horario_corte: horario })
      .in('id', hubIds)
      .select(),
  remove: (id: string) => supabase.from('hubs').delete().eq('id', id),
};

// ============================================================
// CONDUTORES
// ============================================================
export const dbCondutores = {
  list: async (search?: string) => {
    // Pagina toda a base. Sem isso o Supabase devolve apenas as 1.000 primeiras
    // linhas, e condutores fora do corte "desaparecem" das telas de agendamento.
    const pageSize = 1000;
    const rows: Condutor[] = [];
    for (let from = 0; ; from += pageSize) {
      let q = supabase
        .from('condutores')
        .select('*, cidade:cidades(*), hub:hubs(*), rota_fixa:rotas_fixas(*)')
        .order('nome_completo')
        .order('id')
        .range(from, from + pageSize - 1);
      if (search) {
        q = q.or(`nome_completo.ilike.%${search}%, telefone.ilike.%${search}%, cpf.ilike.%${search}%, observacoes.ilike.%${search}%`);
      }
      const { data, error } = await q;
      if (error) return { data: null, error };
      rows.push(...((data || []) as Condutor[]));
      if (!data || data.length < pageSize) break;
    }
    return { data: rows, error: null };
  },
  listAllForMatching: async () => {
    const pageSize = 1000;
    const rows: Pick<Condutor, 'id' | 'nome_completo' | 'cpf' | 'tem_senha_magalog'>[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from('condutores')
        .select('id, nome_completo, cpf, tem_senha_magalog')
        .order('nome_completo')
        .order('id')
        .range(from, from + pageSize - 1);
      if (error) return { data: null, error };
      rows.push(
        ...((data || []) as Pick<Condutor, 'id' | 'nome_completo' | 'cpf' | 'tem_senha_magalog'>[])
      );
      if (!data || data.length < pageSize) break;
    }
    return { data: rows, error: null };
  },
  listAll: async () => {
    // Pagina toda a base. Usado na deduplicação da importação, que antes sofria
    // com o limite de 1.000 linhas do Supabase (registros após o corte nunca
    // eram encontrados e acabavam recriados a cada importação).
    const pageSize = 1000;
    const rows: Condutor[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from('condutores')
        .select('*')
        .order('nome_completo')
        .order('id')
        .range(from, from + pageSize - 1);
      if (error) return { data: null, error };
      rows.push(...((data || []) as Condutor[]));
      if (!data || data.length < pageSize) break;
    }
    return { data: rows, error: null };
  },
  listAtivos: async () => {
    // Idem list(): pagina toda a base de ativos para não perder registros
    // fora das 1.000 primeiras linhas (dropdown de agendamento, importação).
    const pageSize = 1000;
    const rows: Condutor[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from('condutores')
        .select('*, cidade:cidades(*), hub:hubs(*), rota_fixa:rotas_fixas(*)')
        .eq('status', 'ativo')
        .order('nome_completo')
        .order('id')
        .range(from, from + pageSize - 1);
      if (error) return { data: null, error };
      rows.push(...((data || []) as Condutor[]));
      if (!data || data.length < pageSize) break;
    }
    return { data: rows, error: null };
  },
  create: (data: Partial<Condutor>) =>
    supabase.from('condutores').insert(data).select().single(),
  update: (id: string, data: Partial<Condutor>) =>
    supabase.from('condutores').update(data).eq('id', id).select().single(),
  remove: (id: string) => supabase.from('condutores').delete().eq('id', id),
  bulkCreate: (data: Partial<Condutor>[]) =>
    supabase.from('condutores').insert(data).select(),
  bulkSetSenhaMagalog: (ids: string[], temSenha: boolean) =>
    supabase.from('condutores').update({ tem_senha_magalog: temSenha }).in('id', ids),
  findByCpf: async (cpf: string) => {
    const { data, error } = await supabase
      .from('condutores')
      .select('*')
      .eq('cpf', cpf)
      .limit(1);
    return { data: data && data.length > 0 ? (data[0] as Condutor) : null, error };
  },
};

// ============================================================
// PORTARIAS
// ============================================================
export const dbPortarias = {
  list: (portaria?: TipoPortaria) => {
    let q = supabase
      .from('portaria_condutores')
      .select('*, condutor:condutores(id, nome_completo, cpf)')
      .order('nome');
    if (portaria) q = q.eq('portaria', portaria);
    return q;
  },
  listAll: async (portaria?: TipoPortaria) => {
    const pageSize = 1000;
    const rows: PortariaCondutor[] = [];
    for (let from = 0; ; from += pageSize) {
      let q = supabase
        .from('portaria_condutores')
        .select('*, condutor:condutores(id, nome_completo, cpf)')
        .order('nome')
        .order('id')
        .range(from, from + pageSize - 1);
      if (portaria) q = q.eq('portaria', portaria);
      const { data, error } = await q;
      if (error) return { data: null, error };
      rows.push(...((data || []) as PortariaCondutor[]));
      if (!data || data.length < pageSize) break;
    }
    return { data: rows, error: null };
  },
  create: (data: Partial<PortariaCondutor>) =>
    supabase.from('portaria_condutores').insert(data).select().single(),
  update: (id: string, data: Partial<PortariaCondutor>) =>
    supabase.from('portaria_condutores').update(data).eq('id', id).select().single(),
};

// ============================================================
// ROTAS FIXAS
// ============================================================
export const dbRotasFixas = {
  list: () =>
    supabase
      .from('rotas_fixas')
      .select('*, hub:hubs(*), condutores:condutores(id)')
      .order('sigla'),
  listAtivas: () =>
    supabase
      .from('rotas_fixas')
      .select('*, hub:hubs(*)')
      .eq('ativo', true)
      .order('sigla'),
  create: (data: Partial<RotaFixa>) =>
    supabase.from('rotas_fixas').insert(data).select().single(),
  update: (id: string, data: Partial<RotaFixa>) =>
    supabase.from('rotas_fixas').update(data).eq('id', id).select().single(),
  remove: (id: string) => supabase.from('rotas_fixas').delete().eq('id', id),
  listCondutores: (rotaId: string) =>
    supabase
      .from('condutores')
      .select('*, cidade:cidades(*), hub:hubs(*)')
      .eq('rota_fixa_id', rotaId)
      .order('nome_completo'),
};

// ============================================================
// COLETAS
// ============================================================

// Recalcula o campo "liberado" da coleta a partir dos grupos e dos
// entregadores liberados individualmente.
const sincronizarLiberacao = async (coletaId: string) => {
  const [gruposRes, condutoresRes] = await Promise.all([
    supabase.from('coleta_grupos').select('id', { count: 'exact', head: true }).eq('coleta_id', coletaId),
    supabase.from('coleta_condutores').select('id', { count: 'exact', head: true }).eq('coleta_id', coletaId),
  ]);

  const liberado = (gruposRes.count || 0) > 0 || (condutoresRes.count || 0) > 0;

  return supabase
    .from('coletas')
    .update({
      liberado,
      liberado_em: liberado ? new Date().toISOString() : null,
    })
    .eq('id', coletaId)
    .select()
    .single();
};

export const dbColetas = {
  listByDateRange: (startDate: string, endDate: string) =>
    supabase
      .from('coletas')
      .select(
        `*,
         hub:hubs(*, cidade:cidades(*)),
         grupos:coleta_grupos(grupo_id),
         condutores:coleta_condutores(condutor_id, condutor:condutores(id, nome_completo, cpf)),
         agendamentos:agendamentos(*, condutor:condutores(*, rota_fixa:rotas_fixas(*)))`
      )
      .gte('data_coleta', startDate)
      .lte('data_coleta', endDate)
      .order('data_coleta', { ascending: true })
      .order('horario', { ascending: true }),

  listByDate: (date: string) =>
    supabase
      .from('coletas')
      .select(
        `*,
         hub:hubs(*, cidade:cidades(*)),
         grupos:coleta_grupos(grupo_id),
         condutores:coleta_condutores(condutor_id, condutor:condutores(id, nome_completo, cpf)),
         agendamentos:agendamentos(*, condutor:condutores(*, rota_fixa:rotas_fixas(*)))`
      )
      .eq('data_coleta', date)
      .order('horario'),

  get: (id: string) =>
    supabase
      .from('coletas')
      .select(
        `*,
         hub:hubs(*, cidade:cidades(*)),
         grupos:coleta_grupos(grupo_id),
         condutores:coleta_condutores(condutor_id, condutor:condutores(id, nome_completo, cpf)),
         agendamentos:agendamentos(*, condutor:condutores(*, rota_fixa:rotas_fixas(*)))`
      )
      .eq('id', id)
      .single(),

  create: (data: Partial<Coleta>) =>
    supabase.from('coletas').insert(data).select().single(),

  update: (id: string, data: Partial<Coleta>) =>
    supabase.from('coletas').update(data).eq('id', id).select().single(),

  // Trava/libera as vagas de todas as coletas de um HUB a partir de uma data
  setTravarVagasByHub: (hubId: string, travar: boolean, fromDate?: string) => {
    let query = supabase.from('coletas').update({ travar_vagas: travar }).eq('hub_id', hubId);
    if (fromDate) query = query.gte('data_coleta', fromDate);
    return query;
  },

  remove: (id: string) => supabase.from('coletas').delete().eq('id', id),

  // Grupos liberados para esta coleta (elegibilidade do entregador)
  listGrupos: (coletaId: string) =>
    supabase
      .from('coleta_grupos')
      .select('grupo_id, grupo:grupos(id, nome)')
      .eq('coleta_id', coletaId),

  // Libera/bloqueia a coleta para um conjunto de grupos
  setGruposLiberados: async (coletaId: string, grupoIds: string[]) => {
    await supabase.from('coleta_grupos').delete().eq('coleta_id', coletaId);

    if (grupoIds.length > 0) {
      const { error } = await supabase
        .from('coleta_grupos')
        .insert(grupoIds.map((grupo_id) => ({ coleta_id: coletaId, grupo_id })));
      if (error) return { error };
    }

    return sincronizarLiberacao(coletaId);
  },

  // Libera/bloqueia a coleta para entregadores específicos (além dos grupos)
  setCondutoresLiberados: async (coletaId: string, condutorIds: string[]) => {
    await supabase.from('coleta_condutores').delete().eq('coleta_id', coletaId);

    if (condutorIds.length > 0) {
      const { error } = await supabase
        .from('coleta_condutores')
        .insert(condutorIds.map((condutor_id) => ({ coleta_id: coletaId, condutor_id })));
      if (error) return { error };
    }

    return sincronizarLiberacao(coletaId);
  },

  // Entregadores liberados individualmente em uma coleta
  listCondutoresLiberados: (coletaId: string) =>
    supabase
      .from('coleta_condutores')
      .select('condutor_id, condutor:condutores(id, nome_completo, cpf)')
      .eq('coleta_id', coletaId),

  // Remove coletas que correspondem a uma meta (mesmo hub, dia da semana e horário)
  removeByMetaCriteria: async (hubId: string, diaSemana: number, horario: string) => {
    // Busca as coletas do hub e horário que caem no dia da semana especificado
    const { data: coletas } = await supabase
      .from('coletas')
      .select('id, data_coleta')
      .eq('hub_id', hubId)
      .eq('horario', horario);

    if (!coletas || coletas.length === 0) return { error: null };

    const idsParaRemover = coletas
      .filter((c) => {
        const dow = new Date(c.data_coleta).getDay();
        return dow === diaSemana;
      })
      .map((c) => c.id);

    if (idsParaRemover.length === 0) return { error: null };

    return supabase.from('coletas').delete().in('id', idsParaRemover);
  },

  removeByMetaCriteriaInRange: async (
    hubId: string,
    diaSemana: number,
    horario: string,
    startDate: string,
    endDate: string
  ) => {
    const { data: coletas } = await supabase
      .from('coletas')
      .select('id, data_coleta')
      .eq('hub_id', hubId)
      .eq('horario', horario)
      .gte('data_coleta', startDate)
      .lte('data_coleta', endDate);

    if (!coletas || coletas.length === 0) return { error: null };

    const idsParaRemover = coletas
      .filter((c) => {
        const dow = new Date(c.data_coleta).getDay();
        return dow === diaSemana;
      })
      .map((c) => c.id);

    if (idsParaRemover.length === 0) return { error: null };

    return supabase.from('coletas').delete().in('id', idsParaRemover);
  },

  removeEmptyByMetaCriteriaInRange: async (
    hubId: string,
    diaSemana: number,
    horario: string,
    startDate: string,
    endDate: string
  ) => {
    const { data: coletas } = await supabase
      .from('coletas')
      .select('id, data_coleta, agendamentos:agendamentos(id)')
      .eq('hub_id', hubId)
      .eq('horario', horario)
      .gte('data_coleta', startDate)
      .lte('data_coleta', endDate);

    if (!coletas || coletas.length === 0) return { error: null };

    const idsParaRemover = coletas
      .filter((c) => {
        const dow = new Date(c.data_coleta).getDay();
        const semAgendamentos = !c.agendamentos || c.agendamentos.length === 0;
        return dow === diaSemana && semAgendamentos;
      })
      .map((c) => c.id);

    if (idsParaRemover.length === 0) return { error: null };

    return supabase.from('coletas').delete().in('id', idsParaRemover);
  },
};

// ============================================================
// METAS COLETAS (recorrentes)
// ============================================================
export const dbMetas = {
  list: () =>
    supabase
      .from('metas_coletas')
      .select('*, hub:hubs(*, cidade:cidades(*))')
      .order('dia_semana')
      .order('horario'),
  listByHub: (hubId: string) =>
    supabase.from('metas_coletas').select('*').eq('hub_id', hubId),
  create: (data: Partial<MetaColeta>) =>
    supabase.from('metas_coletas').insert(data).select().single(),
  update: (id: string, data: Partial<MetaColeta>) =>
    supabase.from('metas_coletas').update(data).eq('id', id).select().single(),
  remove: (id: string) => supabase.from('metas_coletas').delete().eq('id', id),

  // Trava/libera as vagas de todas as metas (turnos) de um HUB
  setTravarVagasByHub: (hubId: string, travar: boolean) =>
    supabase.from('metas_coletas').update({ travar_vagas: travar }).eq('hub_id', hubId),

  gerarRecorrentes: (hubId?: string, startDate?: string, endDate?: string) => {
    const inicio = startDate || formatISO(startOfWeek(new Date(), { weekStartsOn: 1 }), { representation: 'date' });
    const fim = endDate || formatISO(addDays(new Date(), 30), { representation: 'date' });
    return supabase.rpc('gerar_coletas_recorrentes', {
      p_hub_id: hubId || null,
      p_data_inicio: inicio,
      p_data_fim: fim,
    });
  },
};

// ============================================================
// AGENDAMENTOS
// ============================================================
export const dbAgendamentos = {
  listByColeta: (coletaId: string) =>
    supabase
      .from('agendamentos')
      .select('*, condutor:condutores(*, rota_fixa:rotas_fixas(*))')
      .eq('coleta_id', coletaId)
      .order('created_at'),

  listByDateRange: (startDate: string, endDate: string) =>
    supabase
      .from('agendamentos')
      .select('*, coleta:coletas(*, hub:hubs(*)), condutor:condutores(*, rota_fixa:rotas_fixas(*))')
      .gte('coleta.data_coleta', startDate)
      .lte('coleta.data_coleta', endDate),

  // Historico de agendamentos (quem, status, horario e origem) por periodo da coleta
  listHistorico: (startDate: string, endDate: string, limit = 3000) =>
    supabase
      .from('agendamentos')
      .select('id, status, origem, created_at, updated_at, created_by, coleta:coletas(id, data_coleta, horario, hub:hubs(id, sigla, nome)), condutor:condutores(id, nome_completo, cpf)')
      .gte('coleta.data_coleta', startDate)
      .lte('coleta.data_coleta', endDate)
      .order('created_at', { ascending: false })
      .limit(limit),

  create: (data: Partial<Agendamento>) =>
    supabase.from('agendamentos').insert(data).select().single(),

  createMany: (data: Partial<Agendamento>[]) =>
    supabase.from('agendamentos').insert(data).select(),

  updateStatus: (id: string, status: StatusAgendamento) =>
    supabase.from('agendamentos').update({ status }).eq('id', id).select().single(),

  bulkUpdateStatus: (ids: string[], status: StatusAgendamento) =>
    supabase.from('agendamentos').update({ status }).in('id', ids),

  bulkRemove: (ids: string[]) =>
    supabase.from('agendamentos').delete().in('id', ids),

  remove: (id: string) => supabase.from('agendamentos').delete().eq('id', id),
};

// ============================================================
// INTERESSES DE ENTREGADOR (lista de espera)
// ============================================================
export const dbInteresses = {
  list: () =>
    supabase
      .from('interesses_entregador')
      .select('*, hub:hubs(*, cidade:cidades(*))')
      .order('data_interesse', { ascending: true })
      .order('created_at', { ascending: false }),

  // Insert sem representação: o link público (anon) não tem permissão de SELECT
  create: (data: Partial<InteresseEntregador>) =>
    supabase.from('interesses_entregador').insert(data),

  updateStatus: (id: string, status: StatusInteresse, observacao?: string | null) =>
    supabase
      .from('interesses_entregador')
      .update(observacao === undefined ? { status } : { status, observacao })
      .eq('id', id)
      .select()
      .single(),

  remove: (id: string) => supabase.from('interesses_entregador').delete().eq('id', id),
};

// ============================================================
// GRUPOS DE ENTREGADORES (eligibilidade para auto-agendamento)
// ============================================================
export const dbGrupos = {
  list: () =>
    supabase
      .from('grupos')
      .select('*, hub:hubs(*), vinculos:grupo_condutores(condutor_id, condutor:condutores(nome_completo, cpf))')
      .order('nome'),

  listAtivos: () =>
    supabase.from('grupos').select('*, hub:hubs(*)').eq('ativo', true).order('nome'),

  create: (data: Partial<Grupo>) =>
    supabase.from('grupos').insert(data).select().single(),

  update: (id: string, data: Partial<Grupo>) =>
    supabase.from('grupos').update(data).eq('id', id).select().single(),

  remove: (id: string) => supabase.from('grupos').delete().eq('id', id),

  listCondutores: (grupoId: string) =>
    supabase
      .from('grupo_condutores')
      .select('*, condutor:condutores(*, hub:hubs(*))')
      .eq('grupo_id', grupoId),

  addCondutores: (grupoId: string, condutorIds: string[]) =>
    supabase
      .from('grupo_condutores')
      .upsert(
        condutorIds.map((condutor_id) => ({ grupo_id: grupoId, condutor_id })),
        { onConflict: 'grupo_id,condutor_id', ignoreDuplicates: true }
      ),

  removeCondutor: (grupoId: string, condutorId: string) =>
    supabase
      .from('grupo_condutores')
      .delete()
      .eq('grupo_id', grupoId)
      .eq('condutor_id', condutorId),

  removeCondutores: (grupoId: string, condutorIds: string[]) =>
    supabase
      .from('grupo_condutores')
      .delete()
      .eq('grupo_id', grupoId)
      .in('condutor_id', condutorIds),

  removeAllCondutores: (grupoId: string) =>
    supabase.from('grupo_condutores').delete().eq('grupo_id', grupoId),
};

// ============================================================
// LINK PUBLICO DO ENTREGADOR (auto-agendamento)
// ============================================================
export const dbEntregador = {
  agenda: (nome: string, cpf: string, telefone: string) =>
    supabase.rpc('entregador_agenda', {
      p_nome: nome,
      p_cpf: cpf,
      p_telefone: telefone,
    }),

  agendar: (cpf: string, coletaId: string, comIntegracao: boolean) =>
    supabase.rpc('entregador_agendar', {
      p_cpf: cpf,
      p_coleta_id: coletaId,
      p_com_integracao: comIntegracao,
    }),

  listaEspera: (nome: string, cpf: string, telefone: string, coletaId: string) =>
    supabase.rpc('entregador_lista_espera', {
      p_nome: nome,
      p_cpf: cpf,
      p_telefone: telefone,
      p_coleta_id: coletaId,
    }),
};

export type { EntregadorAgenda, Grupo, GrupoCondutor };

// ============================================================
// USUÁRIOS
// ============================================================
// Chama uma Edge Function de gestão de usuários com timeout e leitura tolerante de resposta.
const chamarFuncaoUsuario = async (
  nomeFuncao: string,
  body: Record<string, unknown>,
  mensagemPadrao: string
) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const { data: session } = await supabase.auth.getSession();
    const token = session.session?.access_token;
    if (!token) {
      return { data: null, error: new Error('Sessão expirada. Entre novamente para continuar.') };
    }

    const res = await fetch(`${supabaseUrl}/functions/v1/${nomeFuncao}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const texto = await res.text();
    let json: any = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }

    if (!res.ok) {
      const detalhe = json?.error || json?.message || texto?.slice(0, 200);
      if (res.status === 404) {
        return {
          data: null,
          error: new Error(
            'A função de gestão de usuários não está publicada no Supabase (404). Publique a Edge Function e tente novamente.'
          ),
        };
      }
      if (res.status === 401 || res.status === 403) {
        return {
          data: null,
          error: new Error(json ?? 'Sem permissão para esta ação. Confirme se seu perfil é admin.'),
        };
      }
      return { data: null, error: new Error(detalhe || mensagemPadrao) };
    }

    return { data: json, error: null };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { data: null, error: new Error('A operação demorou demais e foi cancelada. Tente novamente.') };
    }
    return {
      data: null,
      error: new Error(err?.message || 'Falha de conexão com o Supabase. Verifique sua internet.'),
    };
  } finally {
    clearTimeout(timeout);
  }
};

const criarUsuarioSemFuncao = async (data: {
  email: string;
  password: string;
  nome: string;
  perfil: string;
}) => {
  const clienteCadastro = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { data: criado, error } = await clienteCadastro.auth.signUp({
    email: data.email,
    password: data.password,
    options: {
      data: {
        nome: data.nome,
        perfil: data.perfil,
      },
    },
  });

  if (error) {
    return { data: null, error };
  }

  return {
    data: {
      id: criado.user?.id,
      email: data.email,
      nome: data.nome,
      perfil: data.perfil,
    },
    error: null,
  };
};

export const dbUsuarios = {
  list: () => supabase.from('usuarios').select('*').order('nome'),
  get: (id: string) => supabase.from('usuarios').select('*').eq('id', id).single(),
  update: (id: string, data: Partial<Usuario>) =>
    supabase.from('usuarios').update(data).eq('id', id).select().single(),

  // Cria usuário via Edge Function (precisa de service_role)
  create: async (data: { email: string; password: string; nome: string; perfil: string }) => {
    const { data: json, error } = await chamarFuncaoUsuario(
      'create-user',
      data,
      'Erro ao criar usuário'
    );
    if (error) {
      if (
        /não está publicada no Supabase \(404\)/i.test(error.message) ||
        /failed to fetch/i.test(error.message) ||
        /falha de conexão/i.test(error.message) ||
        /network/i.test(error.message) ||
        /load failed/i.test(error.message)
      ) {
        return criarUsuarioSemFuncao(data);
      }
      return { data: null, error };
    }
    return { data: json?.user ?? json, error: null };
  },

  // Remove usuário. Tenta primeiro a RPC no banco (excluir_usuario), que não
  // depende de Edge Function publicada; se ela não existir, cai para a função.
  remove: async (id: string) => {
    const { error: rpcError } = await supabase.rpc('excluir_usuario', { p_id: id });
    if (!rpcError) {
      return { data: { success: true }, error: null };
    }

    // RPC ausente (migração 0026 pendente) -> tenta a Edge Function.
    const rpcIndisponivel = /could not find the function|does not exist|schema cache/i.test(
      rpcError.message || ''
    );
    if (!rpcIndisponivel) {
      return { data: null, error: new Error(rpcError.message) };
    }

    const { data: json, error } = await chamarFuncaoUsuario(
      'delete-user',
      { id },
      'Erro ao excluir usuário'
    );
    if (error) {
      return {
        data: null,
        error: new Error(
          'Não foi possível excluir o usuário. Rode a migração 0026 no Supabase ou publique a Edge Function delete-user.'
        ),
      };
    }
    return { data: json, error: null };
  },

  // Redefine a senha de um usuário existente via Edge Function (precisa de service_role)
  resetPassword: async (id: string, password: string) => {
    const { data: json, error } = await chamarFuncaoUsuario(
      'reset-password',
      { id, password },
      'Erro ao redefinir senha'
    );
    if (error) return { data: null, error };
    return { data: json, error: null };
  },
};

// Reset de senha SEM login (tela "Esqueceu senha").
// O codigo de acesso e validado no servidor (Edge Function reset-password-public).
// Sem novaSenha -> apenas verifica/valida. Com novaSenha -> redefine.
export const resetSenhaEsquecida = async (
  email: string,
  codigo: string,
  novaSenha?: string
): Promise<{ data: { success?: boolean; verificado?: boolean; redefinido?: boolean; nome?: string | null } | null; error: Error | null }> => {
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/reset-password-public`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${supabaseAnonKey}`,
      },
      body: JSON.stringify({ email, codigo, novaSenha }),
    });

    const texto = await res.text();
    let json: any = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }

    if (!res.ok) {
      if (res.status === 404) {
        return {
          data: null,
          error: new Error(
            'A função de reset não está publicada no Supabase (404). Publique a Edge Function reset-password-public.'
          ),
        };
      }
      return {
        data: null,
        error: new Error(json?.error || json?.message || 'Não foi possível redefinir a senha.'),
      };
    }

    return { data: json, error: null };
  } catch (err: any) {
    return {
      data: null,
      error: new Error(err?.message || 'Falha de conexão com o Supabase. Verifique sua internet.'),
    };
  }
};

// ============================================================
// MENSAGENS MAGALOG (Gmail API)
// ============================================================
// Chama uma Edge Function autenticada com o token do usuário logado.
const chamarEdge = async <T,>(
  nomeFuncao: string,
  body: Record<string, unknown> = {},
  timeoutMs = 60000
): Promise<{ data: T | null; error: Error | null }> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const { data: session } = await supabase.auth.getSession();
    const token = session.session?.access_token;
    if (!token) {
      return { data: null, error: new Error('Sessão expirada. Entre novamente para continuar.') };
    }

    const res = await fetch(`${supabaseUrl}/functions/v1/${nomeFuncao}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const texto = await res.text();
    let json: any = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }

    if (!res.ok) {
      if (res.status === 404) {
        return {
          data: null,
          error: new Error(
            'A integração Gmail não está publicada no Supabase (404). Publique as Edge Functions e tente novamente.'
          ),
        };
      }
      if (res.status === 401 || res.status === 403) {
        return { data: null, error: new Error(json?.error || 'Sem permissão para esta ação.') };
      }
      return { data: null, error: new Error(json?.error || json?.message || `Erro ${res.status}`) };
    }

    return { data: json as T, error: null };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { data: null, error: new Error('A operação demorou demais e foi cancelada. Tente novamente.') };
    }
    return {
      data: null,
      error: new Error(err?.message || 'Falha de conexão. Verifique sua internet.'),
    };
  } finally {
    clearTimeout(timeout);
  }
};

export const dbMensagensMagalog = {
  list: () =>
    supabase
      .from('mensagens_magalog')
      .select('*')
      .order('recebido_em', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }),

  listComSenhaParaImportacao: async () => {
    const pageSize = 1000;
    const mensagens: {
      nome: string | null;
      cpf: string | null;
    }[] = [];
    let from = 0;

    while (true) {
      const { data, error } = await supabase
        .from('mensagens_magalog')
        .select('nome, cpf')
        .in('tipo', ['novo_condutor', 'reenvio_senha'])
        .not('senha', 'is', null)
        .neq('senha', '')
        .order('id', { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) return { data: null, error };
      mensagens.push(...((data || []) as typeof mensagens));
      if (!data || data.length < pageSize) break;
      from += pageSize;
    }

    return { data: mensagens, error: null };
  },

  countNaoLidas: () =>
    supabase.from('mensagens_magalog').select('id', { count: 'exact', head: true }).eq('lida', false),

  marcarLida: (id: string, lida = true) =>
    supabase.from('mensagens_magalog').update({ lida }).eq('id', id).select().single(),

  marcarTodasLidas: () =>
    supabase.from('mensagens_magalog').update({ lida: true }).eq('lida', false).select('id'),

  remove: (id: string) => supabase.from('mensagens_magalog').delete().eq('id', id),

  removeMany: (ids: string[]) => supabase.from('mensagens_magalog').delete().in('id', ids),
};

export interface GmailSyncResultado {
  success: boolean;
  query: string;
  backfill: boolean;
  encontradas: number;
  processadas: number;
  novas: number;
  atualizadas: number;
  erros: string[];
  restantes: boolean;
  total_mensagens: number;
}

export const dbGmail = {
  status: () => chamarEdge<GmailStatus>('gmail-status'),
  gerarUrlAutorizacao: () => chamarEdge<{ url: string }>('gmail-auth-url'),
  sincronizar: () => chamarEdge<GmailSyncResultado>('gmail-sync', {}),
  // Varredura completa do histórico (retomável: chamar de novo continua de onde parou)
  importarHistorico: (reiniciar = false) =>
    chamarEdge<GmailSyncResultado>('gmail-sync', { backfill: true, reiniciar }, 180000),
  desconectar: () => chamarEdge<{ success: boolean }>('gmail-disconnect'),
};

// ============================================================
// HISTÓRICO
// ============================================================
export const dbHistorico = {
  list: (limit = 100) =>
    supabase
      .from('historico_alteracoes')
      .select('*, usuario:usuarios(nome, email)')
      .order('created_at', { ascending: false })
      .limit(limit),
  listByEntidade: (entidade: string, entidadeId: string) =>
    supabase
      .from('historico_alteracoes')
      .select('*, usuario:usuarios(nome, email)')
      .eq('entidade', entidade)
      .eq('entidade_id', entidadeId)
      .order('created_at', { ascending: false }),
};

// ============================================================
// CONFIGURAÇÕES
// ============================================================
export const dbConfig = {
  get: (chave: string) =>
    supabase.from('configuracoes').select('*').eq('chave', chave).single(),
  update: (chave: string, valor: unknown) =>
    supabase.from('configuracoes').update({ valor }).eq('chave', chave).select().single(),
  list: () => supabase.from('configuracoes').select('*'),
};

// ============================================================
// HELPERS
// ============================================================
export const calcColetaStats = (coleta: Coleta) => {
  const ativos = (coleta.agendamentos || []).filter((a) => a.status !== 'cancelado');
  const agendados = ativos.length;
  const confirmados = ativos.filter((a) => a.status === 'confirmado').length;
  const meta = coleta.meta || 0;
  const vagas = Math.max(meta - agendados, 0);
  const ocupacao = meta > 0 ? Math.round((confirmados / meta) * 100) : 0;
  return { agendados, confirmados, vagas, ocupacao };
};
