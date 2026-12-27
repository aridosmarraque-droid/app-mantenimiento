import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { getAllMachines, getAllOperationLogsByRange, getCostCenters } from '../../services/db';
import { analyzeFleetFluidAnomalies, FluidKind } from '../../services/reliabilityEngine';
import { CostCenter, Machine, OperationLog } from '../../types';
import {
  ArrowLeft,
  Droplets,
  AlertTriangle,
  RefreshCw,
  Loader2,
  Info,
  ChevronDown,
  ChevronUp,
  CheckCircle2
} from 'lucide-react';

interface Props {
  onBack: () => void;
}

type PeriodPreset = 'MONTH' | 'QUARTER' | 'SEMESTER' | 'YEAR' | 'CUSTOM';

const computePresetRange = (preset: PeriodPreset, customStart: string, customEnd: string) => {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  if (preset === 'CUSTOM' && customStart && customEnd) {
    return {
      start: new Date(`${customStart}T00:00:00`),
      end: new Date(`${customEnd}T23:59:59`)
    };
  }
  const start = new Date(end);
  if (preset === 'MONTH') start.setMonth(start.getMonth() - 1);
  else if (preset === 'QUARTER') start.setMonth(start.getMonth() - 3);
  else if (preset === 'SEMESTER') start.setMonth(start.getMonth() - 6);
  else start.setFullYear(start.getFullYear() - 1);
  start.setHours(0, 0, 0, 0);
  return { start, end };
};

export const FluidAnomaliesDashboard: React.FC<Props> = ({ onBack }) => {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [centers, setCenters] = useState<CostCenter[]>([]);
  const [levelLogs, setLevelLogs] = useState<OperationLog[]>([]);
  const [loading, setLoading] = useState(true);

  const [preset, setPreset] = useState<PeriodPreset>('QUARTER');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 3);
    return d.toISOString().split('T')[0];
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().split('T')[0]);
  const [centerFilter, setCenterFilter] = useState('ALL');
  const [fluidFilter, setFluidFilter] = useState<'ALL' | FluidKind>('ALL');
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [search, setSearch] = useState('');
  const [expandedMachineId, setExpandedMachineId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const historyStart = new Date(2020, 0, 1);
      const now = new Date();
      const [allMachines, allCenters, allLevelLogs] = await Promise.all([
        getAllMachines(true),
        getCostCenters(),
        getAllOperationLogsByRange(historyStart, now, ['LEVELS'])
      ]);
      setMachines(allMachines);
      setCenters(allCenters);
      setLevelLogs(allLevelLogs);
    } catch (e) {
      console.error('Error loading fluid anomalies data:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const { start, end } = useMemo(
    () => computePresetRange(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  const summaries = useMemo(() => {
    const raw = analyzeFleetFluidAnomalies(machines, levelLogs, start, end);
    const q = search.trim().toLowerCase();
    return raw.filter(item => {
      if (centerFilter !== 'ALL' && item.machine.costCenterId !== centerFilter) return false;
      if (onlyAlerts && item.alerts.length === 0) return false;
      if (fluidFilter !== 'ALL') {
        const val = item.periodTotals[fluidFilter];
        const hasAlert = item.alerts.some(a => a.fluid === fluidFilter);
        if (val <= 0 && !hasAlert) return false;
      }
      if (q) {
        const txt = `${item.machine.companyCode || ''} ${item.machine.name}`.toLowerCase();
        if (!txt.includes(q)) return false;
      }
      return (
        item.periodTotals.hydraulic > 0 ||
        item.periodTotals.motor > 0 ||
        item.periodTotals.coolant > 0 ||
        item.alerts.length > 0
      );
    });
  }, [machines, levelLogs, start, end, centerFilter, onlyAlerts, fluidFilter, search]);

  const fleetTotals = useMemo(() => {
    let hydraulic = 0;
    let motor = 0;
    let coolant = 0;
    let machinesWithAlerts = 0;
    summaries.forEach(s => {
      hydraulic += s.periodTotals.hydraulic;
      motor += s.periodTotals.motor;
      coolant += s.periodTotals.coolant;
      if (s.alerts.length > 0) machinesWithAlerts++;
    });
    return {
      hydraulic: Number(hydraulic.toFixed(1)),
      motor: Number(motor.toFixed(1)),
      coolant: Number(coolant.toFixed(1)),
      machinesWithAlerts
    };
  }, [summaries]);

  return (
    <div className="flex flex-col h-full bg-slate-50 min-h-screen">
      {/* Header */}
      <div className="bg-white px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg">
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="font-bold text-base sm:text-lg text-slate-900 flex items-center gap-2 leading-tight">
              <Droplets className="text-sky-600" size={20} /> Control de Consumos Anormales de Fluidos
            </h2>
            <p className="text-xs text-slate-500">
              Aceite hidráulico, aceite de motor y refrigerante · Comparativa frente al histórico individual de cada máquina
            </p>
          </div>
        </div>
        <button
          onClick={loadData}
          className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="p-4 sm:p-6 max-w-6xl mx-auto w-full space-y-5">
        {/* Criterio técnico anti-falsas alarmas */}
        <div className="bg-sky-50 border border-sky-200 rounded-xl px-4 py-3 text-xs text-sky-950 flex items-start gap-2.5">
          <Info size={16} className="shrink-0 mt-0.5 text-sky-600" />
          <div>
            <strong>Criterio de análisis individualizado:</strong> No se aplican umbrales globales para toda la flota.
            Cada máquina se compara contra su propio histórico. Una reposición puntual elevada <strong>no implica fuga</strong>{' '}
            automáticamente (puede corresponder a cambio completo o reposición tras avería). Las tasas{' '}
            <span className="font-mono">L/100h</span> o <span className="font-mono">L/100km</span> solo se muestran cuando el
            contador y su unidad son fiables.
          </div>
        </div>

        {/* Barra de filtros */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Periodo</label>
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              {(
                [
                  ['MONTH', 'Mes'],
                  ['QUARTER', 'Trimestre'],
                  ['SEMESTER', 'Semestre'],
                  ['YEAR', 'Año'],
                  ['CUSTOM', 'Personalizado']
                ] as [PeriodPreset, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setPreset(key)}
                  className={`px-2.5 py-1 rounded-md font-semibold ${
                    preset === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {preset === 'CUSTOM' && (
            <>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Desde</label>
                <input
                  type="date"
                  value={customStart}
                  onChange={e => setCustomStart(e.target.value)}
                  className="border border-slate-200 rounded-lg px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Hasta</label>
                <input
                  type="date"
                  value={customEnd}
                  onChange={e => setCustomEnd(e.target.value)}
                  className="border border-slate-200 rounded-lg px-2.5 py-1.5"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Centro</label>
            <select
              value={centerFilter}
              onChange={e => setCenterFilter(e.target.value)}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white font-medium"
            >
              <option value="ALL">Todos los centros</option>
              {centers.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Fluido</label>
            <select
              value={fluidFilter}
              onChange={e => setFluidFilter(e.target.value as any)}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white font-medium"
            >
              <option value="ALL">Todos</option>
              <option value="hydraulic">Aceite hidráulico</option>
              <option value="motor">Aceite de motor</option>
              <option value="coolant">Refrigerante</option>
            </select>
          </div>

          <div className="flex-1 min-w-[160px]">
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Buscar máquina</label>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Ej. DP-6, RE-2, GR-2..."
              className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            />
          </div>

          <label className="flex items-center gap-1.5 font-semibold text-slate-700 py-1.5 cursor-pointer">
            <input type="checkbox" checked={onlyAlerts} onChange={e => setOnlyAlerts(e.target.checked)} />
            Solo con alerta
          </label>
        </div>

        {/* KPIs de periodo */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Aceite hidráulico (periodo)</p>
            <p className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1">{fleetTotals.hydraulic} L</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Aceite motor (periodo)</p>
            <p className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1">{fleetTotals.motor} L</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Refrigerante (periodo)</p>
            <p className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1">{fleetTotals.coolant} L</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Equipos con desviación</p>
            <p
              className={`text-2xl font-black font-mono tabular-nums mt-1 ${
                fleetTotals.machinesWithAlerts > 0 ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {fleetTotals.machinesWithAlerts}
            </p>
          </div>
        </div>

        {/* Tabla principal */}
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center text-slate-400">
            <Loader2 className="animate-spin text-sky-600 mb-3" size={36} />
            <p className="text-xs font-semibold uppercase tracking-wider">Analizando históricos de fluidos...</p>
          </div>
        ) : summaries.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-400">
            No se encontraron reposiciones de fluidos en el periodo y filtros seleccionados.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase text-slate-500">
                    <th className="py-2.5 px-3 font-semibold">Máquina</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Hidráulico</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Motor</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Refrigerante</th>
                    <th className="py-2.5 px-3 font-semibold">Fiabilidad contador</th>
                    <th className="py-2.5 px-3 font-semibold">Desviación vs histórico propio</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summaries.map(item => {
                    const isOpen = expandedMachineId === item.machine.id;
                    const u = item.unitLabel;
                    return (
                      <React.Fragment key={item.machine.id}>
                        <tr className="hover:bg-slate-50">
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">
                              {item.machine.companyCode ? `[${item.machine.companyCode}] ` : ''}
                              {item.machine.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {item.periodTotals.logsCount} parte(s) niveles
                              {item.periodTotals.workedDelta != null
                                ? ` · Δ ${item.periodTotals.workedDelta} ${u}`
                                : ''}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            <div className="font-bold text-slate-900">{item.periodTotals.hydraulic} L</div>
                            <div className="text-[10px] text-slate-500">
                              {item.periodRatesPer100.hydraulic != null
                                ? `${item.periodRatesPer100.hydraulic} L/100${u}`
                                : '—'}
                              {item.historicalBaselinePer100.hydraulic != null
                                ? ` (base ${item.historicalBaselinePer100.hydraulic})`
                                : ''}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            <div className="font-bold text-slate-900">{item.periodTotals.motor} L</div>
                            <div className="text-[10px] text-slate-500">
                              {item.periodRatesPer100.motor != null
                                ? `${item.periodRatesPer100.motor} L/100${u}`
                                : '—'}
                              {item.historicalBaselinePer100.motor != null
                                ? ` (base ${item.historicalBaselinePer100.motor})`
                                : ''}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            <div className="font-bold text-slate-900">{item.periodTotals.coolant} L</div>
                            <div className="text-[10px] text-slate-500">
                              {item.periodRatesPer100.coolant != null
                                ? `${item.periodRatesPer100.coolant} L/100${u}`
                                : '—'}
                              {item.historicalBaselinePer100.coolant != null
                                ? ` (base ${item.historicalBaselinePer100.coolant})`
                                : ''}
                            </div>
                          </td>

                          <td className="py-3 px-3 max-w-[200px]">
                            <span
                              className={`text-[11px] font-medium ${
                                item.counterReliable ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {item.reliabilityNote}
                            </span>
                          </td>

                          <td className="py-3 px-3 max-w-[260px]">
                            {item.alerts.length === 0 ? (
                              <span className="text-emerald-700 font-medium flex items-center gap-1">
                                <CheckCircle2 size={13} /> Dentro de su patrón histórico
                              </span>
                            ) : (
                              <div className="space-y-1">
                                {item.alerts.map((al, i) => (
                                  <div
                                    key={i}
                                    className={`text-[11px] font-semibold flex items-start gap-1 ${
                                      al.severity === 'HIGH' ? 'text-red-700' : 'text-amber-800'
                                    }`}
                                  >
                                    <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                                    <span>
                                      {al.fluidLabel}: {al.ratioVsBaseline}x vs base ({al.periodLiters} L)
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 text-right">
                            <button
                              onClick={() => setExpandedMachineId(isOpen ? null : item.machine.id)}
                              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200"
                            >
                              {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </button>
                          </td>
                        </tr>

                        {isOpen && (
                          <tr className="bg-slate-50/80">
                            <td colSpan={7} className="p-4 space-y-3">
                              {item.alerts.length > 0 && (
                                <div className="space-y-1.5">
                                  {item.alerts.map((al, idx) => (
                                    <div
                                      key={idx}
                                      className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-xs text-amber-950"
                                    >
                                      <strong>{al.fluidLabel}:</strong> {al.explanation}
                                    </div>
                                  ))}
                                </div>
                              )}

                              <div>
                                <p className="text-[11px] font-bold uppercase text-slate-500 mb-2">
                                  Reposiciones registradas en el periodo ({item.timeline.length})
                                </p>
                                <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
                                  <table className="w-full text-[11px] text-left">
                                    <thead>
                                      <tr className="border-b border-slate-200 text-slate-500 uppercase">
                                        <th className="py-2 px-3">Fecha</th>
                                        <th className="py-2 px-3 text-right">Contador ({u})</th>
                                        <th className="py-2 px-3 text-right">Hidráulico (L)</th>
                                        <th className="py-2 px-3 text-right">Motor (L)</th>
                                        <th className="py-2 px-3 text-right">Refrigerante (L)</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                                      {item.timeline.map((row, idx) => (
                                        <tr key={idx}>
                                          <td className="py-1.5 px-3">{row.date}</td>
                                          <td className="py-1.5 px-3 text-right">{row.hours}</td>
                                          <td className="py-1.5 px-3 text-right font-semibold">{row.hydraulic}</td>
                                          <td className="py-1.5 px-3 text-right font-semibold">{row.motor}</td>
                                          <td className="py-1.5 px-3 text-right font-semibold">{row.coolant}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
