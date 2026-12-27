import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  getAllMachines,
  getAllOperationLogsByRange,
  updateMachineAttributes
} from '../../services/db';
import {
  fetchReliabilityBundle,
  saveBreakdownAnalysis,
  saveDataQualityResolution
} from '../../services/reliabilityDb';
import {
  classifyBreakdownAuto,
  detectDataQualityIssues,
  DetectedDataQualityIssue
} from '../../services/reliabilityEngine';
import {
  BreakdownAnalysis,
  DataQualityIssueType,
  DataQualityResolution,
  Machine,
  OperationLog
} from '../../types';
import {
  ArrowLeft,
  ShieldCheck,
  RefreshCw,
  Loader2,
  CheckCircle2,
  Info,
  Wrench,
  FileCheck,
  X,
  Save
} from 'lucide-react';

interface Props {
  onBack: () => void;
}

const ISSUE_CATEGORIES: { code: DataQualityIssueType | 'ALL'; label: string }[] = [
  { code: 'ALL', label: 'Todas las anomalías' },
  { code: 'HOROMETRO_INFERIOR', label: 'Horómetro inferior' },
  { code: 'INCREMENTO_ANORMAL', label: 'Incremento anormal' },
  { code: 'UNIDAD_KM_COMO_HORAS', label: 'Horas vs Km' },
  { code: 'CONTADOR_REINICIADO', label: 'Contador reiniciado' },
  { code: 'REGISTRO_DUPLICADO', label: 'Duplicados' },
  { code: 'AVERIA_SIN_DURACION_PARADA', label: 'Averías sin duración' },
  { code: 'MANTENIMIENTO_SIN_DATOS_VENCIMIENTO', label: 'Preventivos sin vencimiento' }
];

export const DataQualityDashboard: React.FC<Props> = ({ onBack }) => {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [logs, setLogs] = useState<OperationLog[]>([]);
  const [analysesByLogId, setAnalysesByLogId] = useState<Map<string, BreakdownAnalysis>>(new Map());
  const [resolutions, setResolutions] = useState<DataQualityResolution[]>([]);
  const [schemaNotice, setSchemaNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [categoryFilter, setCategoryFilter] = useState<DataQualityIssueType | 'ALL'>('ALL');
  const [showResolved, setShowResolved] = useState(false);
  const [search, setSearch] = useState('');

  // Modal de justificación o corrección segura (sin borrar registros originales)
  const [activeIssue, setActiveIssue] = useState<DetectedDataQualityIssue | null>(null);
  const [justificationText, setJustificationText] = useState('');
  const [stoppageMinutesInput, setStoppageMinutesInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const start = new Date(2020, 0, 1);
      const now = new Date();
      const [allMachines, allLogs] = await Promise.all([
        getAllMachines(true),
        getAllOperationLogsByRange(start, now)
      ]);
      const bundle = await fetchReliabilityBundle(allMachines);
      setMachines(allMachines);
      setLogs(allLogs);
      setAnalysesByLogId(new Map(bundle.analyses.map(a => [a.logId, a])));
      setResolutions(bundle.dataQualityResolutions);
      setSchemaNotice(bundle.schemaReady ? null : bundle.schemaMessage || null);
    } catch (e) {
      console.error('Error loading data quality dashboard:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const allIssues = useMemo(
    () => detectDataQualityIssues(machines, logs, analysesByLogId, resolutions),
    [machines, logs, analysesByLogId, resolutions]
  );

  const countsByType = useMemo(() => {
    const map: Record<string, number> = { ALL: 0 };
    ISSUE_CATEGORIES.forEach(c => {
      if (c.code !== 'ALL') map[c.code] = 0;
    });
    allIssues.forEach(it => {
      if (!showResolved && it.resolution) return;
      map.ALL += 1;
      map[it.type] = (map[it.type] || 0) + 1;
    });
    return map;
  }, [allIssues, showResolved]);

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allIssues.filter(it => {
      if (!showResolved && it.resolution) return false;
      if (categoryFilter !== 'ALL' && it.type !== categoryFilter) return false;
      if (q) {
        const hay = `${it.machineName} ${it.title} ${it.detail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allIssues, showResolved, categoryFilter, search]);

  const openModal = (issue: DetectedDataQualityIssue) => {
    setActiveIssue(issue);
    setJustificationText(issue.resolution?.justification || '');
    setStoppageMinutesInput('');
  };

  const handleSaveJustification = async () => {
    if (!activeIssue || !justificationText.trim()) return;
    setSaving(true);
    try {
      const saved = await saveDataQualityResolution({
        issueKey: activeIssue.issueKey,
        issueType: activeIssue.type,
        machineId: activeIssue.machineId || null,
        recordId: activeIssue.recordId || null,
        status: 'JUSTIFIED',
        justification: justificationText.trim()
      });
      setResolutions(prev => [saved, ...prev.filter(r => r.issueKey !== saved.issueKey)]);
      setActiveIssue(null);
      setFeedback('Incidencia justificada correctamente conservando intacto el registro histórico original.');
    } catch (err: any) {
      setFeedback(`Error guardando justificación: ${err?.message || 'Error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSetMachineCounterUnit = async (issue: DetectedDataQualityIssue, unit: 'HOURS' | 'KM') => {
    if (!issue.machineId) return;
    setSaving(true);
    try {
      await updateMachineAttributes(issue.machineId, {
        counterUnit: unit,
        counterVerified: true
      } as any);
      const saved = await saveDataQualityResolution({
        issueKey: issue.issueKey,
        issueType: issue.type,
        machineId: issue.machineId,
        status: 'CORRECTED',
        justification: `Unidad de contador verificada como ${unit === 'KM' ? 'kilómetros (KM)' : 'horas (HORAS)'}.`
      });
      setResolutions(prev => [saved, ...prev.filter(r => r.issueKey !== saved.issueKey)]);
      setMachines(prev =>
        prev.map(m => (m.id === issue.machineId ? { ...m, counterUnit: unit, counterVerified: true } : m))
      );
      setActiveIssue(null);
      setFeedback(`Unidad del contador actualizada y verificada (${unit}).`);
    } catch (err: any) {
      setFeedback(`No se pudo actualizar la unidad en la máquina: ${err?.message || 'Ejecute antes el SQL de migración.'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStoppageMinutesCorrection = async () => {
    if (!activeIssue || !activeIssue.recordId || !activeIssue.machineId) return;
    const mins = Number(stoppageMinutesInput);
    if (isNaN(mins) || mins < 0) return;

    setSaving(true);
    try {
      const log = logs.find(l => l.id === activeIssue.recordId);
      const existing = analysesByLogId.get(activeIssue.recordId);
      const auto = classifyBreakdownAuto(log?.breakdownCause, log?.breakdownSolution);
      const updated = await saveBreakdownAnalysis({
        ...(existing || {
          logId: activeIssue.recordId,
          machineId: activeIssue.machineId,
          proposedFamily: auto.proposedFamily,
          familyConfirmed: false,
          repairType: auto.looksProvisional ? 'PROVISIONAL' : 'PENDIENTE'
        }),
        stoppageMinutes: Math.round(mins)
      });

      const savedRes = await saveDataQualityResolution({
        issueKey: activeIssue.issueKey,
        issueType: activeIssue.type,
        machineId: activeIssue.machineId,
        recordId: activeIssue.recordId,
        status: 'CORRECTED',
        justification: `Duración de parada completada en análisis de fiabilidad: ${Math.round(mins)} min.`
      });

      setAnalysesByLogId(prev => new Map(prev).set(updated.logId, updated));
      setResolutions(prev => [savedRes, ...prev.filter(r => r.issueKey !== savedRes.issueKey)]);
      setActiveIssue(null);
      setFeedback(`Duración de parada registrada (${Math.round(mins)} min) sin alterar el registro original.`);
    } catch (err: any) {
      setFeedback(`Error guardando duración: ${err?.message || 'Error'}`);
    } finally {
      setSaving(false);
    }
  };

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
              <ShieldCheck className="text-teal-600" size={20} /> Calidad de los Datos y Auditoría de Contadores
            </h2>
            <p className="text-xs text-slate-500">
              Detección de 7 anomalías de datos · Justificación y corrección segura sin eliminar históricos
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
        <div className="bg-teal-50 border border-teal-200 rounded-xl px-4 py-3 text-xs text-teal-950 flex items-start gap-2.5">
          <Info size={16} className="shrink-0 mt-0.5 text-teal-600" />
          <div>
            <strong>Integridad preservada:</strong> Las justificaciones y correcciones de metadatos nunca borran los
            registros históricos originales. El módulo de <strong>Control Preventivo (Mantenimientos Programados)</strong>{' '}
            mantiene intacto su cálculo dinámico de horas restantes.
          </div>
        </div>

        {schemaNotice && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
            <Info size={16} className="shrink-0 mt-0.5 text-amber-600" />
            <span>{schemaNotice}</span>
          </div>
        )}

        {feedback && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-xs text-emerald-900 flex items-center justify-between">
            <span>{feedback}</span>
            <button onClick={() => setFeedback(null)} className="text-emerald-700">
              <X size={14} />
            </button>
          </div>
        )}

        {/* Categorías (7 clases exactas) */}
        <div className="flex flex-wrap gap-2">
          {ISSUE_CATEGORIES.map(cat => (
            <button
              key={cat.code}
              onClick={() => setCategoryFilter(cat.code)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                categoryFilter === cat.code
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {cat.label}{' '}
              <span className="font-mono ml-1 opacity-75">({countsByType[cat.code] || 0})</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filtrar por máquina, fecha o detalle..."
            className="border border-slate-200 rounded-lg px-3 py-1.5 bg-white w-64"
          />
          <label className="flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
            <input type="checkbox" checked={showResolved} onChange={e => setShowResolved(e.target.checked)} />
            Mostrar también justificadas / corregidas ({allIssues.filter(i => i.resolution).length})
          </label>
        </div>

        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center text-slate-400">
            <Loader2 className="animate-spin text-teal-600 mb-3" size={36} />
            <p className="text-xs font-semibold uppercase tracking-wider">Escaneando calidad de datos de la flota...</p>
          </div>
        ) : filteredIssues.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-1">
            <CheckCircle2 size={28} className="text-emerald-600 mx-auto" />
            <p className="text-sm font-bold text-slate-800">Sin anomalías pendientes en esta categoría</p>
            <p className="text-xs text-slate-500">Todos los registros evaluados cumplen las reglas de coherencia.</p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase text-slate-500">
                    <th className="py-2.5 px-3 font-semibold">Prioridad</th>
                    <th className="py-2.5 px-3 font-semibold">Máquina / Fecha</th>
                    <th className="py-2.5 px-3 font-semibold">Anomalía detectada</th>
                    <th className="py-2.5 px-3 font-semibold">Recomendación</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredIssues.slice(0, 120).map(issue => (
                    <tr
                      key={issue.issueKey}
                      className={`hover:bg-slate-50 ${issue.resolution ? 'opacity-65' : ''}`}
                    >
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            issue.severity === 'HIGH'
                              ? 'text-red-600'
                              : issue.severity === 'MEDIUM'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {issue.severity === 'HIGH' ? 'Alta' : issue.severity === 'MEDIUM' ? 'Media' : 'Baja'}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900">{issue.machineName}</div>
                        <div className="text-[11px] font-mono text-slate-500">{issue.date || 'Configuración'}</div>
                      </td>
                      <td className="py-3 px-3 max-w-md">
                        <div className="font-semibold text-slate-900">{issue.title}</div>
                        <p className="text-slate-600 mt-0.5">{issue.detail}</p>
                        {issue.resolution && (
                          <p className="text-emerald-700 font-medium mt-1 flex items-center gap-1">
                            <FileCheck size={12} /> {issue.resolution.status === 'CORRECTED' ? 'Corregida' : 'Justificada'}:{' '}
                            {issue.resolution.justification}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-500 max-w-xs">{issue.suggestedAction}</td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => openModal(issue)}
                          className="px-3 py-1.5 text-[11px] font-bold bg-slate-900 text-white hover:bg-slate-800 rounded-lg inline-flex items-center gap-1"
                        >
                          <Wrench size={12} /> {issue.resolution ? 'Editar nota' : 'Justificar / Corregir'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filteredIssues.length > 120 && (
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                Mostrando las primeras 120 de {filteredIssues.length} incidencias. Use los filtros superiores para acotar.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal de justificación / corrección asistida */}
      {activeIssue && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm text-slate-900">{activeIssue.title}</h3>
                <p className="text-xs text-slate-500">
                  {activeIssue.machineName} {activeIssue.date ? `· ${activeIssue.date}` : ''}
                </p>
              </div>
              <button onClick={() => setActiveIssue(null)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-700">
                {activeIssue.detail}
              </div>

              {/* Corrección directa de unidad KM/HORAS */}
              {activeIssue.type === 'UNIDAD_KM_COMO_HORAS' && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3.5 space-y-2">
                  <p className="font-bold text-blue-950">Corrección rápida de unidad de contador</p>
                  <p className="text-blue-900">
                    Confirme la unidad real del contador de esta máquina para habilitar tasas L/100km o L/100h fiables:
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => handleSetMachineCounterUnit(activeIssue, 'KM')}
                      disabled={saving}
                      className="px-3 py-1.5 bg-blue-700 text-white font-bold rounded-lg hover:bg-blue-800"
                    >
                      Confirmar unidad: KM
                    </button>
                    <button
                      onClick={() => handleSetMachineCounterUnit(activeIssue, 'HOURS')}
                      disabled={saving}
                      className="px-3 py-1.5 bg-white text-blue-900 border border-blue-300 font-bold rounded-lg hover:bg-blue-100"
                    >
                      Confirmar unidad: HORAS
                    </button>
                  </div>
                </div>
              )}

              {/* Corrección directa de duración de parada en avería */}
              {activeIssue.type === 'AVERIA_SIN_DURACION_PARADA' && activeIssue.recordId && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-3.5 space-y-2">
                  <p className="font-bold text-indigo-950">Completar duración real de parada (en análisis)</p>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      value={stoppageMinutesInput}
                      onChange={e => setStoppageMinutesInput(e.target.value)}
                      placeholder="Minutos reales (ej. 45)"
                      className="flex-1 border border-indigo-300 rounded-lg p-2 bg-white font-mono"
                    />
                    <button
                      onClick={handleSaveStoppageMinutesCorrection}
                      disabled={saving || stoppageMinutesInput.trim() === ''}
                      className="px-3 py-2 bg-indigo-700 text-white font-bold rounded-lg disabled:opacity-50"
                    >
                      Guardar min
                    </button>
                  </div>
                </div>
              )}

              {/* Justificación estándar sin borrar el dato original */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Justificación técnica (conserva el registro histórico sin alterarlo)
                </label>
                <textarea
                  rows={3}
                  value={justificationText}
                  onChange={e => setJustificationText(e.target.value)}
                  placeholder="Ej. Sustitución de cuadro/horómetro el día indicado, dato histórico previo sin registro de minutos, doble repostaje confirmado..."
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-slate-800"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setActiveIssue(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg"
              >
                Cerrar
              </button>
              <button
                onClick={handleSaveJustification}
                disabled={saving || !justificationText.trim()}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1.5 disabled:opacity-50"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Guardar justificación
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
