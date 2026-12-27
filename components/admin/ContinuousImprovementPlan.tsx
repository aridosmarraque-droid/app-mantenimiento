import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  getAllMachines,
  getAllOperationLogsByRange,
  getCostCenters,
  getCPReportsByRange,
  getCRReportsByRange,
  getWorkers
} from '../../services/db';
import {
  fetchReliabilityBundle,
  INITIAL_CORRECTIVE_ACTION_PROPOSALS,
  resolveMachineForHint,
  saveCorrectiveAction
} from '../../services/reliabilityDb';
import {
  evaluateCorrectiveAction,
  extractProductionDowntimesFromComments
} from '../../services/reliabilityEngine';
import {
  BreakdownAnalysis,
  CorrectiveAction,
  CorrectiveActionStatus,
  CorrectiveMetricType,
  Machine,
  OperationLog,
  ProductionDowntimeRecord,
  Worker
} from '../../types';
import { SimpleEvolutionChart } from './ReliabilityCharts';
import {
  ArrowLeft,
  Target,
  Plus,
  Edit3,
  RefreshCw,
  Loader2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Info,
  Save,
  X,
  TrendingDown,
  Sparkles
} from 'lucide-react';

interface Props {
  onBack: () => void;
}

const STATUS_OPTIONS: { value: CorrectiveActionStatus; label: string; color: string }[] = [
  { value: 'PENDIENTE', label: 'Pendiente', color: 'text-slate-600 bg-slate-100 border-slate-200' },
  { value: 'EN_EJECUCION', label: 'En ejecución', color: 'text-blue-700 bg-blue-50 border-blue-200' },
  { value: 'IMPLANTADA', label: 'Implantada', color: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
  { value: 'EN_VERIFICACION', label: 'En verificación', color: 'text-amber-800 bg-amber-50 border-amber-200' },
  { value: 'EFICAZ', label: 'Eficaz', color: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  { value: 'NO_EFICAZ', label: 'No eficaz', color: 'text-red-700 bg-red-50 border-red-200' }
];

const METRIC_OPTIONS: { value: CorrectiveMetricType; label: string }[] = [
  { value: 'BREAKDOWNS_PER_100H', label: 'Averías por cada 100 horas' },
  { value: 'HYDRAULIC_BREAKDOWNS_PER_100H', label: 'Averías hidráulicas por cada 100 horas' },
  { value: 'HYDRAULIC_LITERS_PER_100H', label: 'Litros aceite hidráulico por cada 100 horas' },
  { value: 'SCREEN_MESH_PER_100H', label: 'Roturas de mallas por cada 100 horas' },
  { value: 'REFUELING_STOPPAGE_MIN', label: 'Minutos de parada por repostaje (Pura)' },
  { value: 'NO_MATERIAL_STOPPAGE_H', label: 'Horas de parada por falta de material/alimentación' },
  { value: 'PREVENTIVE_ON_TIME_PCT', label: '% cumplimiento mantenimiento preventivo' },
  { value: 'CUSTOM', label: 'Indicador manual personalizado' }
];

export const ContinuousImprovementPlan: React.FC<Props> = ({ onBack }) => {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [actions, setActions] = useState<CorrectiveAction[]>([]);
  const [allLogs, setAllLogs] = useState<OperationLog[]>([]);
  const [analysesByLogId, setAnalysesByLogId] = useState<Map<string, BreakdownAnalysis>>(new Map());
  const [downtimes, setDowntimes] = useState<ProductionDowntimeRecord[]>([]);
  const [schemaNotice, setSchemaNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState<CorrectiveActionStatus | 'ALL'>('ALL');
  const [evalWindow, setEvalWindow] = useState<30 | 60 | 90>(60);
  const [showProposalsDrawer, setShowProposalsDrawer] = useState(false);

  // Modal de edición / creación
  const [editing, setEditing] = useState<Partial<CorrectiveAction> | null>(null);
  const [saving, setSaving] = useState(false);
  const [formWarning, setFormWarning] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const now = new Date();
      const startRange = new Date(now.getFullYear() - 1, 0, 1);

      const [allMachines, allWorkers, logs, centers, cpReports, crReports] = await Promise.all([
        getAllMachines(true),
        getWorkers(true),
        getAllOperationLogsByRange(startRange, now),
        getCostCenters(),
        getCPReportsByRange(startRange, now),
        getCRReportsByRange(startRange, now)
      ]);

      const bundle = await fetchReliabilityBundle(allMachines);
      const cMap = new Map<string, string>(centers.map(c => [c.id, c.name]));
      const breakdowns = logs.filter(l => l.type === 'BREAKDOWN');
      const extractedDowntimes = extractProductionDowntimesFromComments(
        cpReports,
        crReports,
        bundle.downtimeRecords,
        breakdowns,
        allMachines,
        cMap
      );

      setMachines(allMachines);
      setWorkers(allWorkers);
      setAllLogs(logs);
      setActions(bundle.correctiveActions);
      setAnalysesByLogId(new Map(bundle.analyses.map(a => [a.logId, a])));
      setDowntimes(extractedDowntimes);
      setSchemaNotice(bundle.schemaReady ? null : bundle.schemaMessage || null);
    } catch (e) {
      console.error('Error loading improvement plan:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const workersMap = useMemo(() => new Map(workers.map(w => [w.id, w])), [workers]);

  const evaluatedActions = useMemo(() => {
    return actions
      .filter(a => (statusFilter === 'ALL' ? true : a.status === statusFilter))
      .map(action => ({
        action,
        evaluation: evaluateCorrectiveAction(
          action,
          allLogs,
          analysesByLogId,
          downtimes,
          evalWindow
        )
      }));
  }, [actions, statusFilter, allLogs, analysesByLogId, downtimes, evalWindow]);

  const summaryCounts = useMemo(() => {
    return {
      total: actions.length,
      active: actions.filter(a => a.status === 'EN_EJECUCION' || a.status === 'IMPLANTADA' || a.status === 'EN_VERIFICACION').length,
      effective: actions.filter(a => a.status === 'EFICAZ').length,
      pending: actions.filter(a => a.status === 'PENDIENTE').length
    };
  }, [actions]);

  const openEditor = (action?: CorrectiveAction) => {
    setFormWarning(null);
    if (action) {
      setEditing({ ...action });
    } else {
      setEditing({
        title: '',
        machineId: '',
        machineLabel: '',
        problemDetected: '',
        relatedLogIds: [],
        correctiveMeasure: '',
        responsibleWorkerId: '',
        plannedDate: '',
        implementationDate: '',
        metricType: 'BREAKDOWNS_PER_100H',
        trackingIndicator: 'Averías por cada 100 horas',
        initialValue: null,
        targetDescription: 'Reducir al menos un 30 % (objetivo configurable)',
        targetReductionPct: 30,
        targetAbsoluteValue: null,
        posteriorResult: null,
        status: 'PENDIENTE',
        evaluationWindowDays: 60,
        notes: ''
      });
    }
  };

  const openProposalToActivate = (prop: Omit<CorrectiveAction, 'id'>, idx: number) => {
    const hint =
      idx === 0
        ? 'CINTAS TRANSPORTADORAS'
        : idx === 1
        ? 'PC-6'
        : idx === 2
        ? 'DP-6'
        : idx === 4
        ? 'CR-1'
        : '';
    const matched = hint ? resolveMachineForHint(hint, machines) : undefined;
    setFormWarning(null);
    setEditing({
      ...prop,
      id: undefined,
      machineId: matched?.id || '',
      isTemplateProposal: false
    });
    setShowProposalsDrawer(false);
  };

  const handleSave = async () => {
    if (!editing || !editing.title?.trim() || !editing.problemDetected?.trim()) {
      setFormWarning('Complete al menos el título y el problema detectado.');
      return;
    }

    // Regla crítica: no permitir marcar como EFICAZ sin fecha de implantación real
    if (editing.status === 'EFICAZ' && !editing.implementationDate) {
      setFormWarning(
        'No se puede marcar una acción como «Eficaz» sin fecha real de implantación y verificación posterior.'
      );
      return;
    }

    setSaving(true);
    setFormWarning(null);
    try {
      const m = machines.find(mm => mm.id === editing.machineId);
      const label =
        editing.machineLabel?.trim() ||
        (m ? `${m.companyCode ? `[${m.companyCode}] ` : ''}${m.name}` : 'Flota / Planta');

      const saved = await saveCorrectiveAction({
        id: editing.id,
        title: editing.title.trim(),
        machineId: editing.machineId || null,
        machineIds: editing.machineIds || [],
        machineLabel: label,
        componentId: editing.componentId || null,
        problemDetected: editing.problemDetected.trim(),
        relatedLogIds: editing.relatedLogIds || [],
        correctiveMeasure: editing.correctiveMeasure?.trim() || '',
        responsibleWorkerId: editing.responsibleWorkerId || null,
        plannedDate: editing.plannedDate || null,
        implementationDate: editing.implementationDate || null,
        metricType: (editing.metricType as CorrectiveMetricType) || 'BREAKDOWNS_PER_100H',
        trackingIndicator: editing.trackingIndicator?.trim() || 'Indicador de seguimiento',
        initialValue: editing.initialValue ?? null,
        targetDescription: editing.targetDescription?.trim() || '',
        targetReductionPct: editing.targetReductionPct ?? null,
        targetAbsoluteValue: editing.targetAbsoluteValue ?? null,
        posteriorResult: editing.posteriorResult ?? null,
        status: (editing.status as CorrectiveActionStatus) || 'PENDIENTE',
        evaluationWindowDays: (editing.evaluationWindowDays as 30 | 60 | 90) || 60,
        notes: editing.notes?.trim() || undefined
      });

      setActions(prev => {
        const exists = prev.some(a => a.id === saved.id);
        return exists ? prev.map(a => (a.id === saved.id ? saved : a)) : [saved, ...prev];
      });
      setEditing(null);
    } catch (err: any) {
      setFormWarning(`Error guardando acción: ${err?.message || 'Error desconocido'}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 min-h-screen">
      {/* Header */}
      <div className="bg-white px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="font-bold text-base sm:text-lg text-slate-900 flex items-center gap-2 leading-tight">
              <Target className="text-indigo-600" size={20} /> Plan de Mejora Continua y Acciones Correctivas
            </h2>
            <p className="text-xs text-slate-500">
              Seguimiento de acciones correctivas con verificación automática antes / después (30, 60 o 90 días)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowProposalsDrawer(v => !v)}
            className="px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg flex items-center gap-1.5"
          >
            <Sparkles size={14} /> 7 propuestas iniciales
          </button>
          <button
            onClick={() => openEditor()}
            className="px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1.5"
          >
            <Plus size={14} /> Nueva acción
          </button>
          <button
            onClick={loadData}
            className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-6 max-w-6xl mx-auto w-full space-y-5">
        {schemaNotice && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
            <Info size={16} className="shrink-0 mt-0.5 text-amber-600" />
            <span>{schemaNotice}</span>
          </div>
        )}

        {/* KPIs de cartera de acciones */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Acciones registradas</p>
            <p className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1">{summaryCounts.total}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Pendientes</p>
            <p className="text-2xl font-black font-mono tabular-nums text-slate-700 mt-1">{summaryCounts.pending}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">En curso / verificación</p>
            <p className="text-2xl font-black font-mono tabular-nums text-blue-700 mt-1">{summaryCounts.active}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Eficaces (verificadas)</p>
            <p className="text-2xl font-black font-mono tabular-nums text-emerald-700 mt-1">
              {summaryCounts.effective}
            </p>
          </div>
        </div>

        {/* Catálogo de las 7 propuestas iniciales configurables */}
        {showProposalsDrawer && (
          <div className="bg-white border border-indigo-200 rounded-xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Propuestas Iniciales de Mejora (Objetivos Configurables — No Resultados Conseguidos)
                </h3>
                <p className="text-xs text-slate-500">
                  Seleccione cualquier propuesta para abrirla, ajustar responsable/objetivo/fecha y registrarla en su Plan
                  de Mejora.
                </p>
              </div>
              <button onClick={() => setShowProposalsDrawer(false)} className="text-slate-400 hover:text-slate-700">
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {INITIAL_CORRECTIVE_ACTION_PROPOSALS.map((prop, idx) => (
                <div
                  key={prop.title}
                  className="border border-slate-200 rounded-lg p-3 bg-slate-50/50 flex flex-col justify-between gap-2"
                >
                  <div>
                    <p className="text-xs font-bold text-slate-900">{prop.title}</p>
                    <p className="text-[11px] text-slate-500">{prop.machineLabel}</p>
                    <p className="text-[11px] text-slate-600 mt-1">{prop.problemDetected}</p>
                    <p className="text-[11px] text-indigo-800 font-medium mt-1">
                      Indicador: {prop.trackingIndicator} · Objetivo: {prop.targetDescription}
                    </p>
                  </div>
                  <button
                    onClick={() => openProposalToActivate(prop, idx)}
                    className="self-start px-3 py-1 text-[11px] font-bold bg-indigo-600 text-white rounded hover:bg-indigo-700"
                  >
                    Incorporar al plan
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Controles de filtro y ventana de comparación */}
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-500">Estado:</span>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as any)}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white font-semibold text-slate-700"
            >
              <option value="ALL">Todos los estados</option>
              {STATUS_OPTIONS.map(s => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-500">Ventana antes / después:</span>
            {([30, 60, 90] as const).map(w => (
              <button
                key={w}
                onClick={() => setEvalWindow(w)}
                className={`px-2.5 py-1 rounded-md font-bold border ${
                  evalWindow === w
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {w} días
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center text-slate-400">
            <Loader2 className="animate-spin text-indigo-600 mb-3" size={36} />
            <p className="text-xs font-semibold uppercase tracking-wider">Evaluando eficacia de acciones...</p>
          </div>
        ) : evaluatedActions.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-700">No hay acciones correctivas para los filtros actuales.</p>
            <p className="text-xs text-slate-500">
              Puede abrir las «7 propuestas iniciales» o crear una acción correctiva nueva.
            </p>
            <button
              onClick={() => setShowProposalsDrawer(true)}
              className="px-4 py-2 text-xs font-bold bg-indigo-600 text-white rounded-lg"
            >
              Ver las 7 propuestas iniciales configurables
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {evaluatedActions.map(({ action, evaluation }) => {
              const statusMeta = STATUS_OPTIONS.find(s => s.value === action.status) || STATUS_OPTIONS[0];
              const resp = action.responsibleWorkerId ? workersMap.get(action.responsibleWorkerId) : undefined;

              return (
                <div
                  key={action.id}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                >
                  <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Columna izquierda: ficha de la acción */}
                    <div className="lg:col-span-7 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-slate-900">{action.title}</h3>
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded border ${statusMeta.color}`}
                            >
                              {statusMeta.label}
                            </span>
                            {action.isTemplateProposal && (
                              <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                                Propuesta configurable
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 font-medium mt-0.5">{action.machineLabel}</p>
                        </div>

                        <button
                          onClick={() => openEditor(action)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg flex items-center gap-1"
                        >
                          <Edit3 size={13} /> Editar
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-3">
                          <p className="text-[10px] font-bold uppercase text-slate-400 mb-1">Problema detectado</p>
                          <p className="text-slate-700 leading-relaxed">{action.problemDetected}</p>
                        </div>
                        <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-3">
                          <p className="text-[10px] font-bold uppercase text-slate-400 mb-1">Medida correctiva</p>
                          <p className="text-slate-700 leading-relaxed">
                            {action.correctiveMeasure || 'Por definir'}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-1 border-t border-slate-100">
                        <div>
                          <span className="text-slate-400 block">Responsable</span>
                          <strong className="text-slate-800">{resp?.name || 'Sin asignar'}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Fecha prevista</span>
                          <strong className="font-mono text-slate-800">{action.plannedDate || '—'}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Implantación real</span>
                          <strong className="font-mono text-slate-800">{action.implementationDate || 'Pendiente'}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Objetivo</span>
                          <strong className="text-slate-800">{action.targetDescription || '—'}</strong>
                        </div>
                      </div>
                    </div>

                    {/* Columna derecha: Verificación automática antes / después */}
                    <div className="lg:col-span-5 bg-slate-50/70 border border-slate-200 rounded-xl p-4 flex flex-col justify-between space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase text-slate-500">
                            Verificación antes / después ({evalWindow} d)
                          </p>
                          <p className="text-[11px] text-slate-600">{action.trackingIndicator}</p>
                        </div>
                        <span
                          className={`text-[11px] font-bold flex items-center gap-1 ${
                            evaluation.verdict === 'TARGET_MET'
                              ? 'text-emerald-700'
                              : evaluation.verdict === 'IMPROVING'
                              ? 'text-blue-700'
                              : evaluation.verdict === 'NO_IMPROVEMENT'
                              ? 'text-red-600'
                              : 'text-amber-700'
                          }`}
                        >
                          {evaluation.verdict === 'TARGET_MET' && <CheckCircle2 size={14} />}
                          {evaluation.verdict === 'IMPROVING' && <TrendingDown size={14} />}
                          {evaluation.verdict === 'NO_IMPROVEMENT' && <AlertTriangle size={14} />}
                          {evaluation.verdict === 'PENDING_EVALUATION' && <Clock size={14} />}
                          {evaluation.verdictLabel}
                        </span>
                      </div>

                      {!evaluation.canEvaluate ? (
                        <div className="bg-white border border-amber-200 rounded-lg p-3 text-xs text-amber-900 space-y-1">
                          <p className="font-bold">Pendiente de evaluación</p>
                          <p className="text-[11px] text-amber-800">{evaluation.reasonIfPending}</p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-2 text-center bg-white border border-slate-200 rounded-lg p-2.5">
                          <div>
                            <span className="text-[10px] uppercase text-slate-400 block">Antes ({evalWindow}d)</span>
                            <span className="font-mono font-bold text-sm text-slate-800">
                              {evaluation.beforePeriod.value} {evaluation.unit}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase text-slate-400 block">Después ({evalWindow}d)</span>
                            <span className="font-mono font-bold text-sm text-slate-900">
                              {evaluation.afterPeriod.value} {evaluation.unit}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase text-slate-400 block">Variación</span>
                            <span
                              className={`font-mono font-bold text-sm ${
                                evaluation.variationPct != null && evaluation.variationPct < 0
                                  ? 'text-emerald-700'
                                  : 'text-red-600'
                              }`}
                            >
                              {evaluation.variationPct != null
                                ? `${evaluation.variationPct > 0 ? '+' : ''}${evaluation.variationPct}%`
                                : '—'}
                            </span>
                          </div>
                        </div>
                      )}

                      {evaluation.seriesPoints.length > 0 && (
                        <SimpleEvolutionChart
                          points={evaluation.seriesPoints.map(pt => ({
                            label: pt.label,
                            primary: pt.value,
                            highlight: pt.phase
                          }))}
                          primaryLabel="Evolución (A=Antes / D=Después)"
                          unit={evaluation.unit}
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal crear / editar acción correctiva */}
      {editing && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">
                {editing.id ? 'Editar Acción Correctiva' : 'Registrar Acción Correctiva'}
              </h3>
              <button onClick={() => setEditing(null)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
              {formWarning && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-800 font-medium">
                  {formWarning}
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Título de la acción *</label>
                <input
                  value={editing.title || ''}
                  onChange={e => setEditing({ ...editing, title: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Máquina principal</label>
                  <select
                    value={editing.machineId || ''}
                    onChange={e => {
                      const m = machines.find(mm => mm.id === e.target.value);
                      setEditing({
                        ...editing,
                        machineId: e.target.value,
                        machineLabel: m
                          ? `${m.companyCode ? `[${m.companyCode}] ` : ''}${m.name}`
                          : editing.machineLabel || ''
                      });
                    }}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white"
                  >
                    <option value="">Ámbito planta / varias máquinas</option>
                    {machines.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.companyCode ? `[${m.companyCode}] ` : ''}
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Etiqueta máquina / componente</label>
                  <input
                    value={editing.machineLabel || ''}
                    onChange={e => setEditing({ ...editing, machineLabel: e.target.value })}
                    placeholder="Ej. Cinta nº 5 alimentación HP100"
                    className="w-full border border-slate-300 rounded-lg p-2"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Problema detectado *</label>
                <textarea
                  rows={2}
                  value={editing.problemDetected || ''}
                  onChange={e => setEditing({ ...editing, problemDetected: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Medida correctiva propuesta / ejecutada</label>
                <textarea
                  rows={2}
                  value={editing.correctiveMeasure || ''}
                  onChange={e => setEditing({ ...editing, correctiveMeasure: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Responsable</label>
                  <select
                    value={editing.responsibleWorkerId || ''}
                    onChange={e => setEditing({ ...editing, responsibleWorkerId: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white"
                  >
                    <option value="">Sin asignar</option>
                    {workers
                      .filter(w => w.activo !== false)
                      .map(w => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Fecha prevista</label>
                  <input
                    type="date"
                    value={editing.plannedDate || ''}
                    onChange={e => setEditing({ ...editing, plannedDate: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Fecha implantación real</label>
                  <input
                    type="date"
                    value={editing.implementationDate || ''}
                    onChange={e => setEditing({ ...editing, implementationDate: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tipo de indicador automático</label>
                  <select
                    value={editing.metricType || 'BREAKDOWNS_PER_100H'}
                    onChange={e => setEditing({ ...editing, metricType: e.target.value as CorrectiveMetricType })}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white"
                  >
                    {METRIC_OPTIONS.map(o => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Estado</label>
                  <select
                    value={editing.status || 'PENDIENTE'}
                    onChange={e => setEditing({ ...editing, status: e.target.value as CorrectiveActionStatus })}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white"
                  >
                    {STATUS_OPTIONS.map(s => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Descripción del objetivo (configurable)</label>
                  <input
                    value={editing.targetDescription || ''}
                    onChange={e => setEditing({ ...editing, targetDescription: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Reducción objetivo (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={editing.targetReductionPct ?? ''}
                    onChange={e =>
                      setEditing({
                        ...editing,
                        targetReductionPct: e.target.value === '' ? null : Number(e.target.value)
                      })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notas de seguimiento</label>
                <textarea
                  rows={2}
                  value={editing.notes || ''}
                  onChange={e => setEditing({ ...editing, notes: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setEditing(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg"
              >
                Cancelar
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1.5 disabled:opacity-50"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Guardar acción
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
