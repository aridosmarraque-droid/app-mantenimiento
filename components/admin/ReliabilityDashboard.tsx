import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  getAllMachines,
  getAllOperationLogsByRange,
  getCostCenters,
  getAllSubCenters,
  getWorkers,
  getServiceProviders,
  updateOperationLog
} from '../../services/db';
import {
  fetchReliabilityBundle,
  saveBreakdownAnalysis,
  saveRecurrenceConfig,
  saveCorrectiveAction,
  DEFAULT_RECURRENCE_CONFIG
} from '../../services/reliabilityDb';
import {
  enrichBreakdowns,
  computePareto,
  detectRecurrentBreakdowns,
  EnrichedBreakdown
} from '../../services/reliabilityEngine';
import {
  BREAKDOWN_FAMILIES,
  BreakdownAnalysis,
  BreakdownFamily,
  CostCenter,
  CorrectiveAction,
  InspectionExecution,
  Machine,
  MachineComponent,
  OperationLog,
  RecurrenceConfig,
  RepairType,
  ServiceProvider,
  SubCenter,
  Worker
} from '../../types';
import { ParetoChart } from './ReliabilityCharts';
import {
  ArrowLeft,
  RefreshCw,
  Loader2,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Minus,
  CheckCircle2,
  Edit2,
  X,
  Save,
  Settings,
  ChevronRight,
  Plus,
  ClipboardCheck
} from 'lucide-react';

interface Props {
  onBack: () => void;
  currentUser?: Worker | null;
  onNavigateModule?: (module: 'INSPECTIONS' | 'IMPROVEMENT' | 'FLUIDS' | 'QUALITY') => void;
}

type PeriodPreset = 'MONTH' | 'QUARTER' | 'SEMESTER' | 'YEAR' | 'CUSTOM';
type RankingMetric = 'COUNT' | 'STOPPAGE' | 'FREQ_100H' | 'RECURRENCE' | 'FLUIDS';
type TabView = 'OVERVIEW' | 'RANKING' | 'BREAKDOWNS' | 'RECURRENCE';

const toDateInput = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const computePresetRange = (preset: PeriodPreset, customStart: string, customEnd: string) => {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  let start = new Date(now.getFullYear(), now.getMonth(), 1);

  if (preset === 'QUARTER') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    start = new Date(now.getFullYear(), qStartMonth, 1);
  } else if (preset === 'SEMESTER') {
    const sStartMonth = now.getMonth() < 6 ? 0 : 6;
    start = new Date(now.getFullYear(), sStartMonth, 1);
  } else if (preset === 'YEAR') {
    start = new Date(now.getFullYear(), 0, 1);
  } else if (preset === 'CUSTOM' && customStart && customEnd) {
    start = new Date(`${customStart}T00:00:00`);
    const cEnd = new Date(`${customEnd}T23:59:59`);
    const spanMs = Math.max(86400000, cEnd.getTime() - start.getTime());
    const prevEnd = new Date(start.getTime() - 1000);
    const prevStart = new Date(prevEnd.getTime() - spanMs);
    return { start, end: cEnd, prevStart, prevEnd };
  }

  const spanMs = Math.max(86400000, end.getTime() - start.getTime());
  const prevEnd = new Date(start.getTime() - 1000);
  const prevStart = new Date(prevEnd.getTime() - spanMs);
  return { start, end, prevStart, prevEnd };
};

export const ReliabilityDashboard: React.FC<Props> = ({ onBack, currentUser, onNavigateModule }) => {
  const [loading, setLoading] = useState(true);
  const [schemaNotice, setSchemaNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabView>('OVERVIEW');

  // Datos maestros y registros
  const [machines, setMachines] = useState<Machine[]>([]);
  const [centers, setCenters] = useState<CostCenter[]>([]);
  const [subCenters, setSubCenters] = useState<SubCenter[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [providers, setProviders] = useState<ServiceProvider[]>([]);
  const [allLogs, setAllLogs] = useState<OperationLog[]>([]);
  const [analyses, setAnalyses] = useState<BreakdownAnalysis[]>([]);
  const [components, setComponents] = useState<MachineComponent[]>([]);
  const [executions, setExecutions] = useState<InspectionExecution[]>([]);
  const [correctiveActions, setCorrectiveActions] = useState<CorrectiveAction[]>([]);
  const [recurrenceConfig, setRecurrenceConfig] = useState<RecurrenceConfig>(DEFAULT_RECURRENCE_CONFIG);

  // Filtros
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('YEAR');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-01-01`;
  });
  const [customEnd, setCustomEnd] = useState(() => toDateInput(new Date()));
  const [selectedCenterId, setSelectedCenterId] = useState('');
  const [selectedSubCenterId, setSelectedSubCenterId] = useState('');
  const [selectedMachineId, setSelectedMachineId] = useState('');
  const [selectedFamily, setSelectedFamily] = useState<string>('');
  const [rankingMetric, setRankingMetric] = useState<RankingMetric>('COUNT');

  // Modales: Dossier de Máquina, Enriquecimiento de Avería y Configuración de Recurrencia
  const [dossierMachineId, setDossierMachineId] = useState<string | null>(null);
  const [editingBreakdown, setEditingBreakdown] = useState<EnrichedBreakdown | null>(null);
  const [savingAnalysis, setSavingAnalysis] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Estado formulario edición avería (responsable mantenimiento)
  const [editForm, setEditForm] = useState<{
    affectedComponent: string;
    componentId: string;
    confirmedFamily: BreakdownFamily;
    familyConfirmed: boolean;
    confirmedRootCause: string;
    repairType: RepairType;
    isContinuationOfLogId: string;
    stoppageMinutes: string;
    repairMinutes: string;
    waitingPartsMinutes: string;
    costEur: string;
    notes: string;
  }>({
    affectedComponent: '',
    componentId: '',
    confirmedFamily: 'Otros',
    familyConfirmed: false,
    confirmedRootCause: '',
    repairType: 'PENDIENTE',
    isContinuationOfLogId: '',
    stoppageMinutes: '',
    repairMinutes: '',
    waitingPartsMinutes: '',
    costEur: '',
    notes: ''
  });

  const { start, end, prevStart, prevEnd } = useMemo(
    () => computePresetRange(periodPreset, customStart, customEnd),
    [periodPreset, customStart, customEnd]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      // Traer desde prevStart (y al menos 120 días antes de start para recurrencia) hasta end
      const fetchStart = new Date(Math.min(prevStart.getTime(), start.getTime() - 120 * 86400000));
      const [mData, cData, scData, wData, pData, logsData] = await Promise.all([
        getAllMachines(false),
        getCostCenters(),
        getAllSubCenters(),
        getWorkers(false),
        getServiceProviders(),
        getAllOperationLogsByRange(fetchStart, end)
      ]);
      const bundle = await fetchReliabilityBundle(mData);

      setMachines(mData);
      setCenters(cData);
      setSubCenters(scData);
      setWorkers(wData);
      setProviders(pData);
      setAllLogs(logsData);
      setAnalyses(bundle.analyses);
      setComponents(bundle.components);
      setExecutions(bundle.executions);
      setCorrectiveActions(bundle.correctiveActions);
      setRecurrenceConfig(bundle.recurrenceConfig);
      setSchemaNotice(bundle.schemaReady ? null : (bundle.schemaMessage || null));
    } catch (e) {
      console.error('Error cargando Fiabilidad y Mantenimiento:', e);
    } finally {
      setLoading(false);
    }
  }, [prevStart, start, end]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const showToast = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3500);
  };

  const machinesById = useMemo(() => new Map(machines.map(m => [m.id, m])), [machines]);
  const centersById = useMemo(() => new Map(centers.map(c => [c.id, c])), [centers]);
  const workersById = useMemo(() => new Map(workers.map(w => [w.id, w])), [workers]);
  const providersById = useMemo(() => new Map(providers.map(p => [p.id, p])), [providers]);
  const analysesByLogId = useMemo(() => new Map(analyses.map(a => [a.logId, a])), [analyses]);

  const availableSubCenters = useMemo(
    () => (selectedCenterId ? subCenters.filter(s => s.centerId === selectedCenterId) : subCenters),
    [subCenters, selectedCenterId]
  );

  const filteredMachines = useMemo(() => {
    return machines.filter(m => {
      if (selectedCenterId && m.costCenterId !== selectedCenterId) return false;
      if (selectedSubCenterId && m.subCenterId !== selectedSubCenterId) return false;
      if (selectedMachineId && m.id !== selectedMachineId) return false;
      return true;
    });
  }, [machines, selectedCenterId, selectedSubCenterId, selectedMachineId]);

  const filteredMachineIds = useMemo(() => new Set(filteredMachines.map(m => m.id)), [filteredMachines]);

  // Logs del periodo actual y periodo anterior
  const periodLogs = useMemo(() => {
    const sMs = start.getTime();
    const eMs = end.getTime();
    return allLogs.filter(l => {
      if (!filteredMachineIds.has(l.machineId)) return false;
      const ms = new Date(l.date).getTime();
      return ms >= sMs && ms <= eMs;
    });
  }, [allLogs, filteredMachineIds, start, end]);

  const prevPeriodLogs = useMemo(() => {
    const sMs = prevStart.getTime();
    const eMs = prevEnd.getTime();
    return allLogs.filter(l => {
      if (!filteredMachineIds.has(l.machineId)) return false;
      const ms = new Date(l.date).getTime();
      return ms >= sMs && ms <= eMs;
    });
  }, [allLogs, filteredMachineIds, prevStart, prevEnd]);

  // Averías enriquecidas (periodo actual + ventana ampliada para recurrencia)
  const enrichedPeriodBreakdowns = useMemo(() => {
    const raw = periodLogs.filter(l => l.type === 'BREAKDOWN');
    const enriched = enrichBreakdowns(raw, machinesById, analysesByLogId);
    if (!selectedFamily) return enriched;
    return enriched.filter(e => e.effectiveFamily === selectedFamily);
  }, [periodLogs, machinesById, analysesByLogId, selectedFamily]);

  const enrichedPrevBreakdowns = useMemo(() => {
    const raw = prevPeriodLogs.filter(l => l.type === 'BREAKDOWN');
    const enriched = enrichBreakdowns(raw, machinesById, analysesByLogId);
    if (!selectedFamily) return enriched;
    return enriched.filter(e => e.effectiveFamily === selectedFamily);
  }, [prevPeriodLogs, machinesById, analysesByLogId, selectedFamily]);

  // Alertas de recurrencia
  const recurrenceAlerts = useMemo(() => {
    const rawAllBreakdowns = allLogs.filter(l => l.type === 'BREAKDOWN' && filteredMachineIds.has(l.machineId));
    const enrichedAll = enrichBreakdowns(rawAllBreakdowns, machinesById, analysesByLogId);
    const filtered = selectedFamily ? enrichedAll.filter(e => e.effectiveFamily === selectedFamily) : enrichedAll;
    return detectRecurrentBreakdowns(filtered, recurrenceConfig, correctiveActions);
  }, [allLogs, filteredMachineIds, machinesById, analysesByLogId, selectedFamily, recurrenceConfig, correctiveActions]);

  // 3.1 Indicadores Generales
  const kpis = useMemo(() => {
    const independentCurr = enrichedPeriodBreakdowns.filter(b => !b.isContinuation);
    const independentPrev = enrichedPrevBreakdowns.filter(b => !b.isContinuation);
    const breakdownsCount = independentCurr.length;
    const prevBreakdownsCount = independentPrev.length;
    const breakdownsDiff = breakdownsCount - prevBreakdownsCount;

    const affectedMachines = new Set(independentCurr.map(b => b.log.machineId)).size;
    const scheduledDone = periodLogs.filter(l => l.type === 'SCHEDULED').length;
    const prevScheduledDone = prevPeriodLogs.filter(l => l.type === 'SCHEDULED').length;

    const knownStoppages = enrichedPeriodBreakdowns.filter(b => b.effectiveStoppageMinutes != null);
    const totalStoppageMin = knownStoppages.reduce((acc, b) => acc + (b.effectiveStoppageMinutes || 0), 0);
    const unknownStoppageCount = enrichedPeriodBreakdowns.length - knownStoppages.length;

    const levelLogs = periodLogs.filter(l => l.type === 'LEVELS');
    const hydraulicL = Number(levelLogs.reduce((acc, l) => acc + (l.hydraulicOil || 0), 0).toFixed(1));
    const motorL = Number(levelLogs.reduce((acc, l) => acc + (l.motorOil || 0), 0).toFixed(1));
    const coolantL = Number(levelLogs.reduce((acc, l) => acc + (l.coolant || 0), 0).toFixed(1));

    const recurrentAlertsCount = recurrenceAlerts.filter(a => a.type === 'SHORT_WINDOW' || a.type === 'LONG_WINDOW').length;
    const provisionalCount = recurrenceAlerts.filter(a => a.type === 'PROVISIONAL_PENDING').length;

    return {
      breakdownsCount,
      prevBreakdownsCount,
      breakdownsDiff,
      affectedMachines,
      scheduledDone,
      prevScheduledDone,
      totalStoppageHours: knownStoppages.length > 0 ? Number((totalStoppageMin / 60).toFixed(1)) : null,
      knownStoppagesCount: knownStoppages.length,
      unknownStoppageCount,
      hydraulicL,
      motorL,
      coolantL,
      recurrentAlertsCount,
      provisionalCount
    };
  }, [enrichedPeriodBreakdowns, enrichedPrevBreakdowns, periodLogs, prevPeriodLogs, recurrenceAlerts]);

  // 3.2 Ranking de maquinaria problemática
  const machineRanking = useMemo(() => {
    const alertsByMachine = new Map<string, number>();
    recurrenceAlerts.forEach(a => {
      alertsByMachine.set(a.machineId, (alertsByMachine.get(a.machineId) || 0) + 1);
    });

    const rows = filteredMachines.map(machine => {
      const mBreakdowns = enrichedPeriodBreakdowns.filter(b => b.log.machineId === machine.id && !b.isContinuation);
      const mAllLogs = periodLogs.filter(l => l.machineId === machine.id);
      const mLevels = mAllLogs.filter(l => l.type === 'LEVELS');
      const fluidsTotal = Number(
        mLevels.reduce((acc, l) => acc + (l.hydraulicOil || 0) + (l.motorOil || 0) + (l.coolant || 0), 0).toFixed(1)
      );
      const hydraulicTotal = Number(mLevels.reduce((acc, l) => acc + (l.hydraulicOil || 0), 0).toFixed(1));
      const coolantTotal = Number(mLevels.reduce((acc, l) => acc + (l.coolant || 0), 0).toFixed(1));

      const knownStops = mBreakdowns.filter(b => b.effectiveStoppageMinutes != null);
      const stoppageHours = knownStops.length > 0
        ? Number((knownStops.reduce((acc, b) => acc + (b.effectiveStoppageMinutes || 0), 0) / 60).toFixed(1))
        : null;

      // Horas trabajadas fiables en periodo (solo si contador sin retrocesos y unidad horas)
      let reliableWorkedHours: number | null = null;
      if (machine.requiresHours && machine.counterUnit !== 'KM') {
        const hourLogs = mAllLogs
          .filter(l => l.hoursAtExecution > 0)
          .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        if (hourLogs.length >= 2) {
          let monotonic = true;
          for (let i = 1; i < hourLogs.length; i++) {
            if (hourLogs[i].hoursAtExecution < hourLogs[i - 1].hoursAtExecution) {
              monotonic = false;
              break;
            }
          }
          if (monotonic) {
            const delta = hourLogs[hourLogs.length - 1].hoursAtExecution - hourLogs[0].hoursAtExecution;
            if (delta >= 20) reliableWorkedHours = Number(delta.toFixed(1));
          }
        }
      }

      const freqPer100h =
        reliableWorkedHours && mBreakdowns.length > 0
          ? Number(((mBreakdowns.length / reliableWorkedHours) * 100).toFixed(2))
          : null;

      const recurrenceCount = alertsByMachine.get(machine.id) || 0;
      const topFamilyMap = new Map<string, number>();
      mBreakdowns.forEach(b => topFamilyMap.set(b.effectiveFamily, (topFamilyMap.get(b.effectiveFamily) || 0) + 1));
      const topFamily = [...topFamilyMap.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '-';

      return {
        machine,
        centerName: centersById.get(machine.costCenterId)?.name || 'Sin centro',
        breakdownsCount: mBreakdowns.length,
        stoppageHours,
        reliableWorkedHours,
        freqPer100h,
        recurrenceCount,
        fluidsTotal,
        hydraulicTotal,
        coolantTotal,
        topFamily,
        pendingActions: correctiveActions.filter(a => a.machineId === machine.id && a.status !== 'EFICAZ').length
      };
    }).filter(r => r.breakdownsCount > 0 || r.fluidsTotal > 0 || r.recurrenceCount > 0);

    return rows.sort((a, b) => {
      if (rankingMetric === 'STOPPAGE') return (b.stoppageHours ?? -1) - (a.stoppageHours ?? -1);
      if (rankingMetric === 'FREQ_100H') return (b.freqPer100h ?? -1) - (a.freqPer100h ?? -1);
      if (rankingMetric === 'RECURRENCE') return b.recurrenceCount - a.recurrenceCount || b.breakdownsCount - a.breakdownsCount;
      if (rankingMetric === 'FLUIDS') return b.fluidsTotal - a.fluidsTotal;
      return b.breakdownsCount - a.breakdownsCount || b.recurrenceCount - a.recurrenceCount;
    });
  }, [filteredMachines, enrichedPeriodBreakdowns, periodLogs, recurrenceAlerts, centersById, correctiveActions, rankingMetric]);

  // 3.3 Paretos por Máquina y por Familia
  const machinePareto = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    enrichedPeriodBreakdowns
      .filter(b => !b.isContinuation)
      .forEach(b => {
        const m = b.machine;
        const label = m ? (m.companyCode || m.name) : 'Desconocida';
        const cur = counts.get(b.log.machineId) || { label, count: 0 };
        cur.count += 1;
        counts.set(b.log.machineId, cur);
      });
    return computePareto([...counts.entries()].map(([key, v]) => ({ key, label: v.label, count: v.count })));
  }, [enrichedPeriodBreakdowns]);

  const familyPareto = useMemo(() => {
    const counts = new Map<string, number>();
    enrichedPeriodBreakdowns
      .filter(b => !b.isContinuation)
      .forEach(b => {
        counts.set(b.effectiveFamily, (counts.get(b.effectiveFamily) || 0) + 1);
      });
    return computePareto([...counts.entries()].map(([key, count]) => ({ key, label: key, count })));
  }, [enrichedPeriodBreakdowns]);

  // Abrir editor técnico de avería (sin tocar texto original)
  const openBreakdownEditor = (item: EnrichedBreakdown) => {
    setEditingBreakdown(item);
    setEditForm({
      affectedComponent: item.analysis?.affectedComponent || item.componentLabel || '',
      componentId: item.analysis?.componentId || '',
      confirmedFamily: item.effectiveFamily,
      familyConfirmed: item.isFamilyConfirmed,
      confirmedRootCause: item.analysis?.confirmedRootCause || '',
      repairType: item.repairType,
      isContinuationOfLogId: item.analysis?.isContinuationOfLogId || '',
      stoppageMinutes: item.effectiveStoppageMinutes != null ? String(item.effectiveStoppageMinutes) : '',
      repairMinutes: item.analysis?.repairMinutes != null ? String(item.analysis.repairMinutes) : '',
      waitingPartsMinutes: item.analysis?.waitingPartsMinutes != null ? String(item.analysis.waitingPartsMinutes) : '',
      costEur: item.analysis?.costEur != null ? String(item.analysis.costEur) : '',
      notes: item.analysis?.notes || ''
    });
  };

  const handleConfirmQuickFamily = async (item: EnrichedBreakdown) => {
    try {
      const saved = await saveBreakdownAnalysis({
        ...(item.analysis || {}),
        logId: item.log.id,
        machineId: item.log.machineId,
        affectedComponent: item.analysis?.affectedComponent || item.componentLabel,
        proposedFamily: item.analysis?.proposedFamily || item.effectiveFamily,
        confirmedFamily: item.effectiveFamily,
        familyConfirmed: true,
        repairType: item.repairType,
        stoppageMinutes: item.effectiveStoppageMinutes
      });
      setAnalyses(prev => {
        const idx = prev.findIndex(a => a.logId === saved.logId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = saved;
          return copy;
        }
        return [...prev, saved];
      });
      showToast(`Familia «${item.effectiveFamily}» confirmada.`);
    } catch (e: any) {
      showToast(`Error: ${e.message}`);
    }
  };

  const handleSaveBreakdownAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBreakdown) return;
    setSavingAnalysis(true);
    try {
      const parseOptionalNum = (s: string): number | null => {
        if (s.trim() === '') return null;
        const n = Number(s);
        return isNaN(n) || n < 0 ? null : n;
      };

      const stopMin = parseOptionalNum(editForm.stoppageMinutes);
      const saved = await saveBreakdownAnalysis({
        id: editingBreakdown.analysis?.id,
        logId: editingBreakdown.log.id,
        machineId: editingBreakdown.log.machineId,
        componentId: editForm.componentId || null,
        affectedComponent: editForm.affectedComponent.trim() || undefined,
        proposedFamily: editingBreakdown.analysis?.proposedFamily || editingBreakdown.effectiveFamily,
        confirmedFamily: editForm.confirmedFamily,
        familyConfirmed: true,
        confirmedRootCause: editForm.confirmedRootCause.trim() || undefined,
        repairType: editForm.repairType,
        isContinuationOfLogId: editForm.isContinuationOfLogId || null,
        stoppageMinutes: stopMin,
        repairMinutes: parseOptionalNum(editForm.repairMinutes),
        waitingPartsMinutes: parseOptionalNum(editForm.waitingPartsMinutes),
        costEur: parseOptionalNum(editForm.costEur),
        notes: editForm.notes.trim() || undefined,
        updatedByWorkerId: currentUser?.id
      });

      // Si el responsable completó los minutos de parada, sincronizar también el campo de parada del registro
      if (stopMin !== null && editingBreakdown.log.stoppageMinutes !== stopMin) {
        try {
          await updateOperationLog(editingBreakdown.log.id, {
            causedStoppage: stopMin > 0 ? 'YES' : editingBreakdown.log.causedStoppage,
            stoppageMinutes: stopMin,
            stoppagePending: false
          });
        } catch {
          // No bloquear si el registro histórico solo se actualiza en tabla de análisis
        }
      }

      setAnalyses(prev => {
        const idx = prev.findIndex(a => a.logId === saved.logId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = saved;
          return copy;
        }
        return [...prev, saved];
      });
      setEditingBreakdown(null);
      showToast('Análisis técnico de avería guardado (texto original preservado).');
    } catch (err: any) {
      showToast(`Error al guardar análisis: ${err.message}`);
    } finally {
      setSavingAnalysis(false);
    }
  };

  const handleCreateActionFromBreakdown = async (item: EnrichedBreakdown) => {
    try {
      const mName = item.machine ? `${item.machine.companyCode ? `[${item.machine.companyCode}] ` : ''}${item.machine.name}` : 'Máquina';
      const created = await saveCorrectiveAction({
        title: `Acción correctiva: ${item.effectiveFamily} en ${item.machine?.companyCode || mName}`,
        machineId: item.log.machineId,
        machineLabel: mName,
        problemDetected: item.log.breakdownCause || `Incidencia en ${item.componentLabel}`,
        relatedLogIds: [item.log.id],
        correctiveMeasure: 'Pendiente definir medida definitiva tras verificación de causa raíz.',
        responsibleWorkerId: item.machine?.responsibleWorkerId || currentUser?.id || null,
        metricType: item.effectiveFamily === 'Sistema hidráulico' || item.effectiveFamily === 'Latiguillos y manguitos'
          ? 'HYDRAULIC_BREAKDOWNS_PER_100H'
          : item.effectiveFamily === 'Mallas y telas de cribado'
          ? 'SCREEN_MESH_PER_100H'
          : 'BREAKDOWNS_PER_100H',
        trackingIndicator: 'Averías por cada 100 horas de funcionamiento',
        targetDescription: 'Reducir reincidencias al menos un 30 % (configurable)',
        targetReductionPct: 30,
        status: 'PENDIENTE',
        evaluationWindowDays: 60
      });
      setCorrectiveActions(prev => [created, ...prev]);
      showToast('Acción correctiva creada en Plan de Mejora Continua.');
    } catch (e: any) {
      showToast(`Error al crear acción: ${e.message}`);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveRecurrenceConfig(recurrenceConfig);
      setShowConfigModal(false);
      showToast('Reglas de detección de recurrencia actualizadas.');
    } catch (err: any) {
      showToast(`Error: ${err.message}`);
    }
  };

  // Dossier completo de una máquina seleccionada
  const dossierMachine = dossierMachineId ? machinesById.get(dossierMachineId) || null : null;
  const dossierData = useMemo(() => {
    if (!dossierMachine) return null;
    const mLogs = allLogs
      .filter(l => l.machineId === dossierMachine.id)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const mBreakdowns = enrichBreakdowns(
      mLogs.filter(l => l.type === 'BREAKDOWN'),
      machinesById,
      analysesByLogId
    ).reverse();
    const mInspections = executions.filter(e => e.machineId === dossierMachine.id);
    const mActions = correctiveActions.filter(a => a.machineId === dossierMachine.id || (a.machineIds || []).includes(dossierMachine.id));
    const mComponents = components.filter(c => c.machineId === dossierMachine.id);
    return { mLogs, mBreakdowns, mInspections, mActions, mComponents };
  }, [dossierMachine, allLogs, machinesById, analysesByLogId, executions, correctiveActions, components]);

  // Posibles registros anteriores del mismo equipo para vincular como continuación
  const candidateParentLogs = useMemo(() => {
    if (!editingBreakdown) return [];
    const targetTime = new Date(editingBreakdown.log.date).getTime();
    return allLogs
      .filter(l =>
        l.type === 'BREAKDOWN' &&
        l.machineId === editingBreakdown.log.machineId &&
        l.id !== editingBreakdown.log.id &&
        Math.abs(targetTime - new Date(l.date).getTime()) <= 15 * 86400000
      )
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 10);
  }, [editingBreakdown, allLogs]);

  return (
    <div className="space-y-5 pb-20">
      {/* Cabecera */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors">
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="text-lg font-bold text-slate-900 leading-tight">Fiabilidad y Mantenimiento</h2>
            <p className="text-xs text-slate-500">
              Priorización de equipos críticos · Análisis Pareto · Recurrencias y paradas
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onNavigateModule && (
            <div className="hidden md:flex items-center gap-1.5 mr-2">
              <button onClick={() => onNavigateModule('INSPECTIONS')} className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                Inspecciones
              </button>
              <button onClick={() => onNavigateModule('IMPROVEMENT')} className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                Plan Mejora
              </button>
              <button onClick={() => onNavigateModule('FLUIDS')} className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                Fluidos
              </button>
              <button onClick={() => onNavigateModule('QUALITY')} className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                Calidad Datos
              </button>
            </div>
          )}
          <button
            onClick={() => setShowConfigModal(true)}
            className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Settings size={14} /> Reglas
          </button>
          <button
            onClick={loadData}
            disabled={loading}
            className="p-2 rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
            title="Actualizar datos"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {feedback && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold px-4 py-3 rounded-xl flex items-center gap-2">
          <CheckCircle2 size={16} /> {feedback}
        </div>
      )}

      {schemaNotice && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 text-xs px-4 py-3 rounded-xl flex items-start gap-2.5">
          <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
          <span>{schemaNotice}</span>
        </div>
      )}

      {/* Barra de filtros */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'MONTH', label: 'Mes' },
                { id: 'QUARTER', label: 'Trimestre' },
                { id: 'SEMESTER', label: 'Semestre' },
                { id: 'YEAR', label: 'Año' },
                { id: 'CUSTOM', label: 'Personalizado' }
              ] as { id: PeriodPreset; label: string }[]
            ).map(p => (
              <button
                key={p.id}
                onClick={() => setPeriodPreset(p.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  periodPreset === p.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {toDateInput(start)} → {toDateInput(end)}
          </span>
        </div>

        {periodPreset === 'CUSTOM' && (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Desde</label>
              <input type="date" value={customStart} onChange={e => setCustomStart(e.target.value)} className="w-full p-2 text-xs border border-slate-300 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Hasta</label>
              <input type="date" value={customEnd} onChange={e => setCustomEnd(e.target.value)} className="w-full p-2 text-xs border border-slate-300 rounded-lg font-mono" />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <select
            value={selectedCenterId}
            onChange={e => {
              setSelectedCenterId(e.target.value);
              setSelectedSubCenterId('');
              setSelectedMachineId('');
            }}
            className="p-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800"
          >
            <option value="">Todos los centros</option>
            {centers.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            value={selectedSubCenterId}
            onChange={e => {
              setSelectedSubCenterId(e.target.value);
              setSelectedMachineId('');
            }}
            className="p-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800"
          >
            <option value="">Todos los subcentros</option>
            {availableSubCenters.map(sc => (
              <option key={sc.id} value={sc.id}>{sc.name}</option>
            ))}
          </select>

          <select
            value={selectedMachineId}
            onChange={e => setSelectedMachineId(e.target.value)}
            className="p-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800"
          >
            <option value="">Todas las máquinas</option>
            {machines
              .filter(m => (!selectedCenterId || m.costCenterId === selectedCenterId) && (!selectedSubCenterId || m.subCenterId === selectedSubCenterId))
              .sort((a, b) => (a.companyCode || a.name).localeCompare(b.companyCode || b.name))
              .map(m => (
                <option key={m.id} value={m.id}>
                  {m.companyCode ? `[${m.companyCode}] ` : ''}{m.name}
                </option>
              ))}
          </select>

          <select
            value={selectedFamily}
            onChange={e => setSelectedFamily(e.target.value)}
            className="p-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800"
          >
            <option value="">Todas las familias de avería</option>
            {BREAKDOWN_FAMILIES.map(f => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Navegación interna de pestañas */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
        {(
          [
            { id: 'OVERVIEW', label: 'Resumen y Pareto' },
            { id: 'RANKING', label: `Ranking Equipos (${machineRanking.length})` },
            { id: 'BREAKDOWNS', label: `Averías y Causas (${enrichedPeriodBreakdowns.length})` },
            { id: 'RECURRENCE', label: `Alertas Recurrencia (${recurrenceAlerts.length})` }
          ] as { id: TabView; label: string }[]
        ).map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-24 flex flex-col items-center justify-center text-slate-400">
          <Loader2 className="animate-spin text-red-600 mb-3" size={36} />
          <p className="text-xs font-semibold">Analizando registros de mantenimiento y fiabilidad...</p>
        </div>
      ) : (
        <>
          {/* 3.1 TARJETAS DE INDICADORES GENERALES */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500 font-medium">Averías periodo</p>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">{kpis.breakdownsCount}</p>
              <div className="flex items-center gap-1 text-[11px] mt-1 font-medium">
                {kpis.breakdownsDiff > 0 ? (
                  <span className="text-red-600 flex items-center gap-0.5"><TrendingUp size={12} /> +{kpis.breakdownsDiff} vs ant. ({kpis.prevBreakdownsCount})</span>
                ) : kpis.breakdownsDiff < 0 ? (
                  <span className="text-emerald-700 flex items-center gap-0.5"><TrendingDown size={12} /> {kpis.breakdownsDiff} vs ant. ({kpis.prevBreakdownsCount})</span>
                ) : (
                  <span className="text-slate-500 flex items-center gap-0.5"><Minus size={12} /> Igual ({kpis.prevBreakdownsCount})</span>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500 font-medium">Alertas recurrentes</p>
              <p className={`text-2xl font-bold font-mono tabular-nums mt-1 ${kpis.recurrentAlertsCount > 0 ? 'text-red-600' : 'text-slate-900'}`}>
                {kpis.recurrentAlertsCount}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                {kpis.provisionalCount} provisionales abiertas
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500 font-medium">Máquinas afectadas</p>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">{kpis.affectedMachines}</p>
              <p className="text-[11px] text-slate-500 mt-1">
                de {filteredMachines.filter(m => m.activo !== false).length} activas filtradas
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500 font-medium">Preventivos hechos</p>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">{kpis.scheduledDone}</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Periodo anterior: {kpis.prevScheduledDone}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500 font-medium">Parada por avería</p>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {kpis.totalStoppageHours !== null ? `${kpis.totalStoppageHours} h` : 'Sin dato'}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                {kpis.knownStoppagesCount} con dato · {kpis.unknownStoppageCount} sin dato
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500 font-medium">Fluidos repuestos</p>
              <div className="mt-1 space-y-0.5 text-xs font-mono tabular-nums text-slate-800">
                <div className="flex justify-between"><span className="text-slate-500 font-sans">Hidráulico</span><strong>{kpis.hydraulicL} L</strong></div>
                <div className="flex justify-between"><span className="text-slate-500 font-sans">Motor</span><strong>{kpis.motorL} L</strong></div>
                <div className="flex justify-between"><span className="text-slate-500 font-sans">Refrigerante</span><strong>{kpis.coolantL} L</strong></div>
              </div>
            </div>
          </div>

          {/* PESTAÑA 1: RESUMEN Y PARETO */}
          {activeTab === 'OVERVIEW' && (
            <div className="space-y-5">
              {/* Panel de atención inmediata (toma de decisiones) */}
              {recurrenceAlerts.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Equipos que requieren atención prioritaria</h3>
                      <p className="text-xs text-slate-500">Coincidencias automáticas de recurrencia y reparaciones provisionales pendientes</p>
                    </div>
                    <button onClick={() => setActiveTab('RECURRENCE')} className="text-xs font-semibold text-red-600 hover:text-red-700 whitespace-nowrap">
                      Ver todas ({recurrenceAlerts.length})
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {recurrenceAlerts.slice(0, 5).map(al => (
                      <div key={al.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className={`font-bold ${al.severity === 'HIGH' ? 'text-red-700' : 'text-amber-700'}`}>
                              {al.severity === 'HIGH' ? 'Prioridad Alta' : 'Seguimiento'}
                            </span>
                            <span className="text-slate-300">·</span>
                            <button
                              onClick={() => setDossierMachineId(al.machineId)}
                              className="font-bold text-slate-900 hover:underline text-left"
                            >
                              {al.machineName}
                            </button>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-600">{al.family}</span>
                          </div>
                          <p className="text-xs text-slate-600">{al.summary}</p>
                        </div>
                        <button
                          onClick={() => setDossierMachineId(al.machineId)}
                          className="text-xs font-semibold text-slate-700 hover:text-slate-900 border border-slate-200 rounded-lg px-3 py-1.5 flex items-center gap-1 self-start sm:self-center whitespace-nowrap"
                        >
                          Abrir ficha <ChevronRight size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Gráficos Pareto */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <ParetoChart
                  title="Pareto de averías por máquina"
                  subtitle="Concentración de incidencias por equipo (haz clic en una barra para abrir su historial)"
                  items={machinePareto}
                  barColor="#dc2626"
                  onSelectBar={item => setDossierMachineId(item.key)}
                />
                <ParetoChart
                  title="Pareto de familias de avería"
                  subtitle="Clasificación automática propuesta y validaciones confirmadas (sin alterar textos originales)"
                  items={familyPareto}
                  barColor="#1e293b"
                  onSelectBar={item => {
                    setSelectedFamily(prev => (prev === item.key ? '' : item.key));
                  }}
                />
              </div>
            </div>
          )}

          {/* PESTAÑA 2: RANKING CONFIGURABLE DE MAQUINARIA PROBLEMÁTICA */}
          {activeTab === 'RANKING' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Ranking de maquinaria problemática</h3>
                  <p className="text-xs text-slate-500">Haz clic en cualquier máquina para consultar su expediente completo</p>
                </div>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'COUNT', label: 'Nº Averías' },
                      { id: 'STOPPAGE', label: 'Horas parada' },
                      { id: 'FREQ_100H', label: 'Frecuencia /100h' },
                      { id: 'RECURRENCE', label: 'Recurrencia' },
                      { id: 'FLUIDS', label: 'Fluidos (L)' }
                    ] as { id: RankingMetric; label: string }[]
                  ).map(opt => (
                    <button
                      key={opt.id}
                      onClick={() => setRankingMetric(opt.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                        rankingMetric === opt.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-2.5 px-2">#</th>
                      <th className="py-2.5 px-2">Máquina / Centro</th>
                      <th className="py-2.5 px-2 text-right">Averías</th>
                      <th className="py-2.5 px-2 text-right">Parada (h)</th>
                      <th className="py-2.5 px-2 text-right">Av / 100h</th>
                      <th className="py-2.5 px-2 text-right">Recurrencias</th>
                      <th className="py-2.5 px-2 text-right">Fluidos (L)</th>
                      <th className="py-2.5 px-2">Familia principal</th>
                      <th className="py-2.5 px-2 text-right">Expediente</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {machineRanking.map((row, idx) => (
                      <tr
                        key={row.machine.id}
                        onClick={() => setDossierMachineId(row.machine.id)}
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-2 font-mono text-slate-400">{idx + 1}</td>
                        <td className="py-3 px-2">
                          <div className="font-bold text-slate-900">
                            {row.machine.companyCode ? `[${row.machine.companyCode}] ` : ''}{row.machine.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {row.centerName}
                            {row.pendingActions > 0 ? ` · ${row.pendingActions} acción(es) abiertas` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-2 text-right font-mono font-bold tabular-nums text-slate-900">{row.breakdownsCount}</td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-700">
                          {row.stoppageHours !== null ? `${row.stoppageHours}h` : <span className="text-slate-400">N/D</span>}
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-700">
                          {row.freqPer100h !== null ? row.freqPer100h : <span className="text-slate-400" title="Contador no fiable o exposición insuficiente">—</span>}
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums">
                          <span className={row.recurrenceCount > 0 ? 'font-bold text-red-600' : 'text-slate-400'}>
                            {row.recurrenceCount}
                          </span>
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-700">
                          {row.fluidsTotal > 0 ? `${row.fluidsTotal} L` : '0'}
                        </td>
                        <td className="py-3 px-2 text-slate-600">{row.topFamily}</td>
                        <td className="py-3 px-2 text-right">
                          <span className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-0.5">
                            Ver <ChevronRight size={14} />
                          </span>
                        </td>
                      </tr>
                    ))}
                    {machineRanking.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-slate-400">Sin incidencias ni reposiciones en el periodo filtrado.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* PESTAÑA 3: LISTADO Y VALIDACIÓN DE AVERÍAS (RESPONSABLE MANTENIMIENTO) */}
          {activeTab === 'BREAKDOWNS' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Clasificación y análisis técnico de averías</h3>
                <p className="text-xs text-slate-500">
                  La familia automática es una propuesta editable. Los textos originales de causa y solución nunca se modifican.
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-2.5 px-2">Fecha</th>
                      <th className="py-2.5 px-2">Máquina</th>
                      <th className="py-2.5 px-2">Texto original (Causa / Solución)</th>
                      <th className="py-2.5 px-2">Familia y estado</th>
                      <th className="py-2.5 px-2 text-right">Parada</th>
                      <th className="py-2.5 px-2 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[...enrichedPeriodBreakdowns].reverse().slice(0, 120).map(item => (
                      <tr key={item.log.id} className="hover:bg-slate-50 align-top">
                        <td className="py-3 px-2 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {new Date(item.log.date).toLocaleDateString('es-ES')}
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap">
                          <button
                            onClick={() => setDossierMachineId(item.log.machineId)}
                            className="font-bold text-slate-900 hover:underline text-left"
                          >
                            {item.machine?.companyCode ? `[${item.machine.companyCode}] ` : ''}{item.machine?.name || 'Desconocida'}
                          </button>
                          <div className="text-[11px] text-slate-500">{item.componentLabel}</div>
                        </td>
                        <td className="py-3 px-2 max-w-md">
                          <p className="text-slate-800 font-medium">{item.log.breakdownCause || 'Sin causa registrada'}</p>
                          {item.log.breakdownSolution && (
                            <p className="text-slate-500 mt-0.5 text-[11px]">Sol.: {item.log.breakdownSolution}</p>
                          )}
                          {item.analysis?.confirmedRootCause && (
                            <p className="text-emerald-800 mt-1 text-[11px] font-medium">
                              Causa raíz confirmada: {item.analysis.confirmedRootCause}
                            </p>
                          )}
                          {item.isContinuation && (
                            <p className="text-indigo-700 mt-0.5 text-[11px] font-semibold">
                              Vinculada como continuación de misma reparación (no duplica fallo)
                            </p>
                          )}
                          {!item.isContinuation && item.likelySameRepairContinuation && (
                            <p className="text-amber-700 mt-0.5 text-[11px]">
                              Posible continuación de reparación previa — revisar en Completar
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap">
                          <div className="font-semibold text-slate-800">{item.effectiveFamily}</div>
                          <div className="text-[11px] text-slate-500">
                            {item.isFamilyConfirmed ? (
                              <span className="text-emerald-700 font-medium">Confirmada</span>
                            ) : (
                              <span className="text-amber-700">Propuesta auto.</span>
                            )}
                            {' · '}
                            <span className={item.repairType === 'PROVISIONAL' ? 'text-red-600 font-semibold' : ''}>
                              {item.repairType === 'PROVISIONAL' ? 'Provisional' : item.repairType === 'DEFINITIVA' ? 'Definitiva' : 'Rep. pendiente'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {item.effectiveStoppageMinutes !== null ? (
                            <span className="font-semibold text-slate-900">{item.effectiveStoppageMinutes} min</span>
                          ) : item.log.causedStoppage === 'NO' ? (
                            <span className="text-slate-500">Sin parada</span>
                          ) : (
                            <span className="text-slate-400">Pendiente / N/D</span>
                          )}
                        </td>
                        <td className="py-3 px-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {!item.isFamilyConfirmed && (
                              <button
                                onClick={() => handleConfirmQuickFamily(item)}
                                className="px-2 py-1 text-[11px] font-semibold text-emerald-700 border border-emerald-200 rounded-md hover:bg-emerald-50"
                                title="Confirmar familia propuesta"
                              >
                                Confirmar
                              </button>
                            )}
                            <button
                              onClick={() => openBreakdownEditor(item)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100 inline-flex items-center gap-1"
                            >
                              <Edit2 size={12} /> Completar
                            </button>
                            <button
                              onClick={() => handleCreateActionFromBreakdown(item)}
                              className="p-1 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md"
                              title="Crear acción correctiva en Plan de Mejora"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {enrichedPeriodBreakdowns.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400">Sin averías en el periodo filtrado.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* PESTAÑA 4: DETECCIÓN DE AVERÍAS RECURRENTES */}
          {activeTab === 'RECURRENCE' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Detección automática de averías recurrentes</h3>
                  <p className="text-xs text-slate-500">
                    Reglas activas: ≥{recurrenceConfig.shortWindowCount} en {recurrenceConfig.shortWindowDays} días · ≥{recurrenceConfig.longWindowCount} en {recurrenceConfig.longWindowDays} días · Reincidencia post-correctiva · Provisionales abiertas.
                  </p>
                </div>
                <button
                  onClick={() => setShowConfigModal(true)}
                  className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
                >
                  Configurar umbrales
                </button>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-600">
                Las coincidencias automáticas son alertas de apoyo para investigación técnica y <strong>no constituyen causa raíz confirmada</strong>. Las entradas marcadas como continuación de una misma reparación no se contabilizan como nuevas averías.
              </div>

              <div className="divide-y divide-slate-100">
                {recurrenceAlerts.map(al => (
                  <div key={al.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`font-bold ${al.severity === 'HIGH' ? 'text-red-700' : 'text-amber-700'}`}>
                          {al.type === 'SHORT_WINDOW'
                            ? `Recurrencia ${al.windowDays}d`
                            : al.type === 'LONG_WINDOW'
                            ? `Recurrencia ${al.windowDays}d`
                            : al.type === 'POST_CORRECTIVE'
                            ? 'Reincidencia post-acción'
                            : 'Reparación provisional'}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-bold text-slate-900">{al.machineName}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-600">{al.family}</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono text-slate-500">{al.latestDate.toLocaleDateString('es-ES')}</span>
                      </div>
                      <p className="text-xs text-slate-700">{al.summary}</p>
                      <p className="text-[11px] text-slate-500">
                        {al.isConfirmedRootCause ? 'Existe causa raíz confirmada en al menos un registro.' : 'Causa raíz pendiente de confirmación técnica.'}
                      </p>
                    </div>
                    <button
                      onClick={() => setDossierMachineId(al.machineId)}
                      className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 whitespace-nowrap self-start sm:self-center"
                    >
                      Inspeccionar historial
                    </button>
                  </div>
                ))}
                {recurrenceAlerts.length === 0 && (
                  <p className="py-10 text-center text-xs text-slate-400">No se han detectado alertas de recurrencia con los filtros actuales.</p>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* MODAL EXPEDIENTE / DOSSIER DE MÁQUINA (SECCIÓN 3.2) */}
      {dossierMachine && dossierData && (
        <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
              <div>
                <h3 className="text-base font-bold">
                  {dossierMachine.companyCode ? `[${dossierMachine.companyCode}] ` : ''}{dossierMachine.name}
                </h3>
                <p className="text-xs text-slate-300">
                  {centersById.get(dossierMachine.costCenterId)?.name || 'Sin centro'} · Contador actual: {dossierMachine.currentHours} {dossierMachine.counterUnit === 'KM' ? 'km' : 'h'}
                </p>
              </div>
              <button onClick={() => setDossierMachineId(null)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X size={20} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-6">
              {/* Componentes individualizados (p.ej. Cinta nº 5 alimentación HP100) */}
              {dossierData.mComponents.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-2">Componentes individualizados vinculados</h4>
                  <div className="flex flex-wrap gap-2">
                    {dossierData.mComponents.map(c => (
                      <div key={c.id} className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                        <span className="font-semibold text-slate-900">{c.name}</span>
                        {c.description && <span className="text-slate-500"> · {c.description}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Mantenimientos programados actuales */}
              <div>
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-2">Mantenimientos programados ({dossierMachine.maintenanceDefs.length})</h4>
                {dossierMachine.maintenanceDefs.length === 0 ? (
                  <p className="text-xs text-slate-400">Sin mantenimientos programados definidos en ficha.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {dossierMachine.maintenanceDefs.map(def => (
                      <div key={def.id || def.name} className="p-3 border border-slate-200 rounded-lg text-xs">
                        <div className="font-bold text-slate-900">{def.name}</div>
                        <div className="text-slate-600 mt-0.5 font-mono tabular-nums">
                          {def.maintenanceType === 'HOURS'
                            ? `Cada ${def.intervalHours || 0}h · Restantes: ${def.remainingHours ?? 'N/D'}h`
                            : `Cada ${def.intervalMonths || 0} meses · Próx: ${def.nextDate ? new Date(def.nextDate).toLocaleDateString('es-ES') : 'N/D'}`}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Acciones correctivas pendientes */}
              <div>
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-2">Acciones correctivas ({dossierData.mActions.length})</h4>
                {dossierData.mActions.length === 0 ? (
                  <p className="text-xs text-slate-400">Sin acciones correctivas registradas para este equipo.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {dossierData.mActions.map(a => (
                      <div key={a.id} className="p-3 text-xs flex justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">{a.title}</div>
                          <div className="text-slate-600">{a.correctiveMeasure}</div>
                        </div>
                        <span className="font-semibold text-slate-700 whitespace-nowrap">{a.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Inspecciones específicas */}
              <div>
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                  <ClipboardCheck size={14} className="text-slate-600" /> Inspecciones de fiabilidad ({dossierData.mInspections.length})
                </h4>
                {dossierData.mInspections.length === 0 ? (
                  <p className="text-xs text-slate-400">Aún no hay inspecciones de fiabilidad registradas para este equipo.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {dossierData.mInspections.slice(0, 6).map(ex => (
                      <div key={ex.id} className="p-3 text-xs flex justify-between">
                        <div>
                          <span className="font-mono font-semibold text-slate-800">{ex.date}</span>
                          <span className="text-slate-500"> · {workersById.get(ex.workerId)?.name || 'Operario'}</span>
                        </div>
                        <span className={ex.anomaliesCount > 0 ? 'font-bold text-red-600' : 'text-emerald-700 font-semibold'}>
                          {ex.anomaliesCount} anomalía(s) · {ex.completedCount}/{ex.totalItems} comp.
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Historial de averías y reparaciones */}
              <div>
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-2">Historial de averías y reparaciones ({dossierData.mBreakdowns.length})</h4>
                {dossierData.mBreakdowns.length === 0 ? (
                  <p className="text-xs text-slate-400">Sin averías en el periodo cargado.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {dossierData.mBreakdowns.slice(0, 30).map(b => (
                      <div key={b.log.id} className="p-3 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="text-slate-500 font-mono">
                            {new Date(b.log.date).toLocaleDateString('es-ES')} · {b.log.hoursAtExecution} {dossierMachine.counterUnit === 'KM' ? 'km' : 'h'} · {b.effectiveFamily} · {providersById.get(b.log.repairerId || '')?.name || 'Sin reparador'}
                          </div>
                          <div className="font-semibold text-slate-900">{b.log.breakdownCause}</div>
                          {b.log.breakdownSolution && <div className="text-slate-600">Sol.: {b.log.breakdownSolution}</div>}
                        </div>
                        <button
                          onClick={() => openBreakdownEditor(b)}
                          className="px-2.5 py-1 text-[11px] font-semibold border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 whitespace-nowrap self-start"
                        >
                          Completar análisis
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ENRIQUECIMIENTO TÉCNICO DE AVERÍA (SECCIÓN 4) */}
      {editingBreakdown && (
        <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-3 sm:p-6">
          <form onSubmit={handleSaveBreakdownAnalysis} className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
              <div>
                <h3 className="text-sm font-bold">Análisis técnico de avería (Responsable)</h3>
                <p className="text-xs text-slate-300">
                  {editingBreakdown.machine?.companyCode ? `[${editingBreakdown.machine.companyCode}] ` : ''}{editingBreakdown.machine?.name} · {new Date(editingBreakdown.log.date).toLocaleDateString('es-ES')}
                </p>
              </div>
              <button type="button" onClick={() => setEditingBreakdown(null)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                <p className="font-semibold text-slate-500">Registro original del operario (solo lectura, no se modifica):</p>
                <p className="text-slate-900"><strong>Causa:</strong> {editingBreakdown.log.breakdownCause || '—'}</p>
                <p className="text-slate-700"><strong>Solución:</strong> {editingBreakdown.log.breakdownSolution || '—'}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Familia de avería (confirmar o corregir)</label>
                  <select
                    value={editForm.confirmedFamily}
                    onChange={e => setEditForm({ ...editForm, confirmedFamily: e.target.value as BreakdownFamily })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg bg-white"
                  >
                    {BREAKDOWN_FAMILIES.map(f => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Componente afectado</label>
                  <input
                    type="text"
                    value={editForm.affectedComponent}
                    onChange={e => setEditForm({ ...editForm, affectedComponent: e.target.value })}
                    placeholder="Ej. Cinta nº 5 alimentación HP100, Latiguillo botella..."
                    className="w-full p-2.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {components.filter(c => c.machineId === editingBreakdown.log.machineId).length > 0 && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Vincular a subcomponente de la instalación</label>
                  <select
                    value={editForm.componentId}
                    onChange={e => {
                      const comp = components.find(c => c.id === e.target.value);
                      setEditForm({
                        ...editForm,
                        componentId: e.target.value,
                        affectedComponent: comp ? comp.name : editForm.affectedComponent
                      });
                    }}
                    className="w-full p-2.5 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">-- Ninguno específico --</option>
                    {components
                      .filter(c => c.machineId === editingBreakdown.log.machineId)
                      .map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Causa raíz confirmada</label>
                <textarea
                  rows={2}
                  value={editForm.confirmedRootCause}
                  onChange={e => setEditForm({ ...editForm, confirmedRootCause: e.target.value })}
                  placeholder="Dejar en blanco si la causa raíz todavía no se ha confirmado técnicamente..."
                  className="w-full p-2.5 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Estado de la reparación</label>
                  <select
                    value={editForm.repairType}
                    onChange={e => setEditForm({ ...editForm, repairType: e.target.value as RepairType })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="PENDIENTE">Pendiente clasificar</option>
                    <option value="PROVISIONAL">Reparación provisional (pendiente definitiva)</option>
                    <option value="DEFINITIVA">Reparación definitiva</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">¿Es continuación de una avería anterior?</label>
                  <select
                    value={editForm.isContinuationOfLogId}
                    onChange={e => setEditForm({ ...editForm, isContinuationOfLogId: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">No — es un evento nuevo</option>
                    {candidateParentLogs.map(pl => (
                      <option key={pl.id} value={pl.id}>
                        Continuación de {new Date(pl.date).toLocaleDateString('es-ES')}: {(pl.breakdownCause || '').slice(0, 40)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Parada (min)</label>
                  <input
                    type="number"
                    min={0}
                    placeholder="Vacío = N/D"
                    value={editForm.stoppageMinutes}
                    onChange={e => setEditForm({ ...editForm, stoppageMinutes: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Reparación (min)</label>
                  <input
                    type="number"
                    min={0}
                    placeholder="Vacío = N/D"
                    value={editForm.repairMinutes}
                    onChange={e => setEditForm({ ...editForm, repairMinutes: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Espera rep. (min)</label>
                  <input
                    type="number"
                    min={0}
                    placeholder="Vacío = N/D"
                    value={editForm.waitingPartsMinutes}
                    onChange={e => setEditForm({ ...editForm, waitingPartsMinutes: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Coste (€)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="Vacío = N/D"
                    value={editForm.costEur}
                    onChange={e => setEditForm({ ...editForm, costEur: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Los campos dejados vacíos se guardan como desconocidos (NULL) y nunca se computan como cero.
              </p>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notas técnicas / seguimiento</label>
                <textarea
                  rows={2}
                  value={editForm.notes}
                  onChange={e => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button type="button" onClick={() => setEditingBreakdown(null)} className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg text-slate-700 bg-white">
                Cancelar
              </button>
              <button type="submit" disabled={savingAnalysis} className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-black flex items-center gap-1.5 disabled:opacity-50">
                {savingAnalysis ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Guardar análisis
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL CONFIGURACIÓN DE RECURRENCIAS */}
      {showConfigModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveConfig} className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Umbrales de detección de recurrencia</h3>
              <button type="button" onClick={() => setShowConfigModal(false)} className="p-1 text-slate-500 hover:text-slate-800">
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Ventana corta (días)</label>
                  <input
                    type="number"
                    min={7}
                    value={recurrenceConfig.shortWindowDays}
                    onChange={e => setRecurrenceConfig({ ...recurrenceConfig, shortWindowDays: Number(e.target.value) })}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mín. averías similares</label>
                  <input
                    type="number"
                    min={2}
                    value={recurrenceConfig.shortWindowCount}
                    onChange={e => setRecurrenceConfig({ ...recurrenceConfig, shortWindowCount: Number(e.target.value) })}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Ventana larga (días)</label>
                  <input
                    type="number"
                    min={30}
                    value={recurrenceConfig.longWindowDays}
                    onChange={e => setRecurrenceConfig({ ...recurrenceConfig, longWindowDays: Number(e.target.value) })}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mín. averías similares</label>
                  <input
                    type="number"
                    min={2}
                    value={recurrenceConfig.longWindowCount}
                    onChange={e => setRecurrenceConfig({ ...recurrenceConfig, longWindowCount: Number(e.target.value) })}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={recurrenceConfig.alertPostCorrective}
                  onChange={e => setRecurrenceConfig({ ...recurrenceConfig, alertPostCorrective: e.target.checked })}
                />
                <span>Alertar reincidencia tras una acción correctiva implantada</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={recurrenceConfig.alertProvisionalPending}
                  onChange={e => setRecurrenceConfig({ ...recurrenceConfig, alertProvisionalPending: e.target.checked })}
                />
                <span>Alertar reparaciones provisionales pendientes de solución definitiva</span>
              </label>
            </div>
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button type="button" onClick={() => setShowConfigModal(false)} className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white">
                Cancelar
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white">
                Guardar reglas
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
