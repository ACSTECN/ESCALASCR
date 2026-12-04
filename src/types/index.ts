// Tipos do banco de dados
export type PerfilUsuario = 'admin' | 'supervisor' | 'operador' | 'visualizador';

export type StatusAgendamento =
  | 'agendado'
  | 'confirmado'
  | 'compareceu'
  | 'ausente'
  | 'cancelado'
  | 'concluido';

export type StatusColeta = 'programada' | 'em_andamento' | 'finalizada' | 'cancelada';
export type TipoPortaria = 'belo_horizonte' | 'guarulhos' | 'fortaleza';

export interface Cidade {
  id: string;
  nome: string;
  estado: string | null;
  ativo: boolean;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface Hub {
  id: string;
  sigla: string;
  nome: string;
  cidade_id: string;
  ativo: boolean;
  // Horário limite (na véspera da coleta) para o autoagendamento. null = sem corte.
  horario_corte: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  // joined
  cidade?: Cidade;
}

export interface RotaFixa {
  id: string;
  sigla: string;
  nome: string | null;
  hub_id: string | null;
  ativo: boolean;
  observacao: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  // joined
  hub?: Hub;
  condutores_count?: number;
}

export interface Condutor {
  id: string;
  nome_completo: string;
  cpf: string | null;
  tem_senha_magalog: boolean;
  telefone: string | null;
  fez_integracao: boolean | null;
  cidade_id: string | null;
  hub_id: string | null;
  rota_fixa_id: string | null;
  status: string;
  observacoes: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  // joined
  cidade?: Cidade;
  hub?: Hub;
  rota_fixa?: RotaFixa | null;
}

export interface PortariaCondutor {
  id: string;
  portaria: TipoPortaria;
  condutor_id: string | null;
  nome: string;
  cpf: string | null;
  transportadora: string | null;
  local: string | null;
  cargo: string | null;
  agencia: string | null;
  status: string | null;
  aprovacao: string | null;
  data_envio: string | null;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
  condutor?: Pick<Condutor, 'id' | 'nome_completo' | 'cpf'> | null;
}

export interface Coleta {
  id: string;
  hub_id: string;
  data_coleta: string;
  horario: string;
  meta: number;
  status: StatusColeta;
  liberado: boolean;
  liberado_em: string | null;
  travar_vagas: boolean;
  is_demo: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // joined
  hub?: Hub;
  agendamentos?: Agendamento[];
  grupos?: { grupo_id: string }[];
  // entregadores liberados individualmente (elegibilidade direta)
  condutores?: {
    condutor_id: string;
    condutor?: { id: string; nome_completo: string; cpf: string | null };
  }[];
  // calculado
  agendados_count?: number;
  vagas_disponiveis?: number;
  ocupacao?: number;
}

export interface MetaColeta {
  id: string;
  hub_id: string;
  dia_semana: number;
  horario: string;
  meta: number;
  ativo: boolean;
  travar_vagas: boolean;
  created_at: string;
  updated_at: string;
  hub?: Hub;
}

export interface Agendamento {
  id: string;
  coleta_id: string;
  condutor_id: string;
  status: StatusAgendamento;
  is_demo: boolean;
  origem?: 'agente' | 'sistema';
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // joined
  condutor?: Condutor;
  coleta?: Coleta;
}

export type StatusInteresse = 'pendente' | 'aprovado' | 'recusado';

export interface InteresseEntregador {
  id: string;
  nome: string;
  cpf: string;
  telefone: string | null;
  fez_integracao: boolean | null;
  hub_id: string;
  data_interesse: string;
  status: StatusInteresse;
  observacao: string | null;
  created_at: string;
  updated_at: string;
  // joined
  hub?: Hub;
}

// ============================================================
// GRUPOS DE ENTREGADORES (elegibilidade para auto-agendamento)
// ============================================================
export interface Grupo {
  id: string;
  nome: string;
  ativo: boolean;
  observacao: string | null;
  hub_id: string | null;
  created_at: string;
  updated_at: string;
  // joined
  hub?: Hub | null;
  vinculos?: {
    condutor_id: string;
    condutor?: { nome_completo: string; cpf: string | null } | null;
  }[];
  condutores_count?: number;
}

export interface GrupoCondutor {
  id: string;
  grupo_id: string;
  condutor_id: string;
  created_at: string;
  // joined
  condutor?: Condutor;
}

// ============================================================
// LINK PUBLICO DO ENTREGADOR (auto-agendamento)
// ============================================================
export interface EntregadorSlot {
  coleta_id: string;
  data_coleta: string;
  horario: string;
  horario_label: string;
  hub_id: string;
  hub_sigla: string;
  hub_nome: string;
  cidade_nome: string | null;
  disponivel: boolean;
  encerrado?: boolean;
  agendado: boolean;
  status_agendamento?: string | null;
  agendamento_id: string | null;
  na_lista_espera?: boolean;
}

export interface EntregadorAgenda {
  encontrado: boolean;
  motivo?: string;
  condutor?: {
    id: string;
    nome: string;
    cpf: string;
    telefone: string | null;
    hub_id: string | null;
    portarias?: {
      portaria: TipoPortaria;
      situacao: string | null;
      data_envio: string | null;
    }[];
  };
  slots?: EntregadorSlot[];
}

export interface Usuario {
  id: string;
  nome: string;
  email: string;
  perfil: PerfilUsuario;
  cidade_id: string | null;
  ativo: boolean;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface HistoricoAlteracao {
  id: string;
  entidade: string;
  entidade_id: string | null;
  acao: 'create' | 'update' | 'delete';
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
  usuario_id: string | null;
  created_at: string;
  usuario?: Usuario;
}

export interface Configuracao {
  id: string;
  chave: string;
  valor: unknown;
  descricao: string | null;
  updated_at: string;
}

export type TipoMensagemMagalog = 'novo_condutor' | 'reenvio_senha' | 'outro';

export interface MensagemMagalog {
  id: string;
  gmail_message_id: string;
  gmail_thread_id: string | null;
  tipo: TipoMensagemMagalog;
  assunto: string | null;
  remetente: string | null;
  nome: string | null;
  cpf: string | null;
  telefone: string | null;
  senha: string | null;
  corpo: string | null;
  recebido_em: string | null;
  lida: boolean;
  created_at: string;
  updated_at: string;
}

export interface GmailStatus {
  conectado: boolean;
  email: string | null;
  escopo: string | null;
  conectado_em: string | null;
  sincronizado_em: string | null;
  ultimo_status: string | null;
  ultimo_erro: string | null;
  total_mensagens: number;
  nao_lidas: number;
  sync_configurado: boolean;
  url_callback: string | null;
}

export const TIPO_MENSAGEM_MAGALOG_LABELS: Record<TipoMensagemMagalog, string> = {
  novo_condutor: 'Novo Condutor',
  reenvio_senha: 'Reenvio de Senha',
  outro: 'Outro',
};

export interface ThresholdsOcupacao {
  vermelho: number;
  amarelo: number;
  verde: number;
}

// Constantes auxiliares
export const DIAS_SEMANA = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

export const DIAS_SEMANA_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const STATUS_AGENDAMENTO_LABELS: Record<StatusAgendamento, string> = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
  compareceu: 'Compareceu',
  ausente: 'Ausente',
  cancelado: 'Cancelado',
  concluido: 'Concluído',
};

export const STATUS_COLETA_LABELS: Record<StatusColeta, string> = {
  programada: 'Programada',
  em_andamento: 'Em andamento',
  finalizada: 'Finalizada',
  cancelada: 'Cancelada',
};

export const STATUS_INTERESSE_LABELS: Record<StatusInteresse, string> = {
  pendente: 'Pendente',
  aprovado: 'Aprovado',
  recusado: 'Recusado',
};

export const PERFIL_LABELS: Record<PerfilUsuario, string> = {
  admin: 'Administrador',
  supervisor: 'Supervisor',
  operador: 'Operador',
  visualizador: 'Visualizador',
};
