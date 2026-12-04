import { useEffect, useState, useMemo } from 'react';
import { Plus, Pencil, Trash2, Search, Phone, Upload, FileText, CheckSquare, Square, X, Download, KeyRound } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { dbCondutores, dbCidades, dbHubs, dbRotasFixas, dbMensagensMagalog, dbPortarias, dbGrupos } from '@/lib/db';
import { toCSV, downloadFile } from '@/utils';
import type { Condutor, Cidade, Hub, RotaFixa, PortariaCondutor, Grupo } from '@/types';
import { useAuthStore } from '@/store/auth';
import { canWrite } from '@/store/auth';
import * as XLSX from 'xlsx';

// Rótulos das portarias (sigla curta para badges, nome longo para exportação).
const PORTARIA_SIGLAS: Record<string, string> = {
  belo_horizonte: 'BH',
  guarulhos: 'GRU',
  fortaleza: 'HFOR',
};
const PORTARIA_NOMES: Record<string, string> = {
  belo_horizonte: 'Belo Horizonte',
  guarulhos: 'Guarulhos',
  fortaleza: 'Fortaleza',
};

// Lê o arquivo respeitando a codificação real. CSV gerado pelo Excel em português
// costuma vir em Windows-1252; ler como UTF-8 produziria acentos corrompidos.
const decodificarBuffer = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer);

  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
};

// Status do condutor. "desistencia" é marcado manualmente pela operação e nunca
// é sobrescrito pela importação da base (na planilha ele aparece como Ativo).
const STATUS_CONDUTOR_OPCOES = [
  { value: 'ativo', label: 'Ativo' },
  { value: 'inativo', label: 'Inativo' },
  { value: 'desistencia', label: 'Desistência' },
];

const statusCondutorLabel = (status: string) =>
  STATUS_CONDUTOR_OPCOES.find((o) => o.value === status)?.label || status;

const statusCondutorVariant = (status: string): 'success' | 'danger' | 'gray' =>
  status === 'ativo' ? 'success' : status === 'desistencia' ? 'danger' : 'gray';

// Situação da portaria: considera tanto o status (BH) quanto a aprovação (Guarulhos).
const textoPortaria = (item: PortariaCondutor) =>
  (item.aprovacao || item.status || '').trim().toLowerCase();

const portariaLiberada = (item: PortariaCondutor) => {
  const texto = textoPortaria(item);
  if (!texto) return false;
  if (texto.includes('nao liberado') || texto.includes('reprovado') || texto.includes('bloqueado') || texto.includes('negado')) return false;
  return texto.includes('liberado') || texto.includes('aprovado');
};

const portariaAguardando = (item: PortariaCondutor) => {
  const texto = textoPortaria(item);
  return texto.includes('aguardando') || texto.includes('pendente') || texto.includes('analise');
};

const normalizarNome = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const soDigitos = (value: string) => value.replace(/\D/g, '');

// Monta o cruzamento "tem senha MAGALOG?" a partir das mensagens recebidas com
// senha. Usado tanto na importação quanto no botão de sincronização, para que os
// dois caminhos classifiquem os condutores exatamente da mesma forma.
const criarMatcherSenhaMagalog = (
  mensagens: { nome: string | null; cpf: string | null }[]
) => {
  const cpfsComSenha = new Set(
    mensagens.map((m) => soDigitos(m.cpf || '')).filter((cpf) => cpf.length === 11)
  );
  const cpfsPorNome = new Map<string, Set<string>>();
  mensagens.forEach((m) => {
    const nome = normalizarNome(m.nome || '');
    if (!nome) return;
    const cpfs = cpfsPorNome.get(nome) || new Set<string>();
    cpfs.add(soDigitos(m.cpf || ''));
    cpfsPorNome.set(nome, cpfs);
  });

  return (nome: string, cpf: string) => {
    const cpfDigits = soDigitos(cpf || '');
    if (cpfDigits && cpfsComSenha.has(cpfDigits)) return true;
    const cpfs = cpfsPorNome.get(normalizarNome(nome || ''));
    if (!cpfs) return false;
    if (cpfDigits) return cpfs.has('');
    return cpfs.size === 1;
  };
};

export function CondutoresPage() {
  const user = useAuthStore((s) => s.user);
  const canEdit = canWrite(user?.perfil);

  const [condutores, setCondutores] = useState<Condutor[]>([]);
  const [cidades, setCidades] = useState<Cidade[]>([]);
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [rotas, setRotas] = useState<RotaFixa[]>([]);
  const [portarias, setPortarias] = useState<PortariaCondutor[]>([]);
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [search, setSearch] = useState('');
  const [filtroCidade, setFiltroCidade] = useState('');
  const [filtroHub, setFiltroHub] = useState('');
  const [filtroStatus, setFiltroStatus] = useState('');
  const [filtroGrupo, setFiltroGrupo] = useState('');
  const [filtroSenha, setFiltroSenha] = useState('');
  const [filtroPortaria, setFiltroPortaria] = useState('');
  const [filtroRota, setFiltroRota] = useState('');
  const [hubAtribuicao, setHubAtribuicao] = useState('');
  const [atribuindoHub, setAtribuindoHub] = useState(false);
  const [grupoAtribuicao, setGrupoAtribuicao] = useState('');
  const [atribuindoGrupo, setAtribuindoGrupo] = useState(false);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Condutor | null>(null);
  const [form, setForm] = useState({
    nome_completo: '',
    cpf: '',
    telefone: '',
    cidade_id: '',
    hub_id: '',
    rota_fixa_id: '',
    status: 'ativo',
    observacoes: '',
  });

  const [deleteTarget, setDeleteTarget] = useState<Condutor | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Seleção múltipla
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);

  // Importação em lote
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importCidade, setImportCidade] = useState('');
  const [importHub, setImportHub] = useState('');
  const [importing, setImporting] = useState(false);
  const [mensagensComSenha, setMensagensComSenha] = useState<
    { nome: string | null; cpf: string | null }[]
  >([]);
  const [mensagensSenhaLoading, setMensagensSenhaLoading] = useState(false);
  const [mensagensSenhaError, setMensagensSenhaError] = useState('');
  const [sincronizandoSenha, setSincronizandoSenha] = useState(false);
  const [importResult, setImportResult] = useState<{
    total: number;
    imported: number;
    updated: number;
    ignorados: number;
    preservados: number;
    duplicados: number;
    duplicadosLista: string[];
    comSenhaMagalog: number;
    semSenhaMagalog: number;
    errors: string[];
  } | null>(null);
  const [importMapping, setImportMapping] = useState({
    nome: '',
    cpf: '',
    telefone: '',
    celular: '',
    cliente: '',
    hub: '',
    tipo: '',
    consulta: '',
    ativo: '',
    situacaoCadastro: '',
  });

  const loadData = async () => {
    setLoading(true);
    const [c, cid, h, r, p, g] = await Promise.all([
      dbCondutores.list(search),
      dbCidades.listAtivas(),
      dbHubs.listAtivos(),
      dbRotasFixas.listAtivas(),
      dbPortarias.list(),
      dbGrupos.list(),
    ]);
    setCondutores((c.data as Condutor[]) || []);
    setCidades((cid.data as Cidade[]) || []);
    setHubs((h.data as Hub[]) || []);
    setRotas((r.data as RotaFixa[]) || []);
    setPortarias(p.error ? [] : (p.data as PortariaCondutor[]) || []);
    setGrupos((g.data as Grupo[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, [search]);

  // Lista completa (sem filtro de busca) usada apenas para a prévia de
  // duplicidade da importação, garantindo que a checagem não fique parcial.
  const [todosCondutores, setTodosCondutores] = useState<Condutor[]>([]);
  useEffect(() => {
    if (!importOpen) return;
    dbCondutores.listAll().then(({ data }) => setTodosCondutores(data || []));
  }, [importOpen]);

  const hubsFiltro = filtroCidade ? hubs.filter((h) => h.cidade_id === filtroCidade) : hubs;

  const condutoresPorGrupo = useMemo(() => {
    const map = new Map<string, Set<string>>();
    grupos.forEach((grupo) => {
      const ids = new Set<string>();
      (grupo.vinculos || []).forEach((v) => {
        if (v.condutor_id) ids.add(v.condutor_id);
      });
      map.set(grupo.id, ids);
    });
    return map;
  }, [grupos]);

  const condutoresComGrupo = useMemo(() => {
    const set = new Set<string>();
    grupos.forEach((grupo) => {
      (grupo.vinculos || []).forEach((v) => {
        if (v.condutor_id) set.add(v.condutor_id);
      });
    });
    return set;
  }, [grupos]);

  const gruposPorCondutor = useMemo(() => {
    const map = new Map<string, Grupo[]>();
    grupos.forEach((grupo) => {
      (grupo.vinculos || []).forEach((v) => {
        if (!v.condutor_id) return;
        const lista = map.get(v.condutor_id) || [];
        lista.push(grupo);
        map.set(v.condutor_id, lista);
      });
    });
    return map;
  }, [grupos]);

  const condutoresFiltrados = useMemo(() => {
    return condutores.filter((c) => {
      if (filtroCidade && c.cidade_id !== filtroCidade) return false;
      if (filtroHub === '__sem_hub__' && c.hub_id) return false;
      if (filtroHub && filtroHub !== '__sem_hub__' && c.hub_id !== filtroHub) return false;
      if (filtroStatus && c.status !== filtroStatus) return false;
      if (filtroSenha === 'sim' && !c.tem_senha_magalog) return false;
      if (filtroSenha === 'nao' && c.tem_senha_magalog) return false;
      if (filtroPortaria) {
        const lista = portarias.filter((p) => p.condutor_id === c.id);
        if (filtroPortaria === 'tem' && lista.length === 0) return false;
        if (filtroPortaria === 'sem' && lista.length > 0) return false;
        if (filtroPortaria === 'liberada' && !lista.some(portariaLiberada)) return false;
        if (filtroPortaria === 'aguardando' && !lista.some(portariaAguardando)) return false;
      }
      if (filtroGrupo === '__sem_grupo__') {
        if (condutoresComGrupo.has(c.id)) return false;
      } else if (filtroGrupo) {
        const ids = condutoresPorGrupo.get(filtroGrupo);
        if (!ids || !ids.has(c.id)) return false;
      }
      if (filtroRota === 'com' && !c.rota_fixa_id) return false;
      if (filtroRota === 'sem' && c.rota_fixa_id) return false;
      return true;
    });
  }, [condutores, filtroCidade, filtroHub, filtroStatus, filtroSenha, filtroPortaria, filtroGrupo, filtroRota, condutoresPorGrupo, condutoresComGrupo, portarias]);

  const quantidadeSemHub = condutores.filter((c) =>
    !c.hub_id &&
    (!filtroCidade || c.cidade_id === filtroCidade) &&
    (!filtroStatus || c.status === filtroStatus)
  ).length;

  const quantidadeSemGrupo = condutores.filter((c) =>
    !condutoresComGrupo.has(c.id) &&
    (!filtroCidade || c.cidade_id === filtroCidade) &&
    (!filtroHub || c.hub_id === filtroHub) &&
    (!filtroStatus || c.status === filtroStatus)
  ).length;

  const quantidadeComRotaFixa = condutores.filter((c) =>
    !!c.rota_fixa_id &&
    (!filtroCidade || c.cidade_id === filtroCidade) &&
    (!filtroHub || c.hub_id === filtroHub) &&
    (!filtroStatus || c.status === filtroStatus)
  ).length;

  const quantidadeSemRotaFixa = condutores.filter((c) =>
    !c.rota_fixa_id &&
    (!filtroCidade || c.cidade_id === filtroCidade) &&
    (!filtroHub || c.hub_id === filtroHub) &&
    (!filtroStatus || c.status === filtroStatus)
  ).length;

  const portariasPorCondutor = useMemo(() => {
    const map = new Map<string, PortariaCondutor[]>();
    portarias.forEach((item) => {
      if (!item.condutor_id) return;
      const vinculadas = map.get(item.condutor_id) || [];
      vinculadas.push(item);
      map.set(item.condutor_id, vinculadas);
    });
    return map;
  }, [portarias]);

  const exportarCondutores = () => {
    const cidadeMap = new Map(cidades.map((c) => [c.id, c.nome]));
    const hubMap = new Map(hubs.map((h) => [h.id, h.sigla]));
    const rotaMap = new Map(rotas.map((r) => [r.id, r.sigla]));
    const linhas = condutoresFiltrados.map((c) => ({
      'Nome': c.nome_completo,
      'Rota': c.rota_fixa?.sigla || rotaMap.get(c.rota_fixa_id || '') || '',
      'CPF': c.cpf || '',
      'Telefone': c.telefone || '',
      'Cidade': cidadeMap.get(c.cidade_id || '') || '',
      'HUB': hubMap.get(c.hub_id || '') || '',
      'Grupos': (gruposPorCondutor.get(c.id) || []).map((g) => g.nome).join(', '),
      'Portaria BH': (portariasPorCondutor.get(c.id) || []).find((p) => p.portaria === 'belo_horizonte')
        ? ((portariasPorCondutor.get(c.id) || []).find((p) => p.portaria === 'belo_horizonte')?.aprovacao ||
          (portariasPorCondutor.get(c.id) || []).find((p) => p.portaria === 'belo_horizonte')?.status || '')
        : '',
      'Portaria Guarulhos': (portariasPorCondutor.get(c.id) || []).find((p) => p.portaria === 'guarulhos')
        ? ((portariasPorCondutor.get(c.id) || []).find((p) => p.portaria === 'guarulhos')?.aprovacao ||
          (portariasPorCondutor.get(c.id) || []).find((p) => p.portaria === 'guarulhos')?.status || '')
        : '',
      'Portaria Fortaleza': (portariasPorCondutor.get(c.id) || []).find((p) => p.portaria === 'fortaleza')
        ? ((portariasPorCondutor.get(c.id) || []).find((p) => p.portaria === 'fortaleza')?.aprovacao ||
          (portariasPorCondutor.get(c.id) || []).find((p) => p.portaria === 'fortaleza')?.status || '')
        : '',
      'Senha MAGALOG': c.tem_senha_magalog ? 'Sim' : 'Não',
      'Status': statusCondutorLabel(c.status),
      'Observações': c.observacoes || '',
    }));
    downloadFile(toCSV(linhas), `condutores_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const openModal = (cd?: Condutor) => {
    setEditing(cd || null);
    setForm(
      cd
        ? {
            nome_completo: cd.nome_completo,
            cpf: cd.cpf || '',
            telefone: cd.telefone || '',
            cidade_id: cd.cidade_id || '',
            hub_id: cd.hub_id || '',
            rota_fixa_id: cd.rota_fixa_id || '',
            status: cd.status,
            observacoes: cd.observacoes || '',
          }
        : { nome_completo: '', cpf: '', telefone: '', cidade_id: '', hub_id: '', rota_fixa_id: '', status: 'ativo', observacoes: '' }
    );
    setModalOpen(true);
  };

  const save = async () => {
    if (!form.nome_completo.trim()) return;
    const onlyDigits = (s: string) => s.replace(/\D/g, '');
    const payload = {
      ...form,
      nome_completo: form.nome_completo.trim(),
      cpf: onlyDigits(form.cpf) || null,
      telefone: form.telefone.trim() || null,
      cidade_id: form.cidade_id || null,
      hub_id: form.hub_id || null,
      rota_fixa_id: form.rota_fixa_id || null,
      observacoes: form.observacoes.trim() || null,
    };
    if (editing) {
      const { error } = await dbCondutores.update(editing.id, payload);
      if (error) {
        alert(`Não foi possível salvar: ${error.message}`);
        return;
      }
    } else {
      // Evita criar duplicado no cadastro manual: consulta a base completa e
      // bloqueia quando já existe cadastro com o mesmo CPF, nome completo ou
      // primeiro+segundo nome (mesma regra da importação).
      const { data: existentes } = await dbCondutores.listAll();
      const indice = criarIndiceCondutores(existentes || []);
      const localizado = localizarExistente(indice, payload.nome_completo, payload.cpf || '');
      if (localizado.condutor) {
        alert(
          `Já existe um cadastro parecido: "${localizado.condutor.nome_completo}"` +
            `${localizado.condutor.cpf ? ` (CPF ${localizado.condutor.cpf})` : ''}.\n\n` +
            'Para não gerar duplicado, edite o cadastro existente em vez de criar outro.'
        );
        return;
      }
      if (localizado.ambiguo) {
        alert(
          'Já existem cadastros com o mesmo primeiro e segundo nome.\n\n' +
            'Revise a lista antes de criar para não gerar duplicado.'
        );
        return;
      }
      const { error } = await dbCondutores.create(payload);
      if (error) {
        alert(`Não foi possível salvar: ${error.message}`);
        return;
      }
    }
    setModalOpen(false);
    loadData();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    await dbCondutores.remove(deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);
    loadData();
  };

  const toggleSelect = (id: string, index?: number, shiftKey = false) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);

      if (shiftKey && lastSelectedIndex !== null && index !== undefined) {
        const start = Math.min(lastSelectedIndex, index);
        const end = Math.max(lastSelectedIndex, index);
        for (let i = start; i <= end; i++) {
          next.add(condutoresFiltrados[i].id);
        }
        return next;
      }

      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

    if (index !== undefined) {
      setLastSelectedIndex(index);
    }
  };

  const selectAll = () => {
    if (condutoresFiltrados.length > 0 && condutoresFiltrados.every((c) => selectedIds.has(c.id))) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(condutoresFiltrados.map((c) => c.id)));
    }
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    setLastSelectedIndex(null);
  };

  const deleteSelected = async () => {
    if (selectedIds.size === 0) return;
    setDeleting(true);
    const ids = Array.from(selectedIds);
    for (const id of ids) {
      await dbCondutores.remove(id);
    }
    setDeleting(false);
    setConfirmDeleteAll(false);
    exitSelectionMode();
    loadData();
  };

  const abrirImportacao = async () => {
    setImportOpen(true);
    setImportResult(null);
    setMensagensSenhaLoading(true);
    setMensagensSenhaError('');
    try {
      const { data, error } = await dbMensagensMagalog.listComSenhaParaImportacao();
      if (error) throw error;
      setMensagensComSenha(data || []);
    } catch (error) {
      setMensagensComSenha([]);
      const mensagem = error instanceof Error ? error.message : 'erro desconhecido';
      setMensagensSenhaError(`Não foi possível consultar as mensagens MAGALOG: ${mensagem}`);
    } finally {
      setMensagensSenhaLoading(false);
    }
  };

  // Reprocessa o cruzamento "tem senha MAGALOG?" em toda a base, sem depender de
  // uma nova importação de planilha. Só marca quem passou a ter senha; nunca
  // desmarca quem já estava marcado.
  const sincronizarSenhaMagalog = async () => {
    if (sincronizandoSenha) return;
    setSincronizandoSenha(true);
    try {
      const [mensagensResult, condutoresResult] = await Promise.all([
        dbMensagensMagalog.listComSenhaParaImportacao(),
        dbCondutores.listAllForMatching(),
      ]);
      if (mensagensResult.error) throw mensagensResult.error;
      if (condutoresResult.error) throw condutoresResult.error;

      const mensagens = mensagensResult.data || [];
      const lista = condutoresResult.data || [];
      if (mensagens.length === 0) {
        alert('Nenhuma mensagem MAGALOG com senha registrada foi encontrada.');
        return;
      }

      const temSenha = criarMatcherSenhaMagalog(mensagens);
      const idsParaMarcar: string[] = [];
      lista.forEach((cd) => {
        if (cd.tem_senha_magalog) return;
        if (temSenha(cd.nome_completo || '', cd.cpf || '')) idsParaMarcar.push(cd.id);
      });

      if (idsParaMarcar.length === 0) {
        alert(`Sincronização concluída.\n${lista.length} condutor(es) verificados; nenhuma diferença encontrada.`);
        return;
      }

      for (let i = 0; i < idsParaMarcar.length; i += 100) {
        const { error } = await dbCondutores.bulkSetSenhaMagalog(idsParaMarcar.slice(i, i + 100), true);
        if (error) throw error;
      }

      alert(
        `Sincronização de senha MAGALOG concluída:\n` +
          `${idsParaMarcar.length} condutor(es) marcado(s) como "Com senha".\n` +
          `${lista.length} condutor(es) verificados.`
      );
      loadData();
    } catch (error) {
      const mensagem = error instanceof Error ? error.message : 'erro desconhecido';
      alert(`Não foi possível sincronizar a senha MAGALOG: ${mensagem}`);
    } finally {
      setSincronizandoSenha(false);
    }
  };

  const atribuirHubSelecionados = async () => {
    if (!hubAtribuicao || selectedIds.size === 0 || atribuindoHub) return;
    const selecionados = condutoresFiltrados.filter((c) => selectedIds.has(c.id));
    const selecaoOculta = selectedIds.size - selecionados.length;
    if (selecionados.length === 0) {
      alert('Nenhum condutor selecionado está visível com os filtros atuais.');
      return;
    }
    const semHub = selecionados.filter((c) => !c.hub_id);
    const jaAtribuidos = selecionados.length - semHub.length;

    if (semHub.length === 0) {
      alert('Os condutores selecionados já têm HUB atribuído.');
      return;
    }

    setAtribuindoHub(true);
    const resultados = await Promise.all(
      semHub.map((condutor) => dbCondutores.update(condutor.id, { hub_id: hubAtribuicao }))
    );
    const erros = resultados.filter((resultado) => resultado.error);
    const atualizados = resultados.length - erros.length;
    const hub = hubs.find((item) => item.id === hubAtribuicao);

    setAtribuindoHub(false);
    setSelectedIds(new Set());
    setLastSelectedIndex(null);
    await loadData();

    const detalhes = [
      `${atualizados} condutor(es) atribuído(s) ao HUB ${hub?.sigla || ''}.`,
      jaAtribuidos > 0 ? `${jaAtribuidos} já tinham HUB e não foram alterados.` : '',
      selecaoOculta > 0 ? `${selecaoOculta} selecionado(s) oculto(s) pelos filtros não foram alterados.` : '',
      erros.length > 0 ? `${erros.length} falha(s); tente novamente ou edite individualmente.` : '',
    ].filter(Boolean);
    alert(detalhes.join('\n'));
  };

  const atribuirGrupoSelecionados = async () => {
    if (!grupoAtribuicao || selectedIds.size === 0 || atribuindoGrupo) return;
    const selecionados = condutoresFiltrados.filter((c) => selectedIds.has(c.id));
    const selecaoOculta = selectedIds.size - selecionados.length;
    if (selecionados.length === 0) {
      alert('Nenhum condutor selecionado está visível com os filtros atuais.');
      return;
    }

    const idsExistentes = condutoresPorGrupo.get(grupoAtribuicao) || new Set<string>();
    const idsParaAdicionar = selecionados
      .map((c) => c.id)
      .filter((id) => !idsExistentes.has(id));
    const jaNoGrupo = selecionados.length - idsParaAdicionar.length;

    if (idsParaAdicionar.length === 0) {
      alert('Todos os condutores selecionados já fazem parte do grupo escolhido.');
      return;
    }

    setAtribuindoGrupo(true);
    const { error } = await dbGrupos.addCondutores(grupoAtribuicao, idsParaAdicionar);
    const grupo = grupos.find((item) => item.id === grupoAtribuicao);

    setAtribuindoGrupo(false);
    setSelectedIds(new Set());
    setLastSelectedIndex(null);
    await loadData();

    const detalhes = [
      error
        ? `Não foi possível adicionar ao grupo: ${error.message}`
        : `${idsParaAdicionar.length} condutor(es) adicionado(s) ao grupo ${grupo?.nome || ''}.`,
      jaNoGrupo > 0 ? `${jaNoGrupo} já faziam parte do grupo e não foram alterados.` : '',
      selecaoOculta > 0 ? `${selecaoOculta} selecionado(s) oculto(s) pelos filtros não foram alterados.` : '',
    ].filter(Boolean);
    alert(detalhes.join('\n'));
  };

  const nomePrimeiroSegundo = (value: string) =>
    normalizarNome(value)
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .join(' ');

  // Índice de deduplicação dos condutores já cadastrados. A importação usa este
  // índice para NUNCA criar um cadastro repetido: casando por CPF, depois por
  // nome completo normalizado e, por fim, por primeiro + segundo nome (quando
  // houver um único candidato). Sempre que casar, o registro existente é
  // atualizado em vez de gerar uma nova linha.
  const criarIndiceCondutores = (lista: Condutor[]) => {
    const porChave = new Map<string, Condutor>();
    const porNome = new Map<string, Condutor>();
    const porCpf = new Map<string, Condutor>();
    const porNomeCurto = new Map<string, Condutor[]>();

    const registrar = (cd: Condutor) => {
      const nome = normalizarNome(cd.nome_completo || '');
      const cpf = (cd.cpf || '').replace(/\D/g, '');
      const curto = nomePrimeiroSegundo(cd.nome_completo || '');
      if (nome) {
        porChave.set(`${nome}::${cpf}`, cd);
        porNome.set(nome, cd);
      }
      if (cpf) porCpf.set(cpf, cd);
      if (curto) {
        const listaCurto = porNomeCurto.get(curto) || [];
        if (!listaCurto.some((item) => item.id === cd.id)) {
          listaCurto.push(cd);
          porNomeCurto.set(curto, listaCurto);
        }
      }
    };

    lista.forEach(registrar);
    return { porChave, porNome, porCpf, porNomeCurto, registrar };
  };

  const localizarExistente = (
    indice: ReturnType<typeof criarIndiceCondutores>,
    nome: string,
    cpf: string
  ): { condutor: Condutor | null; ambiguo: boolean; motivo: 'cpf' | 'nome' | null } => {
    const nomeNormalizado = normalizarNome(nome);
    const cpfDigits = (cpf || '').replace(/\D/g, '');
    const temCpf = cpfDigits.length === 11;

    const porChave = indice.porChave.get(`${nomeNormalizado}::${cpfDigits}`);
    if (porChave) return { condutor: porChave, ambiguo: false, motivo: 'nome' };

    if (temCpf) {
      // Quando ha CPF, a identificacao e pelo CPF. Nao usamos nome curto
      // (primeiro+segundo) para evitar bloquear pessoas diferentes com nomes
      // parecidos (ex.: "MARIA DE NAZARE" vs "MARIA DE FATIMA").
      const porCpf = indice.porCpf.get(cpfDigits);
      if (porCpf) return { condutor: porCpf, ambiguo: false, motivo: 'cpf' };
      return { condutor: null, ambiguo: false, motivo: null };
    }

    // Sem CPF: deduplica por nome completo e, por fim, por primeiro+segundo nome.
    const porNome = indice.porNome.get(nomeNormalizado);
    if (porNome) return { condutor: porNome, ambiguo: false, motivo: 'nome' };

    const curto = nomePrimeiroSegundo(nome);
    const candidatos = (indice.porNomeCurto.get(curto) || []).filter(Boolean);
    if (candidatos.length === 1) return { condutor: candidatos[0], ambiguo: false, motivo: 'nome' };
    if (candidatos.length > 1) return { condutor: null, ambiguo: true, motivo: null };

    return { condutor: null, ambiguo: false, motivo: null };
  };

  const parseDelimitedLine = (line: string, delimiter: string) => {
    if (delimiter === '\t') return line.split('\t').map((part) => part.trim());

    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const nextChar = line[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
        continue;
      }

      if (char === delimiter && !inQuotes) {
        result.push(current.trim());
        current = '';
        continue;
      }

      current += char;
    }

    result.push(current.trim());
    return result;
  };

  const parseImportSource = (text: string) => {
    const vazio = {
      rows: [] as string[][],
      dataRows: [] as string[][],
      headers: [] as string[],
      hasHeader: false,
      autoMapping: {
        nome: '',
        cpf: '',
        telefone: '',
        celular: '',
        cliente: '',
        hub: '',
        tipo: '',
        consulta: '',
        ativo: '',
        situacaoCadastro: '',
      },
    };

    let linhas = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
    if (linhas.length === 0) return vazio;

    // Excel pode gravar "sep=;" na primeira linha para declarar o separador.
    let delimitadorDeclarado = '';
    const separadorDeclarado = linhas[0].match(/^sep=(.)\s*$/i);
    if (separadorDeclarado) {
      delimitadorDeclarado = separadorDeclarado[1];
      linhas = linhas.slice(1).filter((l) => l.trim());
      if (linhas.length === 0) return vazio;
    }

    // Conta ocorrências em várias linhas: usar só a primeira linha erra quando
    // há campos com vírgula ou ponto e vírgula no meio.
    const detectarDelimitador = (amostra: string[]) => {
      const candidatos = ['\t', ';', ',', '|'];
      let melhor = '\t';
      let melhorTotal = 0;
      candidatos.forEach((candidato) => {
        const total = amostra.reduce(
          (acc, linha) => acc + (linha.split(candidato).length - 1),
          0
        );
        if (total > melhorTotal) {
          melhorTotal = total;
          melhor = candidato;
        }
      });
      return melhorTotal > 0 ? melhor : '\t';
    };

    const delimiter = delimitadorDeclarado || detectarDelimitador(linhas.slice(0, 5));
    const rows = linhas.map((linha) => parseDelimitedLine(linha, delimiter));
    const normalizarCabecalho = (s: string) => normalizarNome(s).replace(/[^a-z0-9]/g, '');
    const aliases: Record<string, string[]> = {
      nome: ['nome', 'nomecompleto', 'motorista', 'condutor', 'entregador'],
      cpf: ['cpf', 'cpfcnpj', 'documento'],
      telefone: ['telefone', 'fone', 'telefonecelular', 'contato', 'whatsapp'],
      celular: ['celular', 'movel'],
      cliente: ['cliente', 'empresa', 'transportadora'],
      hub: ['hub', 'siglahub', 'codigohub'],
      tipo: ['tipo', 'cargo', 'funcao', 'vinculo'],
      consulta: ['consulta', 'validade', 'vencimento'],
      ativo: ['ativo', 'status'],
      situacaoCadastro: ['situacaocadastro', 'situacao'],
    };

    const firstRow = rows[0] || [];
    const normalizedHeaders = firstRow.map((value) => normalizarCabecalho(value));
    const hasHeader = normalizedHeaders.some((header) =>
      Object.values(aliases).some((group) => group.some((alias) => header.includes(alias)))
    );
    const findHeaderIndex = (key: keyof typeof aliases) =>
      normalizedHeaders.findIndex((header) =>
        aliases[key].some((alias) => header.includes(alias))
      );

    const defaultExcelMapping = {
      nome: '0',
      cpf: firstRow.length > 1 ? '1' : '',
      telefone: firstRow.length > 2 ? '2' : '',
      celular: '',
      cliente: '',
      hub: '',
      tipo: '',
      consulta: '',
      ativo: '',
      situacaoCadastro: '',
    };

    const headerMapping = Object.fromEntries(
      (Object.keys(aliases) as Array<keyof typeof aliases>).map((key) => {
        const index = findHeaderIndex(key);
        return [key, index >= 0 ? String(index) : ''];
      })
    );

    return {
      rows,
      dataRows: hasHeader ? rows.slice(1) : rows,
      headers: hasHeader
        ? firstRow
        : (rows[0] || []).map((_, index) => `Coluna ${String.fromCharCode(65 + index)}`),
      hasHeader,
      autoMapping: (hasHeader ? headerMapping : defaultExcelMapping) as typeof importMapping,
    };
  };

  const importPreview = useMemo(() => parseImportSource(importText), [importText]);

  useEffect(() => {
    setImportMapping(importPreview.autoMapping);
    setImportResult(null);
  }, [importPreview.autoMapping]);

  const parseImportText = () => {
    const linhas = importPreview.dataRows;
    const registros: Array<{
      nome: string;
      cpf: string;
      telefone: string;
      status: string;
      observacoes: string;
      hubId: string;
      cliente: string;
      temSenhaMagalog: boolean;
    }> = [];
    const errors: string[] = [];
    const temSenhaMagalog = criarMatcherSenhaMagalog(mensagensComSenha);

    const limparTelefone = (s: string) => {
      const digits = soDigitos(s);
      return digits.length === 10 || digits.length === 11 ? digits : '';
    };

    const getByMap = (row: string[], key: keyof typeof importMapping) => {
      const value = importMapping[key];
      if (value === '') return '';
      const index = Number(value);
      return Number.isNaN(index) ? '' : row[index] || '';
    };

    // A coluna "Ativo" costuma vir sempre "Ativo"; o status real está em
    // "Situação Cadastro" (ex.: Doc. Pendente / Cadastro não realizado).
    const resolverStatus = (situacao: string, ativo: string) => {
      const situacaoNormalizada = normalizarNome(situacao);
      if (situacaoNormalizada) {
        if (situacaoNormalizada.includes('inativo')) return 'inativo';
        if (situacaoNormalizada.includes('ativo')) return 'ativo';
        return 'inativo';
      }
      return normalizarNome(ativo).includes('inativo') ? 'inativo' : 'ativo';
    };

    const siglaPorHub = new Map<string, Hub>();
    hubs.forEach((hub) => {
      const chave = normalizarNome(hub.sigla || '').replace(/[^a-z0-9]/g, '');
      if (chave) siglaPorHub.set(chave, hub);
    });

    // Compatibilidade com planilhas antigas sem coluna Hub.
    const detectarHubId = (cliente: string) => {
      const tokens = normalizarNome(cliente).split(/[^a-z0-9]+/).filter(Boolean);
      for (let i = tokens.length - 1; i >= Math.max(0, tokens.length - 4); i--) {
        const hub = siglaPorHub.get(tokens[i]);
        if (hub) return hub.id;
      }
      return '';
    };

    let ignorados = 0;

    linhas.forEach((partes, index) => {
      const linhaAtual = index + 1;

      const cliente = getByMap(partes, 'cliente').trim();
      const tipo = getByMap(partes, 'tipo').trim();

      // Regra do projeto: funcionário não motorista não entra na base de entregadores.
      if (normalizarNome(tipo).includes('nao motorista')) {
        ignorados++;
        return;
      }

      const nome = (getByMap(partes, 'nome') || partes[0] || '').trim();
      const cpfBruto = soDigitos(getByMap(partes, 'cpf'));
      const cpf = cpfBruto.length === 11 ? cpfBruto : '';
      const telefone =
        limparTelefone(getByMap(partes, 'telefone')) || limparTelefone(getByMap(partes, 'celular'));
      const status = resolverStatus(getByMap(partes, 'situacaoCadastro'), getByMap(partes, 'ativo'));
      const hubInformado = getByMap(partes, 'hub').trim();
      const hubMapeado = hubInformado
        ? siglaPorHub.get(normalizarNome(hubInformado).replace(/[^a-z0-9]/g, ''))
        : null;
      if (hubInformado && !hubMapeado) {
        errors.push(`Linha ${linhaAtual}: HUB "${hubInformado}" não está cadastrado no sistema; condutor não importado.`);
        return;
      }

      const observacoes = [
        cliente ? `Cliente: ${cliente}` : '',
        tipo ? `Tipo: ${tipo}` : '',
        getByMap(partes, 'consulta') ? `Consulta: ${getByMap(partes, 'consulta')}` : '',
        getByMap(partes, 'situacaoCadastro')
          ? `Situação cadastro: ${getByMap(partes, 'situacaoCadastro')}`
          : '',
      ]
        .filter(Boolean)
        .join(' | ');

      if (!nome) {
        errors.push(`Linha ${linhaAtual}: nome não identificado.`);
        return;
      }

      registros.push({
        nome,
        cpf,
        telefone,
        status,
        observacoes,
        hubId: hubMapeado?.id || detectarHubId(cliente) || importHub,
        cliente,
        temSenhaMagalog: temSenhaMagalog(nome, cpf),
      });
    });

    return { total: importPreview.rows.length, registros, errors, ignorados };
  };

  const importParsed = useMemo(
    () => parseImportText(),
    [importPreview, importMapping, importHub, hubs, mensagensComSenha]
  );

  // Prévia de duplicidade: mostra, antes de importar, quais linhas da planilha
  // já existem no cadastro e por isso serão atualizadas (sem gerar duplicata).
  const duplicadosPreview = useMemo(() => {
    if (importParsed.registros.length === 0 || todosCondutores.length === 0) return [];
    const indice = criarIndiceCondutores(todosCondutores);
    const achados: { linha: string; existente: string; ambiguo: boolean }[] = [];
    for (const registro of importParsed.registros) {
      const localizado = localizarExistente(indice, registro.nome, registro.cpf);
      if (localizado.condutor) {
        achados.push({ linha: registro.nome, existente: localizado.condutor.nome_completo, ambiguo: false });
      } else if (localizado.ambiguo) {
        achados.push({ linha: registro.nome, existente: 'mais de um cadastro parecido', ambiguo: true });
      }
    }
    return achados;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importParsed, todosCondutores]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const extensao = (file.name.split('.').pop() || '').toLowerCase();
    setImportResult(null);

    try {
      if (extensao === 'xlsx' || extensao === 'xls') {
        // Excel binário: o SheetJS já entrega o texto pronto, sem erro de acento.
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: '',
          raw: false,
          blankrows: false,
        });
        const texto = rows
          .map((linha) =>
            (linha || [])
              .map((celula) => String(celula ?? '').replace(/[\t\r\n]+/g, ' ').trim())
              .join('\t')
          )
          .join('\n');
        setImportText(texto);
      } else {
        const buffer = await file.arrayBuffer();
        setImportText(decodificarBuffer(buffer));
      }
    } catch {
      setImportResult({
        total: 0,
        imported: 0,
        updated: 0,
        ignorados: 0,
        preservados: 0,
        duplicados: 0,
        duplicadosLista: [],
        comSenhaMagalog: 0,
        semSenhaMagalog: 0,
        errors: ['Não foi possível ler o arquivo. Tente salvar como .xlsx ou colar os dados na caixa abaixo.'],
      });
    }

    e.target.value = '';
  };

  const handleImport = async () => {
    if (!importText.trim()) return;
    if (mensagensSenhaLoading || mensagensSenhaError) return;
    setImporting(true);
    setImportResult(null);

    const parsed = importParsed;
    if (parsed.registros.length === 0) {
      setImportResult({
        total: parsed.total,
        imported: 0,
        updated: 0,
        ignorados: parsed.ignorados,
        preservados: 0,
        duplicados: 0,
        duplicadosLista: [],
        comSenhaMagalog: 0,
        semSenhaMagalog: 0,
        errors: parsed.errors.length > 0
          ? parsed.errors
          : ['Nenhum registro válido encontrado. Você pode colar a planilha inteira do Excel.'],
      });
      setImporting(false);
      return;
    }

    const { data: existentesData } = await dbCondutores.listAll();
    const existentes = existentesData || [];
    const indice = criarIndiceCondutores(existentes);

    let imported = 0;
    let updated = 0;
    let preservados = 0;
    let duplicados = 0;
    const duplicadosLista: string[] = [];
    const errors = [...parsed.errors];

    for (const item of parsed.registros) {
      const localizado = localizarExistente(indice, item.nome, item.cpf);

      // Vários cadastros casam por primeiro + segundo nome: não cria nada e
      // deixa a linha para revisão manual, evitando gerar duplicata.
      if (localizado.ambiguo) {
        errors.push(`${item.nome}: já existem cadastros com o mesmo primeiro e segundo nome. Revise manualmente antes de importar.`);
        continue;
      }

      const existente = localizado.condutor;

      if (existente) {
        // Linha já existe na base: atualiza o cadastro existente em vez de criar outro.
        duplicados++;
        if (duplicadosLista.length < 20) {
          duplicadosLista.push(
            `${item.nome} → ${existente.nome_completo}${localizado.motivo === 'cpf' ? ' (mesmo CPF)' : ''}`
          );
        }

        const updateData: Partial<Condutor> = {};

        if (item.cpf && !existente.cpf) updateData.cpf = item.cpf;
        if (item.telefone && !existente.telefone) updateData.telefone = item.telefone;
        if (importCidade && !existente.cidade_id) updateData.cidade_id = importCidade;
        if (item.hubId && existente.hub_id !== item.hubId) updateData.hub_id = item.hubId;
        if (existente.tem_senha_magalog !== item.temSenhaMagalog) {
          updateData.tem_senha_magalog = item.temSenhaMagalog;
        }
        if (item.observacoes && !existente.observacoes) updateData.observacoes = item.observacoes;

        // Desistência é decisão da operação: a planilha mostra "Ativo", mas o
        // status definido no sistema é mantido e não é reativado.
        const desistente = existente.status === 'desistencia';
        if (desistente) {
          if (item.status === 'ativo') preservados++;
        } else if (existente.status !== item.status) {
          updateData.status = item.status;
        }

        if (Object.keys(updateData).length > 0) {
          const { data: atualizado, error } = await dbCondutores.update(existente.id, updateData);
          if (error) {
            errors.push(`${item.nome}: ${error.message}`);
            continue;
          }
          indice.registrar({ ...existente, ...(atualizado as Condutor), ...updateData });
          updated++;
        }
        continue;
      }

      const { data: criado, error } = await dbCondutores.create({
        nome_completo: item.nome,
        cpf: item.cpf || null,
        telefone: item.telefone || null,
        cidade_id: importCidade || null,
        hub_id: item.hubId || null,
        tem_senha_magalog: item.temSenhaMagalog,
        status: item.status || 'ativo',
        observacoes: item.observacoes || null,
      });

      if (error) {
        errors.push(`${item.nome}: ${error.message}`);
        continue;
      }

      if (criado) {
        indice.registrar(criado as Condutor);
        imported++;
      }
    }

    setImportResult({
      total: parsed.total,
      imported,
      updated,
      ignorados: parsed.ignorados,
      preservados,
      duplicados,
      duplicadosLista,
      comSenhaMagalog: parsed.registros.filter((item) => item.temSenhaMagalog).length,
      semSenhaMagalog: parsed.registros.filter((item) => !item.temSenhaMagalog).length,
      errors,
    });
    setImportText('');
    loadData();
    setImporting(false);
  };

  const hubsByCidade = form.cidade_id ? hubs.filter((h) => h.cidade_id === form.cidade_id) : hubs;
  const hubsImportByCidade = importCidade ? hubs.filter((h) => h.cidade_id === importCidade) : hubs;

  return (
    <div>
      <PageHeader
        title="Condutores"
        description="Cadastro e gestão de condutores"
        actions={
          <>
            <button className="btn-secondary" onClick={exportarCondutores}>
              <Download size={16} /> Exportar
            </button>
            {canEdit && (
              <>
                <button
                  className="btn-secondary"
                  onClick={() => (selectionMode ? exitSelectionMode() : setSelectionMode(true))}
                >
                  {selectionMode ? <X size={16} /> : <CheckSquare size={16} />}
                  {selectionMode ? 'Cancelar' : 'Selecionar'}
                </button>
                <button className="btn-secondary" onClick={abrirImportacao}>
                  <Upload size={16} /> Importar base
                </button>
                <button
                  className="btn-secondary"
                  onClick={sincronizarSenhaMagalog}
                  disabled={sincronizandoSenha}
                >
                  <KeyRound size={16} /> {sincronizandoSenha ? 'Sincronizando...' : 'Sincronizar senha'}
                </button>
                <button className="btn-primary" onClick={() => openModal()}>
                  <Plus size={16} /> Novo Condutor
                </button>
              </>
            )}
          </>
        }
      />

      {/* Busca + Filtros */}
      <div className="card p-4 mb-5">
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            className="input pl-10"
            placeholder="Buscar por nome ou telefone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="label">Cidade</label>
            <select
              className="input"
              value={filtroCidade}
              onChange={(e) => { setFiltroCidade(e.target.value); setFiltroHub(''); }}
            >
              <option value="">Todas as cidades</option>
              {cidades.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label className="label">HUB</label>
            <select
              className="input"
              value={filtroHub}
              onChange={(e) => setFiltroHub(e.target.value)}
            >
              <option value="">Todos os HUBs</option>
              <option value="__sem_hub__">Sem HUB ({quantidadeSemHub})</option>
              {hubsFiltro.map((h) => <option key={h.id} value={h.id}>{h.sigla}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Status</label>
            <select
              className="input"
              value={filtroStatus}
              onChange={(e) => setFiltroStatus(e.target.value)}
            >
              <option value="">Todos os status</option>
              {STATUS_CONDUTOR_OPCOES.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Grupo</label>
            <select
              className="input"
              value={filtroGrupo}
              onChange={(e) => setFiltroGrupo(e.target.value)}
            >
              <option value="">Todos os grupos</option>
              <option value="__sem_grupo__">Sem grupo ({quantidadeSemGrupo})</option>
              {grupos.filter((g) => g.ativo).map((g) => (
                <option key={g.id} value={g.id}>{g.nome}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Senha MAGALOG</label>
            <select
              className="input"
              value={filtroSenha}
              onChange={(e) => setFiltroSenha(e.target.value)}
            >
              <option value="">Todas</option>
              <option value="sim">Com senha</option>
              <option value="nao">Sem senha</option>
            </select>
          </div>
          <div>
            <label className="label">Portaria</label>
            <select
              className="input"
              value={filtroPortaria}
              onChange={(e) => setFiltroPortaria(e.target.value)}
            >
              <option value="">Todas</option>
              <option value="tem">Tem portaria</option>
              <option value="sem">Sem portaria</option>
              <option value="liberada">Liberada / Aprovada</option>
              <option value="aguardando">Aguardando / Pendente</option>
            </select>
          </div>
          <div>
            <label className="label">Rota fixa</label>
            <select
              className="input"
              value={filtroRota}
              onChange={(e) => setFiltroRota(e.target.value)}
            >
              <option value="">Todas</option>
              <option value="com">Com rota fixa ({quantidadeComRotaFixa})</option>
              <option value="sem">Sem rota fixa ({quantidadeSemRotaFixa})</option>
            </select>
          </div>
        </div>
        {(filtroCidade || filtroHub || filtroStatus || filtroGrupo || filtroSenha || filtroPortaria || filtroRota) && (
          <button
            className="text-xs text-blue-600 hover:underline mt-2"
            onClick={() => { setFiltroCidade(''); setFiltroHub(''); setFiltroStatus(''); setFiltroGrupo(''); setFiltroSenha(''); setFiltroPortaria(''); setFiltroRota(''); }}
          >
            Limpar filtros
          </button>
        )}
      </div>

      {/* Lista */}
      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-slate-400">Carregando...</div>
        ) : condutoresFiltrados.length === 0 ? (
          <EmptyState title="Nenhum condutor" description="Cadastre o primeiro condutor" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  {selectionMode && (
                    <th className="px-3 py-3 w-10">
                      <button onClick={selectAll} title="Selecionar todos">
                        {condutoresFiltrados.length > 0 && condutoresFiltrados.every((c) => selectedIds.has(c.id)) ? (
                          <CheckSquare size={18} className="text-brand-600" />
                        ) : (
                          <Square size={18} className="text-slate-400" />
                        )}
                      </button>
                    </th>
                  )}
                  <th className="text-left px-5 py-3">Condutor</th>
                  <th className="text-left px-5 py-3">CPF</th>
                  <th className="text-left px-5 py-3">Telefone</th>
                  <th className="text-left px-5 py-3">Cidade</th>
                  <th className="text-left px-5 py-3">HUB</th>
                  <th className="text-left px-5 py-3">Grupos</th>
                  <th className="text-left px-5 py-3">Portarias</th>
                  <th className="text-left px-5 py-3">Senha MAGALOG</th>
                  <th className="text-left px-5 py-3">Status</th>
                  <th className="text-right px-5 py-3">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {condutoresFiltrados.map((cd, index) => (
                  <tr
                    key={cd.id}
                    className={`hover:bg-slate-50 ${selectedIds.has(cd.id) ? 'bg-blue-50' : ''} ${selectionMode ? 'cursor-pointer' : ''}`}
                    onClick={selectionMode ? (e) => toggleSelect(cd.id, index, e.shiftKey) : undefined}
                  >
                    {selectionMode && (
                      <td className="px-3 py-3">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelect(cd.id, index, e.shiftKey);
                          }}
                        >
                          {selectedIds.has(cd.id) ? (
                            <CheckSquare size={18} className="text-brand-600" />
                          ) : (
                            <Square size={18} className="text-slate-400" />
                          )}
                        </button>
                      </td>
                    )}
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center font-semibold text-sm">
                          {cd.nome_completo.charAt(0)}
                        </div>
                        <div>
                          <div className="font-medium text-slate-800 flex items-center gap-2">
                            {cd.nome_completo}
                            {cd.rota_fixa?.sigla && (
                              <span className="badge bg-cyan-100 text-cyan-800" title="Rota fixa">
                                {cd.rota_fixa.sigla}
                              </span>
                            )}
                            {cd.is_demo && <Badge variant="warning">DEMO</Badge>}
                          </div>
                          {cd.observacoes && <div className="text-xs text-slate-500">{cd.observacoes}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-slate-600 font-mono text-xs">{cd.cpf ? cd.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : '—'}</td>
                    <td className="px-5 py-3 text-slate-600 flex items-center gap-1">
                      <Phone size={13} /> {cd.telefone || '—'}
                    </td>
                    <td className="px-5 py-3 text-slate-600">{cd.cidade?.nome || '—'}</td>
                    <td className="px-5 py-3 text-slate-600">{cd.hub?.sigla || '—'}</td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap gap-1">
                        {(gruposPorCondutor.get(cd.id) || []).length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          (gruposPorCondutor.get(cd.id) || []).map((grupo) => (
                            <span key={grupo.id} title={grupo.observacao || ''}>
                              <Badge variant="info">{grupo.nome}</Badge>
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap gap-1">
                        {(portariasPorCondutor.get(cd.id) || []).length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          (portariasPorCondutor.get(cd.id) || []).map((item) => (
                            <span
                              key={item.id}
                              title={`${PORTARIA_NOMES[item.portaria] || item.portaria}: ${item.aprovacao || item.status || 'Sem status'}`}
                            >
                              <Badge variant="info">
                                {PORTARIA_SIGLAS[item.portaria] || item.portaria} · {item.aprovacao || item.status || 'Sem status'}
                              </Badge>
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <Badge variant={cd.tem_senha_magalog ? 'success' : 'gray'}>
                        {cd.tem_senha_magalog ? 'Sim' : 'Não'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3">
                      <Badge variant={statusCondutorVariant(cd.status)}>{statusCondutorLabel(cd.status)}</Badge>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {canEdit && (
                          <>
                            <button className="btn-ghost p-1.5" onClick={(e) => { e.stopPropagation(); openModal(cd); }}>
                              <Pencil size={16} />
                            </button>
                            <button className="btn-ghost p-1.5 text-red-500" onClick={(e) => { e.stopPropagation(); setDeleteTarget(cd); }}>
                              <Trash2 size={16} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Editar Condutor' : 'Novo Condutor'}>
        <div className="space-y-4">
          <div>
            <label className="label">Nome completo</label>
            <input
              className="input"
              value={form.nome_completo}
              onChange={(e) => setForm({ ...form, nome_completo: e.target.value })}
              placeholder="Nome do condutor"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">CPF</label>
              <input
                className="input"
                value={form.cpf}
                onChange={(e) => setForm({ ...form, cpf: e.target.value.replace(/\D/g, '') })}
                placeholder="000.000.000-00"
                maxLength={11}
              />
            </div>
            <div>
              <label className="label">Telefone</label>
              <input
                className="input"
                value={form.telefone}
                onChange={(e) => setForm({ ...form, telefone: e.target.value })}
                placeholder="(11) 99999-9999"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Cidade</label>
              <select
                className="input"
                value={form.cidade_id}
                onChange={(e) => setForm({ ...form, cidade_id: e.target.value, hub_id: '' })}
              >
                <option value="">Selecione...</option>
                {cidades.map((c) => (
                  <option key={c.id} value={c.id}>{c.nome}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">HUB principal</label>
              <select
                className="input"
                value={form.hub_id}
                onChange={(e) => setForm({ ...form, hub_id: e.target.value })}
              >
                <option value="">Selecione...</option>
                {hubsByCidade.map((h) => (
                  <option key={h.id} value={h.id}>{h.sigla}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Status</label>
              <select
                className="input"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                <option value="ativo">Ativo</option>
                <option value="inativo">Inativo</option>
                <option value="desistencia">Desistência</option>
              </select>
            </div>
            <div>
              <label className="label">Rota fixa</label>
              <select
                className="input"
                value={form.rota_fixa_id}
                onChange={(e) => setForm({ ...form, rota_fixa_id: e.target.value })}
              >
                <option value="">Sem rota fixa</option>
                {rotas.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.sigla}{r.nome ? ` — ${r.nome}` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="label">Observações</label>
            <textarea
              className="input"
              rows={2}
              value={form.observacoes}
              onChange={(e) => setForm({ ...form, observacoes: e.target.value })}
              placeholder="Observações..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancelar</button>
            <button className="btn-primary" onClick={save}>Salvar</button>
          </div>
        </div>
      </Modal>

      {/* Modal Importação em Lote */}
      <Modal open={importOpen} onClose={() => { setImportOpen(false); setImportResult(null); setImportText(''); }} title="Importar base de entregadores" size="lg">
        <div className="space-y-4">
          <div className={`rounded-lg border p-3 text-sm ${
            mensagensSenhaLoading
              ? 'bg-blue-50 border-blue-200 text-blue-800'
              : mensagensSenhaError
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}>
            {mensagensSenhaLoading
              ? 'Consultando mensagens MAGALOG para conferir quem possui senha...'
              : mensagensSenhaError
                ? mensagensSenhaError
                : `${mensagensComSenha.length} mensagem(ns) com senha disponível(veis) para cruzamento por CPF ou nome completo.`}
          </div>
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-800">
            <p className="font-medium mb-1">Como usar:</p>
            <p>Suba a planilha em <strong>.xlsx</strong>, <strong>.csv</strong> ou <strong>.txt</strong>, ou cole os dados na caixa abaixo. A codificação do arquivo é tratada automaticamente, então acentos não vêm mais corrompidos.</p>
            <p className="mt-1">O sistema identifica as colunas sozinho e mostra uma <strong>prévia</strong> do que será importado. Se algo vier errado, ajuste o mapeamento abaixo antes de importar.</p>
            <p className="mt-1">O status é lido da coluna <strong>Situação Cadastro</strong>: "Ativo" fica ativo; "Doc. Pendente" e "Cadastro não realizado" ficam inativos. Tipo <strong>FUNCIONÁRIO NÃO MOTORISTA</strong> é ignorado.</p>
            <p className="mt-1">Quem estiver marcado como <strong>Desistência</strong> no sistema <strong>não é reativado</strong> pela planilha, mesmo que nela apareça como Ativo.</p>
            <p className="mt-1">O HUB é lido da coluna <strong>Hub</strong> de cada linha. Ela atualiza o HUB do condutor; deixe em branco para manter o HUB atual ou usar o HUB detectado no Cliente/HUB padrão.</p>
            <p className="mt-1">A coluna <strong>Senha</strong> não precisa vir na planilha: o sistema marca Sim/Não cruzando CPF ou nome completo com mensagens MAGALOG que tenham senha registrada.</p>
            <p className="mt-1">Duplicidade é verificada por <strong>CPF</strong>, <strong>nome completo</strong> e também por <strong>primeiro + segundo nome</strong>. Só o nome é obrigatório.</p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Cidade (opcional)</label>
              <select className="input" value={importCidade} onChange={(e) => { setImportCidade(e.target.value); setImportHub(''); }}>
                <option value="">Todas</option>
                {cidades.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </div>
            <div>
              <label className="label">HUB padrão (opcional)</label>
              <select className="input" value={importHub} onChange={(e) => setImportHub(e.target.value)}>
                <option value="">Usar o da planilha</option>
                {hubsImportByCidade.map((h) => <option key={h.id} value={h.id}>{h.sigla}</option>)}
              </select>
              <p className="text-xs text-slate-500 mt-1">Só é usado quando a planilha não indicar o HUB da linha.</p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="label mb-0">Lista de condutores</label>
              <label className="flex items-center gap-1 text-xs text-blue-600 cursor-pointer hover:underline">
                <FileText size={14} />
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt"
                  className="hidden"
                  onChange={handleFileUpload}
                />
                Subir planilha (.xlsx, .csv ou .txt)
              </label>
            </div>
            <textarea
              className="input font-mono text-xs"
              rows={8}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={`Cliente\tNome\tCPF\tTelefone\tCelular\tTipo\tConsulta\tAtivo\tSituação Cadastro\tHub\nGFL - CR LOGISTICS ENTREGAS RAPIDAS LTDA\tJOAO DA SILVA\t12345678900\t(11)90000-0000\t(11)98888-7777\tAGREGADO\t25/05/2027\tAtivo\tAtivo\tHCPQ`}
            />
          </div>

          {importPreview.headers.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3">
              <div>
                <p className="text-sm font-medium text-slate-700">Mapeamento das colunas</p>
                <p className="text-xs text-slate-500">
                  Se a leitura automática vier errada, escolha manualmente as colunas antes de importar.
                </p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  ['nome', 'Nome'],
                  ['cpf', 'CPF'],
                  ['telefone', 'Telefone'],
                  ['celular', 'Celular (alternativo)'],
                  ['cliente', 'Cliente'],
                  ['hub', 'HUB'],
                  ['tipo', 'Tipo'],
                  ['consulta', 'Consulta'],
                  ['ativo', 'Ativo'],
                  ['situacaoCadastro', 'Situação Cadastro'],
                ].map(([key, label]) => (
                  <div key={key}>
                    <label className="label">{label}</label>
                    <select
                      className="input"
                      value={importMapping[key as keyof typeof importMapping]}
                      onChange={(e) =>
                        setImportMapping((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                    >
                      <option value="">Ignorar</option>
                      {importPreview.headers.map((header, index) => (
                        <option key={`${key}-${index}`} value={String(index)}>
                          {header || `Coluna ${index + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {importParsed.registros.length > 0 && (
            <div className="rounded-xl border border-slate-200 p-3 space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-medium text-slate-700">Prévia do que será importado</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  {importPreview.rows.length} linha(s) lida(s)
                </span>
                <span className="px-2 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200">
                  {importParsed.registros.length} pronta(s)
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                  {importParsed.registros.filter((r) => r.status === 'inativo').length} inativa(s)
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {importParsed.registros.filter((r) => r.temSenhaMagalog).length} com senha MAGALOG
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  {importParsed.registros.filter((r) => !r.temSenhaMagalog).length} sem senha MAGALOG
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  {importParsed.registros.filter((r) => !r.hubId).length} sem HUB
                </span>
                {importParsed.ignorados > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                    {importParsed.ignorados} ignorada(s) (não motorista)
                  </span>
                )}
                {importParsed.errors.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                    {importParsed.errors.length} com problema
                  </span>
                )}
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="text-left font-medium px-3 py-2">Nome</th>
                      <th className="text-left font-medium px-3 py-2">CPF</th>
                      <th className="text-left font-medium px-3 py-2">Telefone</th>
                      <th className="text-left font-medium px-3 py-2">HUB</th>
                      <th className="text-left font-medium px-3 py-2">Senha MAGALOG</th>
                      <th className="text-left font-medium px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importParsed.registros.slice(0, 8).map((registro, index) => (
                      <tr key={`${registro.nome}-${index}`} className="border-t border-slate-100">
                        <td className="px-3 py-1.5 text-slate-700">{registro.nome}</td>
                        <td className="px-3 py-1.5 font-mono text-slate-500">{registro.cpf || '—'}</td>
                        <td className="px-3 py-1.5 font-mono text-slate-500">{registro.telefone || '—'}</td>
                        <td className="px-3 py-1.5 text-slate-500">
                          {hubs.find((h) => h.id === registro.hubId)?.sigla || '—'}
                        </td>
                        <td className={`px-3 py-1.5 font-medium ${registro.temSenhaMagalog ? 'text-emerald-700' : 'text-slate-500'}`}>
                          {registro.temSenhaMagalog ? 'Sim' : 'Não'}
                        </td>
                        <td className="px-3 py-1.5">
                          <span className={registro.status === 'ativo' ? 'text-green-700' : 'text-amber-700'}>
                            {registro.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {importParsed.registros.length > 8 && (
                <p className="text-xs text-slate-500">
                  Mostrando as 8 primeiras linhas de {importParsed.registros.length}. Todas serão importadas.
                </p>
              )}
            </div>
          )}

          {duplicadosPreview.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">
                ⚠️ {duplicadosPreview.length} linha(s) desta planilha já existem no cadastro e serão atualizadas (não geram duplicata):
              </p>
              <div className="mt-1 max-h-24 space-y-0.5 overflow-auto text-xs">
                {duplicadosPreview.slice(0, 8).map((item, index) => (
                  <p key={`${item.linha}-${index}`}>{item.linha} → {item.existente}</p>
                ))}
                {duplicadosPreview.length > 8 && <p>Mais {duplicadosPreview.length - 8} linha(s).</p>}
              </div>
            </div>
          )}

          {importResult && (
            <div className={`p-3 rounded-lg text-sm ${importResult.errors.length === 0 ? 'bg-green-50 text-green-800 border border-green-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
              <div className="space-y-1">
                <p>✅ {importResult.imported} condutor(es) novo(s) importado(s)</p>
                <p>🔄 {importResult.updated} condutor(es) já existentes atualizado(s)</p>
                {importResult.duplicados > 0 && (
                  <p>🔁 {importResult.duplicados} linha(s) já existiam na base e foram atualizadas (duplicados evitados)</p>
                )}
                <p>🔐 Senha MAGALOG: {importResult.comSenhaMagalog} Sim / {importResult.semSenhaMagalog} Não</p>
                {importResult.ignorados > 0 && (
                  <p>⏭️ {importResult.ignorados} linha(s) ignorada(s) (não motorista)</p>
                )}
                {importResult.preservados > 0 && (
                  <p>🚫 {importResult.preservados} mantido(s) como Desistência (não reativado(s))</p>
                )}
                <p className="text-xs">Total lido: {importResult.total}</p>
              </div>
              {importResult.errors.length > 0 && (
                <div className="mt-2 space-y-1">
                  {importResult.errors.map((e, i) => <p key={i}>❌ {e}</p>)}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-secondary" onClick={() => { setImportOpen(false); setImportResult(null); setImportText(''); }}>
              {importResult ? 'Fechar' : 'Cancelar'}
            </button>
            {!importResult && (
              <button
                className="btn-primary"
                onClick={handleImport}
                disabled={!importText.trim() || importing || mensagensSenhaLoading || !!mensagensSenhaError}
              >
                {importing ? 'Importando...' : mensagensSenhaLoading ? 'Consultando Magalog...' : 'Importar'}
              </button>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Excluir condutor"
        message={`Cuidado: deseja excluir ${deleteTarget?.nome_completo}? Essa exclusão é manual e definitiva.`}
        confirmLabel="Excluir"
        loading={deleting}
      />

      <ConfirmDialog
        open={confirmDeleteAll}
        onClose={() => setConfirmDeleteAll(false)}
        onConfirm={deleteSelected}
        title="Excluir condutores"
        message={`Cuidado: deseja excluir ${selectedIds.size} condutor(es) selecionado(s)? Essa exclusão é manual e definitiva.`}
        confirmLabel="Excluir todos"
        loading={deleting}
      />

      {selectionMode && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-white rounded-2xl shadow-2xl border border-slate-200 px-5 py-3 flex items-center gap-4">
          <button
            className="flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-brand-600"
            onClick={selectAll}
          >
            {condutoresFiltrados.length > 0 && condutoresFiltrados.every((c) => selectedIds.has(c.id)) ? (
              <CheckSquare size={18} className="text-brand-600" />
            ) : (
              <Square size={18} />
            )}
            Selecionar todos
          </button>
          <button
            className="flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-700"
            onClick={() => setSelectedIds(new Set())}
          >
            Limpar seleção
          </button>
          <span className="text-sm text-slate-500">
            {selectedIds.size} condutor(es) selecionado(s)
          </span>
          <div className="flex items-center gap-2">
            <select
              className="input py-2 text-sm"
              value={hubAtribuicao}
              onChange={(e) => setHubAtribuicao(e.target.value)}
              aria-label="HUB para atribuir aos condutores sem HUB"
            >
              <option value="">Escolher HUB...</option>
              {hubsFiltro.map((hub) => (
                <option key={hub.id} value={hub.id}>{hub.sigla}</option>
              ))}
            </select>
            <button
              className="btn-primary flex items-center gap-1 disabled:opacity-50"
              onClick={atribuirHubSelecionados}
              disabled={selectedIds.size === 0 || !hubAtribuicao || atribuindoHub}
              title="Atribui o HUB apenas aos selecionados que ainda não têm HUB"
            >
              {atribuindoHub ? 'Atribuindo...' : 'Atribuir HUB'}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <select
              className="input py-2 text-sm"
              value={grupoAtribuicao}
              onChange={(e) => setGrupoAtribuicao(e.target.value)}
              aria-label="Grupo para adicionar os condutores selecionados"
            >
              <option value="">Adicionar ao grupo...</option>
              {grupos.filter((g) => g.ativo).map((grupo) => (
                <option key={grupo.id} value={grupo.id}>{grupo.nome}</option>
              ))}
            </select>
            <button
              className="btn-primary flex items-center gap-1 disabled:opacity-50"
              onClick={atribuirGrupoSelecionados}
              disabled={selectedIds.size === 0 || !grupoAtribuicao || atribuindoGrupo}
              title="Adiciona os condutores selecionados ao grupo escolhido"
            >
              {atribuindoGrupo ? 'Adicionando...' : 'Adicionar ao grupo'}
            </button>
          </div>
          <span className="text-xs text-slate-400 hidden md:inline">
            Dica: clique nas linhas ou use Shift para selecionar um intervalo.
          </span>
          <button
            className="btn-danger flex items-center gap-1 disabled:opacity-50"
            onClick={() => setConfirmDeleteAll(true)}
            disabled={selectedIds.size === 0}
          >
            <Trash2 size={16} /> Excluir
          </button>
        </div>
      )}
    </div>
  );
}
