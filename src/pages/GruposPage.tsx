import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  Users,
  X,
  Layers,
  UserPlus,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CheckSquare,
  Square,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { dbGrupos, dbCondutores, dbHubs } from '@/lib/db';
import type { Grupo, Condutor, GrupoCondutor, Hub } from '@/types';
import { useAuthStore, canWrite } from '@/store/auth';

const apenasDigitos = (v: string | null | undefined) => (v || '').replace(/\D/g, '');
const formatarCpf = (v: string) => {
  const d = apenasDigitos(v).slice(0, 11);
  if (d.length !== 11) return v.trim();
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
};

interface GrupoComVinculos extends Grupo {
  vinculos?: {
    condutor_id: string;
    condutor?: { nome_completo: string; cpf: string | null } | null;
  }[];
}

export function GruposPage() {
  const user = useAuthStore((s) => s.user);
  const canEdit = canWrite(user?.perfil);

  const [grupos, setGrupos] = useState<GrupoComVinculos[]>([]);
  const [condutores, setCondutores] = useState<Condutor[]>([]);
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // Modal criar/editar grupo
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Grupo | null>(null);
  const [form, setForm] = useState<{ nome: string; ativo: boolean; observacao: string; hub_id: string }>({
    nome: '',
    ativo: true,
    observacao: '',
    hub_id: '',
  });
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Exclusão
  const [deleteTarget, setDeleteTarget] = useState<Grupo | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Modal vincular entregadores por CPF
  const [gerirGrupo, setGerirGrupo] = useState<Grupo | null>(null);
  const [vinculados, setVinculados] = useState<GrupoCondutor[]>([]);
  const [loadingVinculos, setLoadingVinculos] = useState(false);
  const [colarIds, setColarIds] = useState('');
  const [salvandoVinculos, setSalvandoVinculos] = useState(false);
  const [resultadoVinculo, setResultadoVinculo] = useState<{
    vinculados: number;
    naoEncontrados: string[];
    bloqueados: string[];
  } | null>(null);
  const [buscaRegistrado, setBuscaRegistrado] = useState('');
  const [buscaVinculado, setBuscaVinculado] = useState('');
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set());

  // Remoção em lote de vinculados
  const [selecionadosVinculos, setSelecionadosVinculos] = useState<Set<string>>(new Set());
  const [confirmarRemoverTodos, setConfirmarRemoverTodos] = useState(false);
  const [confirmarRemoverSelecionados, setConfirmarRemoverSelecionados] = useState(false);
  const [removendo, setRemovendo] = useState(false);

  const toggleExpandido = (grupoId: string) => {
    setExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(grupoId)) next.delete(grupoId);
      else next.add(grupoId);
      return next;
    });
  };

  const loadData = async () => {
    setLoading(true);
    const [g, c, h] = await Promise.all([dbGrupos.list(), dbCondutores.list(), dbHubs.listAtivos()]);
    setGrupos((g.data as GrupoComVinculos[]) || []);
    setCondutores((c.data as Condutor[]) || []);
    setHubs((h.data as Hub[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const indiceCondutores = useMemo(() => {
    const porCpf = new Map<string, Condutor>();
    for (const c of condutores) {
      const d = apenasDigitos(c.cpf);
      if (d.length === 11) porCpf.set(d, c);
    }
    return { porCpf };
  }, [condutores]);

  const acharCondutor = (token: string): Condutor | undefined => {
    const cpf = apenasDigitos(token);
    if (cpf.length !== 11) return undefined;
    return indiceCondutores.porCpf.get(cpf);
  };

  // Regra de sigla/HUB: o entregador só pode entrar em um grupo do mesmo HUB.
  // Ex.: grupo HCPQ (Campinas) não aceita entregador de HBHZ (BH).
  const condutorDeOutroHub = (condutor: Condutor): boolean =>
    !!gerirGrupo?.hub_id && !!condutor.hub_id && condutor.hub_id !== gerirGrupo.hub_id;

  const gruposFiltrados = useMemo(() => {
    const termo = search.trim().toLowerCase();
    if (!termo) return grupos;
    return grupos.filter((g) => g.nome.toLowerCase().includes(termo));
  }, [grupos, search]);

  const openModal = (grupo?: Grupo) => {
    setErro(null);
    setEditing(grupo || null);
    setForm(
      grupo
        ? { nome: grupo.nome, ativo: grupo.ativo, observacao: grupo.observacao || '', hub_id: grupo.hub_id || '' }
        : { nome: '', ativo: true, observacao: '', hub_id: '' }
    );
    setModalOpen(true);
  };

  const save = async () => {
    if (!form.nome.trim()) return setErro('Informe o nome do grupo.');

    setSaving(true);
    setErro(null);
    const payload = {
      nome: form.nome.trim(),
      ativo: form.ativo,
      observacao: form.observacao.trim() || null,
      hub_id: form.hub_id || null,
    };
    const { error } = editing
      ? await dbGrupos.update(editing.id, payload)
      : await dbGrupos.create(payload);
    setSaving(false);

    if (error) {
      setErro(error.message);
      return;
    }
    setModalOpen(false);
    loadData();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    await dbGrupos.remove(deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);
    loadData();
  };

  const abrirVincular = async (grupo: Grupo) => {
    setGerirGrupo(grupo);
    setColarIds('');
    setResultadoVinculo(null);
    setBuscaRegistrado('');
    setBuscaVinculado('');
    setSelecionadosVinculos(new Set());
    setLoadingVinculos(true);
    const { data } = await dbGrupos.listCondutores(grupo.id);
    setVinculados((data as GrupoCondutor[]) || []);
    setLoadingVinculos(false);
  };

  const aplicarLista = async () => {
    if (!gerirGrupo) return;
    const tokens = colarIds
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    if (tokens.length === 0) {
      setResultadoVinculo({ vinculados: 0, naoEncontrados: [], bloqueados: [] });
      return;
    }

    const ids = new Set<string>();
    const naoEncontrados: string[] = [];
    const bloqueados: string[] = [];
    for (const token of tokens) {
      const cpf = apenasDigitos(token);
      if (cpf.length !== 11) {
        naoEncontrados.push(token.trim());
        continue;
      }
      const condutor = acharCondutor(token);
      if (!condutor) {
        naoEncontrados.push(formatarCpf(cpf));
        continue;
      }
      if (condutorDeOutroHub(condutor)) {
        bloqueados.push(condutor.nome_completo);
        continue;
      }
      ids.add(condutor.id);
    }

    if (ids.size === 0) {
      setResultadoVinculo({ vinculados: 0, naoEncontrados, bloqueados });
      return;
    }

    setSalvandoVinculos(true);
    await dbGrupos.addCondutores(gerirGrupo.id, Array.from(ids));
    const { data } = await dbGrupos.listCondutores(gerirGrupo.id);
    setVinculados((data as GrupoCondutor[]) || []);
    setSalvandoVinculos(false);
    setColarIds('');
    setResultadoVinculo({ vinculados: ids.size, naoEncontrados, bloqueados });
    loadData();
  };

  const removerVinculo = async (condutorId: string) => {
    if (!gerirGrupo) return;
    await dbGrupos.removeCondutor(gerirGrupo.id, condutorId);
    setVinculados((prev) => prev.filter((v) => v.condutor_id !== condutorId));
    setSelecionadosVinculos((prev) => {
      const next = new Set(prev);
      next.delete(condutorId);
      return next;
    });
    loadData();
  };

  const toggleSelecionadoVinculo = (condutorId: string) => {
    setSelecionadosVinculos((prev) => {
      const next = new Set(prev);
      if (next.has(condutorId)) next.delete(condutorId);
      else next.add(condutorId);
      return next;
    });
  };

  const selecionarTodosVisiveis = () => {
    setSelecionadosVinculos(new Set(vinculadosFiltrados.map((v) => v.condutor_id)));
  };

  const removerSelecionados = async () => {
    if (!gerirGrupo || selecionadosVinculos.size === 0) return;
    setRemovendo(true);
    await dbGrupos.removeCondutores(gerirGrupo.id, Array.from(selecionadosVinculos));
    setVinculados((prev) => prev.filter((v) => !selecionadosVinculos.has(v.condutor_id)));
    setSelecionadosVinculos(new Set());
    setRemovendo(false);
    setConfirmarRemoverSelecionados(false);
    loadData();
  };

  const removerTodos = async () => {
    if (!gerirGrupo) return;
    setRemovendo(true);
    await dbGrupos.removeAllCondutores(gerirGrupo.id);
    setVinculados([]);
    setSelecionadosVinculos(new Set());
    setRemovendo(false);
    setConfirmarRemoverTodos(false);
    loadData();
  };

  const vincularCondutorRegistrado = async (condutor: Condutor) => {
    if (!gerirGrupo) return;
    if (condutorDeOutroHub(condutor)) {
      setResultadoVinculo({ vinculados: 0, naoEncontrados: [], bloqueados: [condutor.nome_completo] });
      return;
    }
    setSalvandoVinculos(true);
    await dbGrupos.addCondutores(gerirGrupo.id, [condutor.id]);
    const { data } = await dbGrupos.listCondutores(gerirGrupo.id);
    setVinculados((data as GrupoCondutor[]) || []);
    setSalvandoVinculos(false);
    setResultadoVinculo({ vinculados: 1, naoEncontrados: [], bloqueados: [] });
    loadData();
  };

  const vinculadosFiltrados = useMemo(() => {
    const termo = buscaVinculado.trim().toLowerCase();
    if (!termo) return vinculados;
    return vinculados.filter((v) => {
      const c = v.condutor;
      return (
        (c?.nome_completo || '').toLowerCase().includes(termo) ||
        (c?.cpf || '').includes(termo)
      );
    });
  }, [vinculados, buscaVinculado]);

  const condutoresRegistradosFiltrados = useMemo(() => {
    const idsVinculados = new Set(vinculados.map((v) => v.condutor_id));
    const termo = buscaRegistrado.trim().toLowerCase();

    return condutores
      .filter((c) => !idsVinculados.has(c.id))
      .filter((c) => {
        if (!termo) return true;
        const cpf = c.cpf || '';
        const cpfDigitos = apenasDigitos(c.cpf);
        return cpf.includes(termo) || cpfDigitos.includes(apenasDigitos(termo));
      })
      .slice(0, 12);
  }, [condutores, vinculados, buscaRegistrado]);

  return (
    <div>
      <PageHeader
        title="Grupos de Entregadores"
        description="Monte os grupos colando a lista de CPFs. A liberação da agenda é feita no calendário, coleta por coleta."
        actions={
          canEdit && (
            <button className="btn-primary" onClick={() => openModal()}>
              <Plus size={16} /> Novo Grupo
            </button>
          )
        }
      />

      <div className="card p-4 mb-4">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Buscar grupo por nome..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-slate-400">Carregando...</div>
        ) : gruposFiltrados.length === 0 ? (
          <EmptyState
            icon={<Layers size={36} />}
            title="Nenhum grupo criado"
            description="Crie um grupo e cole a lista de CPFs dos entregadores. Depois libere as coletas para ele no calendário."
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {gruposFiltrados.map((grupo) => {
              const qtd = grupo.vinculos?.length || 0;
              const expandido = expandidos.has(grupo.id);
              return (
                <div key={grupo.id} className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-brand-100 text-brand-700 flex items-center justify-center">
                        <Layers size={18} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-800">{grupo.nome}</span>
                          <Badge variant={grupo.ativo ? 'success' : 'gray'}>
                            {grupo.ativo ? 'Ativo' : 'Inativo'}
                          </Badge>
                          {grupo.hub?.sigla ? (
                            <Badge variant="info">{grupo.hub.sigla}</Badge>
                          ) : (
                            <Badge variant="warning">Sem HUB</Badge>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <button
                            type="button"
                            onClick={() => toggleExpandido(grupo.id)}
                            disabled={qtd === 0}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600 hover:bg-slate-200 disabled:cursor-default disabled:hover:bg-slate-100"
                          >
                            <Users size={12} /> {qtd} entregador(es)
                            {qtd > 0 && (expandido ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
                          </button>
                          {grupo.observacao && <span className="truncate">{grupo.observacao}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        className="btn-secondary !py-1.5 !px-3 text-xs inline-flex items-center gap-1"
                        onClick={() => abrirVincular(grupo)}
                      >
                        <UserPlus size={14} /> Gerenciar
                      </button>
                      {canEdit && (
                        <>
                          <button className="btn-ghost p-1.5" onClick={() => openModal(grupo)}>
                            <Pencil size={16} />
                          </button>
                          <button
                            className="btn-ghost p-1.5 text-red-500"
                            onClick={() => setDeleteTarget(grupo)}
                          >
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {expandido && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                      {(grupo.vinculos || []).map((v) => (
                        <span
                          key={v.condutor_id}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700"
                        >
                          <span className="font-medium">{v.condutor?.nome_completo || 'Condutor'}</span>
                          {v.condutor?.cpf ? <span className="text-slate-400">· {v.condutor.cpf}</span> : null}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal criar/editar grupo */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Grupo' : 'Novo Grupo'}
        size="md"
      >
        <div className="space-y-4">
          <div>
            <label className="label">Nome do grupo</label>
            <input
              className="input"
              value={form.nome}
              onChange={(e) => setForm({ ...form, nome: e.target.value })}
              placeholder="Ex.: HCPQ - Manhã"
            />
          </div>

          <div>
            <label className="label">HUB do grupo</label>
            <select
              className="input"
              value={form.hub_id}
              onChange={(e) => setForm({ ...form, hub_id: e.target.value })}
            >
              <option value="">— Sem HUB (não valida sigla) —</option>
              {hubs.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.sigla} · {h.nome}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-500">
              O grupo só poderá ser liberado em coletas deste mesmo HUB.
            </p>
          </div>

          <div>
            <label className="label">Observação</label>
            <textarea
              className="input"
              rows={2}
              value={form.observacao}
              onChange={(e) => setForm({ ...form, observacao: e.target.value })}
              placeholder="Detalhes do grupo..."
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={form.ativo}
              onChange={(e) => setForm({ ...form, ativo: e.target.checked })}
            />
            Grupo ativo
          </label>

          {erro && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {erro}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancelar
            </button>
            <button className="btn-primary" onClick={save} disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal vincular entregadores por CPF */}
      <Modal
        open={!!gerirGrupo}
        onClose={() => setGerirGrupo(null)}
        title={gerirGrupo ? `Entregadores do grupo ${gerirGrupo.nome}` : 'Entregadores do grupo'}
        size="lg"
      >
        {gerirGrupo && (
          <div className="space-y-5">
            <div>
              <label className="label">Colar lista de CPFs</label>
              <textarea
                className="input font-mono text-xs"
                rows={5}
                value={colarIds}
                onChange={(e) => setColarIds(e.target.value)}
                placeholder={'Cole aqui os CPFs (um por linha, ou separados por vírgula/espaço)\nEx.:\n123.456.789-00\n98765432100'}
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500">
                  Aceita somente CPF. Se o CPF não existir na base, ele não entra no grupo e aparece abaixo.
                </p>
                <button
                  className="btn-primary !py-1.5 !px-3 text-xs whitespace-nowrap"
                  onClick={aplicarLista}
                  disabled={salvandoVinculos || !colarIds.trim()}
                >
                  {salvandoVinculos ? 'Vinculando...' : 'Vincular'}
                </button>
              </div>

              {resultadoVinculo && (
                <div className="mt-3 space-y-2">
                  {resultadoVinculo.vinculados > 0 && (
                    <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                      <CheckCircle2 size={16} className="mt-0.5 flex-shrink-0" />
                      <span>{resultadoVinculo.vinculados} entregador(es) vinculado(s) ao grupo.</span>
                    </div>
                  )}
                  {resultadoVinculo.naoEncontrados.length > 0 && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                      <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
                      <div>
                        <p>{resultadoVinculo.naoEncontrados.length} CPF(s) não encontrado(s) na base:</p>
                        <p className="mt-1 break-all font-mono text-xs">
                          {resultadoVinculo.naoEncontrados.join(', ')}
                        </p>
                      </div>
                    </div>
                  )}
                  {resultadoVinculo.bloqueados.length > 0 && (
                    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                      <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
                      <div>
                        <p>
                          {resultadoVinculo.bloqueados.length} entregador(es) de outro HUB não
                          {resultadoVinculo.bloqueados.length === 1 ? ' entrou' : ' entraram'}. Grupo é{' '}
                          <strong>{gerirGrupo?.hub?.sigla || 'sem HUB definido'}</strong>:
                        </p>
                        <p className="mt-1 break-all text-xs">{resultadoVinculo.bloqueados.join(', ')}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 pt-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Procurar CPF nos condutores registrados
                </div>
                <div className="relative w-full max-w-xs">
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    className="input py-1.5 pl-8 text-xs"
                    placeholder="Digite o CPF..."
                    value={buscaRegistrado}
                    onChange={(e) => setBuscaRegistrado(e.target.value)}
                  />
                </div>
              </div>

              {condutoresRegistradosFiltrados.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {buscaRegistrado.trim()
                    ? 'Nenhum CPF encontrado na base para essa busca.'
                    : 'Todos os condutores encontrados já estão vinculados a este grupo.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {condutoresRegistradosFiltrados.map((condutor) => {
                    const bloqueado = condutorDeOutroHub(condutor);
                    return (
                      <div
                        key={condutor.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 ${
                          bloqueado
                            ? 'border-amber-200 bg-amber-50'
                            : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-800">
                            {condutor.nome_completo}
                          </div>
                          <div className="truncate text-xs text-slate-500">
                            {condutor.cpf || 'Sem CPF'}
                            {bloqueado && (
                              <span className="ml-1 text-amber-700">
                                · HUB {condutor.hub?.sigla || 'diferente'} (não é {gerirGrupo?.hub?.sigla || 'deste grupo'})
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          className="btn-primary !px-3 !py-1.5 text-xs whitespace-nowrap"
                          onClick={() => vincularCondutorRegistrado(condutor)}
                          disabled={salvandoVinculos || bloqueado}
                          title={bloqueado ? 'Este entregador é de outro HUB' : 'Vincular ao grupo'}
                        >
                          {bloqueado ? 'Bloqueado' : 'Vincular'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 pt-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Vinculados ({vinculados.length})
                </div>
                <div className="relative w-56">
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    className="input py-1.5 pl-8 text-xs"
                    placeholder="Buscar vinculado..."
                    value={buscaVinculado}
                    onChange={(e) => setBuscaVinculado(e.target.value)}
                  />
                </div>
              </div>

              {canEdit && vinculados.length > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <button
                    type="button"
                    className="btn-ghost !py-1 !px-2 text-xs inline-flex items-center gap-1"
                    onClick={() =>
                      selecionadosVinculos.size === vinculadosFiltrados.length && vinculadosFiltrados.length > 0
                        ? setSelecionadosVinculos(new Set())
                        : selecionarTodosVisiveis()
                    }
                  >
                    {selecionadosVinculos.size === vinculadosFiltrados.length && vinculadosFiltrados.length > 0 ? (
                      <CheckSquare size={14} />
                    ) : (
                      <Square size={14} />
                    )}
                    {selecionadosVinculos.size === vinculadosFiltrados.length && vinculadosFiltrados.length > 0
                      ? 'Limpar seleção'
                      : `Selecionar todos (${vinculadosFiltrados.length})`}
                  </button>
                  <span className="text-xs text-slate-500">{selecionadosVinculos.size} selecionado(s)</span>
                  <div className="ml-auto flex items-center gap-2">
                    <button
                      type="button"
                      className="btn-secondary !py-1 !px-2.5 text-xs inline-flex items-center gap-1"
                      onClick={() => setConfirmarRemoverSelecionados(true)}
                      disabled={selecionadosVinculos.size === 0 || removendo}
                    >
                      <Trash2 size={14} /> Remover selecionados ({selecionadosVinculos.size})
                    </button>
                    <button
                      type="button"
                      className="btn-secondary !py-1 !px-2.5 text-xs inline-flex items-center gap-1 text-red-600"
                      onClick={() => setConfirmarRemoverTodos(true)}
                      disabled={removendo}
                    >
                      <Trash2 size={14} /> Remover todos
                    </button>
                  </div>
                </div>
              )}

              {loadingVinculos ? (
                <p className="text-xs text-slate-500">Carregando...</p>
              ) : vinculadosFiltrados.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhum entregador vinculado a este grupo.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {vinculadosFiltrados.map((v) => {
                    const selecionado = selecionadosVinculos.has(v.condutor_id);
                    return (
                      <span
                        key={v.condutor_id}
                        onClick={canEdit ? () => toggleSelecionadoVinculo(v.condutor_id) : undefined}
                        className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                          selecionado
                            ? 'border-brand-400 bg-brand-100 text-brand-900'
                            : 'border-brand-200 bg-brand-50 text-brand-800'
                        } ${canEdit ? 'cursor-pointer hover:border-brand-300' : ''}`}
                      >
                        {canEdit &&
                          (selecionado ? (
                            <CheckSquare size={12} />
                          ) : (
                            <Square size={12} className="text-brand-300" />
                          ))}
                        <span>
                          {v.condutor?.nome_completo || 'Condutor'}
                          {v.condutor?.cpf ? ` · ${v.condutor.cpf}` : ''}
                        </span>
                        {canEdit && (
                          <button
                            className="text-brand-400 hover:text-red-500"
                            title="Remover do grupo"
                            onClick={(e) => {
                              e.stopPropagation();
                              removerVinculo(v.condutor_id);
                            }}
                          >
                            <X size={12} />
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <button className="btn-secondary" onClick={() => setGerirGrupo(null)}>
                Fechar
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Excluir grupo"
        message={`Cuidado: excluir o grupo ${deleteTarget?.nome || ''}? Os entregadores continuam cadastrados, mas deixam de estar vinculados. Essa ação é definitiva.`}
        confirmLabel="Excluir"
        loading={deleting}
      />

      <ConfirmDialog
        open={confirmarRemoverSelecionados}
        onClose={() => setConfirmarRemoverSelecionados(false)}
        onConfirm={removerSelecionados}
        title="Remover selecionados"
        message={`Remover ${selecionadosVinculos.size} entregador(es) do grupo ${gerirGrupo?.nome || ''}? Eles continuam cadastrados, apenas saem deste grupo.`}
        confirmLabel="Remover"
        loading={removendo}
      />

      <ConfirmDialog
        open={confirmarRemoverTodos}
        onClose={() => setConfirmarRemoverTodos(false)}
        onConfirm={removerTodos}
        title="Remover todos os entregadores"
        message={`Cuidado: remover TODOS os ${vinculados.length} entregador(es) do grupo ${gerirGrupo?.nome || ''}? O grupo continua existindo, mas fica vazio. Essa ação não pode ser desfeita.`}
        confirmLabel="Remover todos"
        loading={removendo}
      />
    </div>
  );
}
