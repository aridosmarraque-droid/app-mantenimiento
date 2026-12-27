import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  getPerformanceDashboardStats,
  getExtendedProductionAnalytics,
  PerformanceDashboardData,
  ProductionComparison,
  ExtendedProductionAnalytics
} from '../../services/stats';
import { getAllMachines, getCostCenters, getAllOperationLogsByRange } from '../../services/db';
import { fetchReliabilityBundle, saveProductionDowntime } from '../../services/reliabilityDb';
import { extractProductionDowntimesFromComments, computePareto } from '../../services/reliabilityEngine';
import {
  Machine,
  OperationLog,
  ProductionDowntimeCause,
  ProductionDowntimeRecord,
  PRODUCTION_DOWNTIME_CAUSES
} from '../../types';
import { ParetoChart, SimpleEvolutionChart } from './ReliabilityCharts';
import {
  ArrowLeft,
  RefreshCw,
  TrendingUp,
  TrendingDown,
  Calendar,
  Activity,
  Target,
  BarChart3,
  Loader2,
  Minus,
  CheckCircle2,
  XCircle,
  Edit3,
  AlertTriangle,
  Fuel,
  Truck,
  Factory,
  Link2,
  Info,
  Save,
  X
} from 'lucide-react';

interface Props {
  onBack: () => void;
}

export interface ProductionDashboardViewProps {
  stats: PerformanceDashboardData;
  selectedDate: string;
  isSnapshot?: boolean;
}

/**
 * Vista compacta reutilizada por los informes PDF automáticos (cpReportEmails.tsx).
 * Se conserva intacta la firma y el diseño visual de las 4 tarjetas principales.
 */
export const ProductionDashboardView: React.FC<ProductionDashboardViewProps> = ({
  stats,
  selectedDate,
  isSnapshot = false
}) => {
  const formattedDisplayDate = (() => {
    const parts = selectedDate.split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return selectedDate;
  })();

  return (
    <div className="space-y-4">
      {isSnapshot && (
        <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="text-amber-600" size={24} />
            <div>
              <h2 className="font-bold text-lg text-slate-800 leading-tight">Rendimiento de Plantas</h2>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                ARIDOS MARRAQUE • Cantera Pura
              </p>
            </div>
          </div>
          <div className="text-right">
            <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">
              Fecha de análisis
            </span>
            <span className="font-bold text-sm text-slate-700">{formattedDisplayDate}</span>
          </div>
        </div>
      )}

      <div
        className={`grid grid-cols-1 ${
          isSnapshot ? 'gap-4' : 'md:grid-cols-2 gap-4 animate-in fade-in slide-in-from-bottom-4 duration-500'
        }`}
      >
        <PerformanceCard
          title="Rendimiento Hoy"
          data={stats.daily}
          color="bg-amber-500"
          info={`Comparado con ayer (${stats.daily.previous.efficiency}%)`}
          isSnapshot={isSnapshot}
        />

        <PerformanceCard
          title="Rendimiento Semanal"
          data={stats.weekly}
          color="bg-blue-600"
          info={`Semana actual vs anterior (${stats.weekly.previous.efficiency}%)`}
          isSnapshot={isSnapshot}
        />

        <PerformanceCard
          title="Rendimiento Mensual"
          data={stats.monthly}
          color="bg-indigo-600"
          info={`Mes actual vs anterior (${stats.monthly.previous.efficiency}%)`}
          isSnapshot={isSnapshot}
        />

        <PerformanceCard
          title="Rendimiento Anual"
          data={stats.yearly}
          color="bg-slate-800"
          info={`Año actual vs anterior (${stats.yearly.previous.efficiency}%)`}
          isSnapshot={isSnapshot}
        />
      </div>

      {isSnapshot && (
        <div className="bg-amber-50 p-4 rounded-xl border border-amber-100 mt-2">
          <p className="text-[10px] text-amber-800 leading-relaxed italic">
            * El rendimiento se calcula dividiendo las horas reales de Molinos / Planta entre las Horas Planificadas en
            el calendario de producción para Cantera Pura.
          </p>
        </div>
      )}
    </div>
  );
};

const CAUSE_LABEL_MAP = new Map<ProductionDowntimeCause, string>(
  PRODUCTION_DOWNTIME_CAUSES.map(c => [c.code, c.label])
);

const CAUSE_GROUP_MAP = new Map<ProductionDowntimeCause, string>(
  PRODUCTION_DOWNTIME_CAUSES.map(c => [c.code, c.group])
);

const formatMinutes = (mins: number | null): string => {
  if (mins == null) return 'Sin especificar';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} min`;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
};

export const ProductionDashboard: React.FC<Props> = ({ onBack }) => {
  const [stats, setStats] = useState<PerformanceDashboardData | null>(null);
  const [extended, setExtended] = useState<ExtendedProductionAnalytics | null>(null);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [costCentersMap, setCostCentersMap] = useState<Map<string, string>>(new Map());
  const [breakdowns, setBreakdowns] = useState<OperationLog[]>([]);
  const [savedDowntimes, setSavedDowntimes] = useState<ProductionDowntimeRecord[]>([]);
  const [schemaNotice, setSchemaNotice] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [activePlantTab, setActivePlantTab] = useState<'CP' | 'CR'>('CP');
  const [validationFilter, setValidationFilter] = useState<'ALL' | 'PROPOSED' | 'VALIDATED' | 'DISCARDED'>('ALL');
  const [downtimePlantFilter, setDowntimePlantFilter] = useState<'ALL' | 'CP' | 'CR'>('ALL');
  const [causeFilter, setCauseFilter] = useState<ProductionDowntimeCause | 'ALL'>('ALL');

  // Modal de edición/validación de parada
  const [editingDowntime, setEditingDowntime] = useState<ProductionDowntimeRecord | null>(null);
  const [editCause, setEditCause] = useState<ProductionDowntimeCause>('CAUSA_DESCONOCIDA');
  const [editMinutes, setEditMinutes] = useState<string>('');
  const [editLine, setEditLine] = useState<NonNullable<ProductionDowntimeRecord['line']>>('GENERAL');
  const [editStatus, setEditStatus] = useState<'PROPOSED' | 'VALIDATED' | 'DISCARDED'>('VALIDATED');
  const [editLinkedBreakdownId, setEditLinkedBreakdownId] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [savingDowntime, setSavingDowntime] = useState(false);

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const [year, month, day] = selectedDate.split('-').map(Number);
      const dateObj = new Date(year, month - 1, day);
      const yearStart = new Date(year, 0, 1);

      const [baseData, extData, allMachines, centers, yearBreakdowns] = await Promise.all([
        getPerformanceDashboardStats(dateObj),
        getExtendedProductionAnalytics(dateObj),
        getAllMachines(true),
        getCostCenters(),
        getAllOperationLogsByRange(yearStart, dateObj, ['BREAKDOWN'])
      ]);

      const bundle = await fetchReliabilityBundle(allMachines);
      const cMap = new Map<string, string>(centers.map(c => [c.id, c.name]));

      setStats(baseData);
      setExtended(extData);
      setMachines(allMachines);
      setCostCentersMap(cMap);
      setBreakdowns(yearBreakdowns);
      setSavedDowntimes(bundle.downtimeRecords);
      setSchemaNotice(bundle.schemaReady ? null : bundle.schemaMessage || null);
    } catch (e) {
      console.error('Error loading performance stats:', e);
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  // Extraer propuestas de paradas desde comentarios (sin alterar comentarios originales)
  const allDowntimes = useMemo(() => {
    if (!extended) return [];
    return extractProductionDowntimesFromComments(
      extended.cpReportsRange,
      extended.crReportsRange,
      savedDowntimes,
      breakdowns,
      machines,
      costCentersMap
    );
  }, [extended, savedDowntimes, breakdowns, machines, costCentersMap]);

  const activeDowntimes = useMemo(
    () => allDowntimes.filter(d => d.validationStatus !== 'DISCARDED'),
    [allDowntimes]
  );

  // KPIs de pérdidas específicas solicitadas en sección 5
  const specificLosses = useMemo(() => {
    const puraRefuel = activeDowntimes.filter(d => d.plant === 'CP' && d.cause === 'REPOSTAJES');
    const puraRefuelDays = new Set(puraRefuel.map(d => d.date)).size;
    const puraRefuelMins = puraRefuel.reduce((acc, d) => acc + (d.durationMinutes || 0), 0);
    const puraRefuelWithDuration = puraRefuel.filter(d => d.durationMinutes != null).length;

    const feedLack = activeDowntimes.filter(
      d => d.cause === 'FALTA_MAQUINARIA_ALIMENTACION' || d.cause === 'FALTA_MATERIAL'
    );
    const feedLackDays = new Set(feedLack.map(d => d.date)).size;
    const feedLackMins = feedLack.reduce((acc, d) => acc + (d.durationMinutes || 0), 0);

    const linkedToMaintenance = activeDowntimes.filter(d => Boolean(d.linkedMaintenanceLogId)).length;
    const pendingValidation = allDowntimes.filter(d => d.validationStatus === 'PROPOSED').length;

    return {
      puraRefuelDays,
      puraRefuelMins,
      puraRefuelWithDuration,
      puraRefuelTotal: puraRefuel.length,
      feedLackDays,
      feedLackMins,
      feedLackTotal: feedLack.length,
      linkedToMaintenance,
      pendingValidation
    };
  }, [activeDowntimes, allDowntimes]);

  // Pareto de las 14 causas (filtrable por planta)
  const downtimePareto = useMemo(() => {
    const filtered = activeDowntimes.filter(d =>
      downtimePlantFilter === 'ALL' ? true : d.plant === downtimePlantFilter
    );
    const counts = new Map<ProductionDowntimeCause, { count: number; mins: number }>();
    filtered.forEach(d => {
      const prev = counts.get(d.cause) || { count: 0, mins: 0 };
      prev.count += 1;
      prev.mins += d.durationMinutes || 0;
      counts.set(d.cause, prev);
    });

    const items = Array.from(counts.entries()).map(([cause, data]) => ({
      key: cause,
      label: CAUSE_LABEL_MAP.get(cause) || cause,
      count: data.count,
      stoppageHours: Number((data.mins / 60).toFixed(2))
    }));
    return computePareto(items);
  }, [activeDowntimes, downtimePlantFilter]);

  // Agrupación Técnica vs Operativa vs Externa/Demanda
  const causeGroupTotals = useMemo(() => {
    const scoped = activeDowntimes.filter(d =>
      downtimePlantFilter === 'ALL' ? true : d.plant === downtimePlantFilter
    );
    const acc = { TECNICA: 0, OPERATIVA: 0, EXTERNA_DEMANDA: 0, DESCONOCIDA: 0 };
    scoped.forEach(d => {
      const g = (CAUSE_GROUP_MAP.get(d.cause) || 'DESCONOCIDA') as keyof typeof acc;
      acc[g] += 1;
    });
    return acc;
  }, [activeDowntimes, downtimePlantFilter]);

  const filteredDowntimeList = useMemo(() => {
    return allDowntimes.filter(d => {
      if (downtimePlantFilter !== 'ALL' && d.plant !== downtimePlantFilter) return false;
      if (validationFilter !== 'ALL' && d.validationStatus !== validationFilter) return false;
      if (causeFilter !== 'ALL' && d.cause !== causeFilter) return false;
      return true;
    });
  }, [allDowntimes, downtimePlantFilter, validationFilter, causeFilter]);

  const openEditModal = (rec: ProductionDowntimeRecord) => {
    setEditingDowntime(rec);
    setEditCause(rec.cause);
    setEditMinutes(rec.durationMinutes != null ? String(rec.durationMinutes) : '');
    setEditLine(rec.line || 'GENERAL');
    setEditStatus(rec.validationStatus === 'PROPOSED' ? 'VALIDATED' : rec.validationStatus);
    setEditLinkedBreakdownId(rec.linkedMaintenanceLogId || '');
    setEditNotes(rec.notes || '');
  };

  const handleQuickValidation = async (
    rec: ProductionDowntimeRecord,
    newStatus: 'VALIDATED' | 'DISCARDED'
  ) => {
    try {
      const saved = await saveProductionDowntime({
        ...rec,
        validationStatus: newStatus
      });
      setSavedDowntimes(prev => {
        const filtered = prev.filter(
          d =>
            d.id !== saved.id &&
            !(d.plant === saved.plant && d.reportId === saved.reportId && d.cause === saved.cause)
        );
        return [saved, ...filtered];
      });
    } catch (err: any) {
      console.error('Error guardando validación de parada:', err);
    }
  };

  const handleSaveEditModal = async () => {
    if (!editingDowntime) return;
    setSavingDowntime(true);
    try {
      const parsedMinutes = editMinutes.trim() === '' ? null : Number(editMinutes);
      const validMinutes =
        parsedMinutes !== null && !isNaN(parsedMinutes) && parsedMinutes >= 0
          ? Math.round(parsedMinutes)
          : null;

      const saved = await saveProductionDowntime({
        ...editingDowntime,
        cause: editCause,
        durationMinutes: validMinutes,
        line: editLine,
        validationStatus: editStatus,
        linkedMaintenanceLogId: editLinkedBreakdownId || null,
        notes: editNotes.trim() || undefined
      });

      setSavedDowntimes(prev => {
        const filtered = prev.filter(
          d =>
            d.id !== saved.id &&
            !(
              d.plant === editingDowntime.plant &&
              d.reportId === editingDowntime.reportId &&
              d.cause === editingDowntime.cause
            )
        );
        return [saved, ...filtered];
      });
      setEditingDowntime(null);
    } catch (err: any) {
      console.error('Error actualizando parada:', err);
    } finally {
      setSavingDowntime(false);
    }
  };

  // Averías del mismo día para evitar doble conteo al editar
  const sameDayBreakdownsForEdit = useMemo(() => {
    if (!editingDowntime) return [];
    return breakdowns.filter(b => {
      const bDate = new Date(b.date).toISOString().split('T')[0];
      return bDate === editingDowntime.date;
    });
  }, [editingDowntime, breakdowns]);

  return (
    <div className="flex flex-col h-full bg-slate-50 min-h-screen">
      {/* Cabecera fija */}
      <div className="bg-white px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="font-bold text-base sm:text-lg text-slate-900 flex items-center gap-2 leading-tight">
              <BarChart3 className="text-amber-600" size={20} /> Rendimiento de Plantas y Causas de Parada
            </h2>
            <p className="text-xs text-slate-500">
              Cantera Pura y Canto Rodado · Comparativa interanual, evolución 12 meses y pérdidas operativas
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
            <Calendar size={14} className="text-slate-400" />
            <input
              type="date"
              value={selectedDate}
              onChange={e => setSelectedDate(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-700 focus:outline-none"
            />
          </div>
          <button
            onClick={loadStats}
            className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors"
            title="Recalcular indicadores"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-6 max-w-6xl mx-auto w-full space-y-6">
        {schemaNotice && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
            <Info size={16} className="shrink-0 mt-0.5 text-amber-600" />
            <span>{schemaNotice}</span>
          </div>
        )}

        {loading ? (
          <div className="py-28 flex flex-col items-center justify-center text-slate-400">
            <Loader2 className="animate-spin mb-3 text-amber-500" size={40} />
            <p className="font-semibold uppercase tracking-wider text-xs">
              Calculando rendimiento de plantas y extrayendo causas de parada...
            </p>
          </div>
        ) : (
          stats &&
          extended && (
            <>
              {/* 1. Tarjetas históricas principales (Hoy / Semanal / Mensual / Anual) */}
              <ProductionDashboardView stats={stats} selectedDate={selectedDate} />

              {/* 2. Comparativa interanual (YoY) y Planificado vs Real vs Diferencia */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Mismo mes vs año anterior (YoY)
                  </p>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                      {extended.samePeriodLastYear.monthly.current.efficiency.toFixed(1)}%
                    </span>
                    <span
                      className={`text-xs font-bold font-mono tabular-nums ${
                        extended.samePeriodLastYear.monthly.diff >= 0 ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {extended.samePeriodLastYear.monthly.diff > 0 ? '+' : ''}
                      {extended.samePeriodLastYear.monthly.diff} pts vs{' '}
                      {extended.samePeriodLastYear.monthly.previous.efficiency.toFixed(1)}%
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Actual: {extended.samePeriodLastYear.monthly.current.totalActualHours} h /{' '}
                    {extended.samePeriodLastYear.monthly.current.totalPlannedHours} h plan · Año ant.:{' '}
                    {extended.samePeriodLastYear.monthly.previous.totalActualHours} h
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Acumulado año (YTD) vs año anterior
                  </p>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                      {extended.samePeriodLastYear.yearlyYTD.current.efficiency.toFixed(1)}%
                    </span>
                    <span
                      className={`text-xs font-bold font-mono tabular-nums ${
                        extended.samePeriodLastYear.yearlyYTD.diff >= 0 ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {extended.samePeriodLastYear.yearlyYTD.diff > 0 ? '+' : ''}
                      {extended.samePeriodLastYear.yearlyYTD.diff} pts vs{' '}
                      {extended.samePeriodLastYear.yearlyYTD.previous.efficiency.toFixed(1)}%
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Actual: {extended.samePeriodLastYear.yearlyYTD.current.totalActualHours} h · Año ant.:{' '}
                    {extended.samePeriodLastYear.yearlyYTD.previous.totalActualHours} h
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Balance anual Cantera Pura (Real vs Plan)
                  </p>
                  <div className="flex items-baseline justify-between">
                    <span
                      className={`text-2xl font-black font-mono tabular-nums ${
                        extended.cpGapHours >= 0 ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {extended.cpGapHours > 0 ? '+' : ''}
                      {extended.cpGapHours} h
                    </span>
                    <span className="text-xs font-mono text-slate-600">
                      Machacadora: {extended.cpCrusherTotalHours} h
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Molinos real: <strong className="text-slate-700">{extended.cpMillsTotalHours} h</strong> · Planificado:{' '}
                    <strong className="text-slate-700">{extended.cpPlannedTotalHours} h</strong>
                  </p>
                </div>
              </div>

              {/* 3. Selector por Planta: Cantera Pura vs Canto Rodado */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
                  <div className="flex items-center gap-2">
                    <Factory size={16} className="text-slate-600" />
                    <h3 className="text-sm font-bold text-slate-900">Análisis por Planta y Evolución 12 Meses</h3>
                  </div>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
                    <button
                      onClick={() => setActivePlantTab('CP')}
                      className={`px-3 py-1.5 rounded-md transition-colors ${
                        activePlantTab === 'CP'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Cantera Pura ({extended.cpReportsRange.length} partes YTD)
                    </button>
                    <button
                      onClick={() => setActivePlantTab('CR')}
                      className={`px-3 py-1.5 rounded-md transition-colors ${
                        activePlantTab === 'CR'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Canto Rodado ({extended.crSummary.totalReports} partes YTD)
                    </button>
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-5">
                  {activePlantTab === 'CP' ? (
                    <>
                      <SimpleEvolutionChart
                        points={extended.monthlyEvolution.map(m => ({
                          label: m.label,
                          primary: m.actualHours,
                          secondary: m.plannedHours
                        }))}
                        primaryLabel="Molinos real"
                        secondaryLabel="Planificadas"
                        unit="h"
                      />

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                              <th className="py-2 pr-3 font-semibold">Mes</th>
                              <th className="py-2 px-2 text-right font-semibold">Plan (h)</th>
                              <th className="py-2 px-2 text-right font-semibold">Molinos (h)</th>
                              <th className="py-2 px-2 text-right font-semibold">Machacadora (h)</th>
                              <th className="py-2 px-2 text-right font-semibold">Diferencia</th>
                              <th className="py-2 px-2 text-right font-semibold">Rendimiento</th>
                              <th className="py-2 pl-2 text-right font-semibold">Mismo mes año ant.</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                            {extended.monthlyEvolution.map(m => (
                              <tr key={m.monthKey} className="hover:bg-slate-50">
                                <td className="py-2 pr-3 font-sans font-semibold text-slate-800 capitalize">
                                  {m.label}
                                </td>
                                <td className="py-2 px-2 text-right text-slate-500">{m.plannedHours.toFixed(1)}</td>
                                <td className="py-2 px-2 text-right font-semibold text-slate-900">
                                  {m.actualHours.toFixed(1)}
                                </td>
                                <td className="py-2 px-2 text-right text-slate-600">{m.crusherHours.toFixed(1)}</td>
                                <td
                                  className={`py-2 px-2 text-right font-semibold ${
                                    m.diffHours >= 0 ? 'text-emerald-700' : 'text-red-600'
                                  }`}
                                >
                                  {m.diffHours > 0 ? '+' : ''}
                                  {m.diffHours.toFixed(1)} h
                                </td>
                                <td className="py-2 px-2 text-right font-bold text-slate-900">
                                  {m.efficiency.toFixed(1)}%
                                </td>
                                <td className="py-2 pl-2 text-right text-slate-500">
                                  {m.prevYearEfficiency != null ? `${m.prevYearEfficiency.toFixed(1)}%` : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Separación explícita en Canto Rodado: indisponibilidad técnica vs falta de necesidad productiva */}
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs text-slate-700 flex items-start gap-2.5">
                        <Info size={16} className="shrink-0 mt-0.5 text-blue-600" />
                        <div>
                          <strong className="text-slate-900">Separación de causas en Canto Rodado:</strong> Los días sin
                          lavado o con silos llenos corresponden a{' '}
                          <span className="font-semibold">falta de necesidad productiva / capacidad de acopio</span> y no
                          se contabilizan como indisponibilidad técnica ni fallo mecánico.
                        </div>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="border border-slate-200 rounded-lg p-3 bg-white">
                          <p className="text-[11px] font-semibold text-slate-500">Horas Lavado (YTD)</p>
                          <p className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1">
                            {extended.crSummary.washingHours} h
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {extended.crSummary.daysWithWashing} jornadas con lavado
                          </p>
                        </div>
                        <div className="border border-slate-200 rounded-lg p-3 bg-white">
                          <p className="text-[11px] font-semibold text-slate-500">Horas Trituración HP100 (YTD)</p>
                          <p className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1">
                            {extended.crSummary.crushingHours} h
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {extended.crSummary.daysWithCrushing} jornadas con trituración
                          </p>
                        </div>
                        <div className="border border-slate-200 rounded-lg p-3 bg-white">
                          <p className="text-[11px] font-semibold text-slate-500">Sin necesidad / Silos llenos</p>
                          <p className="text-xl font-black font-mono tabular-nums text-blue-700 mt-1">
                            {extended.crSummary.daysWithoutWashing} d
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Sin lavado · {extended.crSummary.daysSilosLlenos} días con silos llenos
                          </p>
                        </div>
                        <div className="border border-slate-200 rounded-lg p-3 bg-white">
                          <p className="text-[11px] font-semibold text-slate-500">Días con incidencia técnica</p>
                          <p className="text-xl font-black font-mono tabular-nums text-red-600 mt-1">
                            {extended.crSummary.daysTechnicalIssueMentioned} d
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Mención de avería/rotura en parte CR
                          </p>
                        </div>
                      </div>

                      <SimpleEvolutionChart
                        points={extended.monthlyEvolution.map(m => ({
                          label: m.label,
                          primary: m.crCrushingHours,
                          secondary: m.crWashingHours
                        }))}
                        primaryLabel="Trituración CR"
                        secondaryLabel="Lavado CR"
                        unit="h"
                      />
                    </>
                  )}
                </div>
              </div>

              {/* 4. Medición explícita de pérdidas operativas prioritarias (Sección 5) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-slate-600">
                    <span className="text-xs font-bold uppercase tracking-wide">Paradas por repostaje (Pura)</span>
                    <Fuel size={16} className="text-amber-600" />
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                      {specificLosses.puraRefuelDays} jornadas
                    </span>
                    <span className="text-xs font-mono font-semibold text-amber-700">
                      {specificLosses.puraRefuelMins > 0 ? formatMinutes(specificLosses.puraRefuelMins) : 'Duración sin anotar'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {specificLosses.puraRefuelWithDuration} de {specificLosses.puraRefuelTotal} registros con tiempo
                    explícito en comentario. Objetivo: desplazar fuera de horario de marcha.
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-slate-600">
                    <span className="text-xs font-bold uppercase tracking-wide">
                      Falta alimentación / Escollera
                    </span>
                    <Truck size={16} className="text-orange-600" />
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                      {specificLosses.feedLackDays} jornadas
                    </span>
                    <span className="text-xs font-mono font-semibold text-orange-700">
                      {specificLosses.feedLackMins > 0 ? formatMinutes(specificLosses.feedLackMins) : 'Sin tiempo explícito'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Incluye falta de material y falta de maquinaria de alimentación/transporte (p. ej. retro cargando escollera).
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-slate-600">
                    <span className="text-xs font-bold uppercase tracking-wide">
                      Control anti doble conteo y validación
                    </span>
                    <Link2 size={16} className="text-blue-600" />
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                      {specificLosses.pendingValidation}
                    </span>
                    <span className="text-xs text-slate-600 font-medium">propuestas pendientes de validar</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {specificLosses.linkedToMaintenance} parada(s) vinculadas automáticamente con averías de{' '}
                    <code className="text-[10px] bg-slate-100 px-1 rounded">mant_registros</code> para evitar duplicar impacto.
                  </p>
                </div>
              </div>

              {/* 5. Distribución de las 14 causas de parada + Pareto */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2">
                  <ParetoChart
                    title="Distribución Pareto de Causas de Parada (14 categorías)"
                    subtitle="Solo incluye paradas propuestas o validadas del periodo anual seleccionado (excluye descartadas)"
                    items={downtimePareto}
                    maxBars={12}
                    barColor="#d97706"
                    onSelectBar={item => {
                      const code = item.key as ProductionDowntimeCause;
                      setCauseFilter(prev => (prev === code ? 'ALL' : code));
                    }}
                  />
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Desglose por naturaleza de parada</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Separa indisponibilidad técnica de paradas operativas y falta de necesidad productiva.
                    </p>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between py-2 border-b border-slate-100">
                      <span className="font-semibold text-red-700">Indisponibilidad técnica</span>
                      <span className="font-mono font-bold text-slate-900">{causeGroupTotals.TECNICA} eventos</span>
                    </div>
                    <div className="flex items-center justify-between py-2 border-b border-slate-100">
                      <span className="font-semibold text-amber-700">Operativa (repostaje, alimentación, atranques...)</span>
                      <span className="font-mono font-bold text-slate-900">{causeGroupTotals.OPERATIVA} eventos</span>
                    </div>
                    <div className="flex items-center justify-between py-2 border-b border-slate-100">
                      <span className="font-semibold text-blue-700">Externa / Falta necesidad (silos, demanda, lluvia)</span>
                      <span className="font-mono font-bold text-slate-900">
                        {causeGroupTotals.EXTERNA_DEMANDA} eventos
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="font-semibold text-slate-500">Causa desconocida</span>
                      <span className="font-mono font-bold text-slate-900">{causeGroupTotals.DESCONOCIDA} eventos</span>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400">
                    Pulse una barra del gráfico Pareto para filtrar el listado inferior por esa causa.
                  </p>
                </div>
              </div>

              {/* 6. Bandeja de validación de propuestas extraídas de comentarios */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Causas de Parada Extraídas de Partes Diarios (Propuestas para Validación)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Los comentarios originales de los operarios nunca se modifican. Las duraciones sin anotar se mantienen
                      como «Sin especificar».
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      value={downtimePlantFilter}
                      onChange={e => setDowntimePlantFilter(e.target.value as any)}
                      className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white font-semibold text-slate-700"
                    >
                      <option value="ALL">Todas las plantas</option>
                      <option value="CP">Solo Cantera Pura</option>
                      <option value="CR">Solo Canto Rodado</option>
                    </select>
                    <select
                      value={validationFilter}
                      onChange={e => setValidationFilter(e.target.value as any)}
                      className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white font-semibold text-slate-700"
                    >
                      <option value="ALL">Todos los estados ({allDowntimes.length})</option>
                      <option value="PROPOSED">Pendientes de validar ({specificLosses.pendingValidation})</option>
                      <option value="VALIDATED">Validadas</option>
                      <option value="DISCARDED">Descartadas</option>
                    </select>
                    <select
                      value={causeFilter}
                      onChange={e => setCauseFilter(e.target.value as any)}
                      className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white font-semibold text-slate-700 max-w-[200px]"
                    >
                      <option value="ALL">Todas las causas (14)</option>
                      {PRODUCTION_DOWNTIME_CAUSES.map(c => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {filteredDowntimeList.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-400">
                    No hay causas de parada registradas o extraídas con los filtros seleccionados.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/40 text-[11px] uppercase text-slate-500">
                          <th className="py-2.5 px-3 font-semibold">Fecha / Planta</th>
                          <th className="py-2.5 px-3 font-semibold">Causa clasificada</th>
                          <th className="py-2.5 px-3 font-semibold">Duración</th>
                          <th className="py-2.5 px-3 font-semibold">Comentario original (solo lectura)</th>
                          <th className="py-2.5 px-3 font-semibold">Estado</th>
                          <th className="py-2.5 px-3 text-right font-semibold">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredDowntimeList.slice(0, 80).map(rec => (
                          <tr
                            key={rec.id || `${rec.plant}-${rec.reportId}-${rec.cause}`}
                            className={`hover:bg-slate-50 ${rec.validationStatus === 'DISCARDED' ? 'opacity-55' : ''}`}
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-mono font-semibold text-slate-800">{rec.date}</div>
                              <div className="text-[11px] text-slate-500">
                                {rec.plant === 'CP' ? 'Cantera Pura' : 'Canto Rodado'}
                                {rec.line && rec.line !== 'GENERAL' ? ` · ${rec.line}` : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-900">
                                {CAUSE_LABEL_MAP.get(rec.cause) || rec.cause}
                              </div>
                              {rec.linkedMaintenanceLogId && (
                                <div className="text-[10px] text-blue-700 font-medium flex items-center gap-1 mt-0.5">
                                  <Link2 size={11} /> Vinculada a avería de mantenimiento (sin doble conteo)
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap font-mono">
                              {rec.durationMinutes != null ? (
                                <span className="font-bold text-slate-900">{formatMinutes(rec.durationMinutes)}</span>
                              ) : (
                                <span className="text-slate-400 italic font-sans">Sin especificar</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 max-w-md">
                              <p className="text-slate-600 line-clamp-2" title={rec.sourceText}>
                                {rec.sourceText || '—'}
                              </p>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {rec.validationStatus === 'VALIDATED' && (
                                <span className="text-emerald-700 font-semibold flex items-center gap-1">
                                  <CheckCircle2 size={13} /> Validada
                                </span>
                              )}
                              {rec.validationStatus === 'PROPOSED' && (
                                <span className="text-amber-700 font-semibold flex items-center gap-1">
                                  <AlertTriangle size={13} /> Propuesta auto
                                </span>
                              )}
                              {rec.validationStatus === 'DISCARDED' && (
                                <span className="text-slate-400 font-semibold flex items-center gap-1">
                                  <XCircle size={13} /> Descartada
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap text-right">
                              <div className="inline-flex items-center gap-1">
                                {rec.validationStatus !== 'VALIDATED' && (
                                  <button
                                    onClick={() => handleQuickValidation(rec, 'VALIDATED')}
                                    className="px-2 py-1 text-[11px] font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded border border-emerald-200"
                                    title="Confirmar propuesta"
                                  >
                                    Validar
                                  </button>
                                )}
                                <button
                                  onClick={() => openEditModal(rec)}
                                  className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200"
                                  title="Editar causa, duración o enlace"
                                >
                                  <Edit3 size={13} />
                                </button>
                                {rec.validationStatus !== 'DISCARDED' && (
                                  <button
                                    onClick={() => handleQuickValidation(rec, 'DISCARDED')}
                                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded border border-slate-200"
                                    title="Descartar propuesta"
                                  >
                                    <XCircle size={13} />
                                  </button>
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
            </>
          )
        )}
      </div>

      {/* Modal de edición/validación de parada de producción */}
      {editingDowntime && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Validar / Editar Causa de Parada</h3>
                <p className="text-xs text-slate-500">
                  {editingDowntime.plant === 'CP' ? 'Cantera Pura' : 'Canto Rodado'} · {editingDowntime.date}
                </p>
              </div>
              <button
                onClick={() => setEditingDowntime(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <p className="text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Comentario original del parte (inmutable)
                </p>
                <p className="text-slate-700 leading-relaxed">{editingDowntime.sourceText || 'Sin texto'}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Causa de parada (14 categorías)</label>
                  <select
                    value={editCause}
                    onChange={e => setEditCause(e.target.value as ProductionDowntimeCause)}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white text-slate-800 font-medium"
                  >
                    {PRODUCTION_DOWNTIME_CAUSES.map(c => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Línea / Área</label>
                  <select
                    value={editLine}
                    onChange={e => setEditLine(e.target.value as any)}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white text-slate-800 font-medium"
                  >
                    <option value="GENERAL">General planta</option>
                    {editingDowntime.plant === 'CP' ? (
                      <>
                        <option value="MACHACADORA">Machacadora</option>
                        <option value="MOLINOS">Molinos</option>
                      </>
                    ) : (
                      <>
                        <option value="LAVADO">Lavado</option>
                        <option value="TRITURACION">Trituración HP100</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Duración real en minutos (dejar vacío si se desconoce)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={editMinutes}
                    onChange={e => setEditMinutes(e.target.value)}
                    placeholder="Vacío = desconocida"
                    className="w-full border border-slate-300 rounded-lg p-2 font-mono text-slate-800"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Estado de validación</label>
                  <select
                    value={editStatus}
                    onChange={e => setEditStatus(e.target.value as any)}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white text-slate-800 font-medium"
                  >
                    <option value="VALIDATED">Validada</option>
                    <option value="PROPOSED">Propuesta pendiente</option>
                    <option value="DISCARDED">Descartada (falso positivo)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Vincular a avería de mantenimiento del mismo día (evita doble conteo)
                </label>
                <select
                  value={editLinkedBreakdownId}
                  onChange={e => setEditLinkedBreakdownId(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2 bg-white text-slate-800"
                >
                  <option value="">Sin vinculación con parte de avería</option>
                  {sameDayBreakdownsForEdit.map(b => {
                    const m = machines.find(mm => mm.id === b.machineId);
                    return (
                      <option key={b.id} value={b.id}>
                        {m ? `[${m.companyCode || ''}] ${m.name}` : 'Máquina'} —{' '}
                        {(b.breakdownCause || 'Sin causa').slice(0, 55)}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notas de validación</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={e => setEditNotes(e.target.value)}
                  placeholder="Observación opcional del responsable..."
                  className="w-full border border-slate-300 rounded-lg p-2 text-slate-800"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setEditingDowntime(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200 bg-white"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveEditModal}
                disabled={savingDowntime}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1.5 disabled:opacity-50"
              >
                {savingDowntime ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Guardar validación
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface CardProps {
  title: string;
  data: ProductionComparison;
  color: string;
  info: string;
  isSnapshot?: boolean;
}

const PerformanceCard: React.FC<CardProps> = ({ title, data, color, info, isSnapshot = false }) => {
  const isUp = data.trend === 'up';
  const isDown = data.trend === 'down';
  const eff = data.current.efficiency;

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden group hover:shadow-md transition-all">
      <div className="p-5 flex justify-between items-center">
        <div className="flex-1">
          <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${color}`}></span>
            {title}
          </h4>
          <div className="flex items-baseline gap-2">
            <span
              className={`text-4xl font-black font-mono tabular-nums ${
                eff >= 85 ? 'text-green-600' : eff >= 60 ? 'text-slate-800' : 'text-red-600'
              }`}
            >
              {eff.toFixed(1)}%
            </span>

            <div
              className={`flex items-center gap-1 text-[11px] font-black px-2 py-0.5 rounded-full border ${
                isUp
                  ? 'bg-green-50 text-green-700 border-green-100'
                  : isDown
                  ? 'bg-red-50 text-red-700 border-red-100'
                  : 'bg-slate-50 text-slate-500 border-slate-100'
              }`}
            >
              {isUp && <TrendingUp size={12} />}
              {isDown && <TrendingDown size={12} />}
              {!isUp && !isDown && <Minus size={12} />}
              {data.diff > 0 ? '+' : ''}
              {data.diff}%
            </div>
          </div>
          <p className="text-[9px] text-slate-400 font-bold uppercase mt-1 tracking-tighter">{info}</p>
        </div>

        <div className="text-right space-y-2 border-l pl-5">
          <div className="flex flex-col items-end">
            <span className="text-[8px] font-black text-slate-400 uppercase">Real</span>
            <div className="flex items-center gap-1 text-slate-700 font-mono font-bold text-xs tabular-nums">
              <Activity size={10} className="text-blue-500" /> {data.current.totalActualHours}h
            </div>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-[8px] font-black text-slate-400 uppercase">Plan</span>
            <div className="flex items-center gap-1 text-slate-400 font-mono font-bold text-xs tabular-nums">
              <Target size={10} /> {data.current.totalPlannedHours}h
            </div>
          </div>
        </div>
      </div>

      <div className="h-1.5 w-full bg-slate-100 relative">
        <div
          className={`h-full ${isSnapshot ? '' : 'transition-all duration-1000'} ${
            eff >= 85 ? 'bg-green-500' : eff >= 60 ? 'bg-blue-500' : 'bg-red-500'
          }`}
          style={{ width: `${Math.min(eff, 100)}%` }}
        ></div>
      </div>
    </div>
  );
};
