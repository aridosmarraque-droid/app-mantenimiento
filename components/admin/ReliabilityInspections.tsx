import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { getAllMachines, getWorkers } from '../../services/db';
import {
  fetchReliabilityBundle,
  saveInspectionExecution,
  saveInspectionTemplate,
  saveMachineComponent,
  saveCorrectiveAction,
  resolveMachineForHint
} from '../../services/reliabilityDb';
import {
  InspectionExecution,
  InspectionFrequency,
  InspectionItemStatus,
  InspectionResponseItem,
  InspectionTemplate,
  Machine,
  MachineComponent,
  Worker
} from '../../types';
import {
  ArrowLeft,
  ClipboardCheck,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  MinusCircle,
  Camera,
  Plus,
  Edit3,
  History,
  Save,
  X,
  Loader2,
  RefreshCw,
  Wrench,
  Layers,
  Info
} from 'lucide-react';

interface Props {
  currentWorker: Worker;
  onBack: () => void;
}

const FREQUENCY_DAYS: Record<InspectionFrequency, number> = {
  SEMANAL: 7,
  QUINCENAL: 15,
  MENSUAL: 30,
  TRIMESTRAL: 90
};

const compressImageFile = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 900;
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          const ratio = Math.min(maxSide / w, maxSide / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = reject;
      img.src = String(reader.result || '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

export const ReliabilityInspections: React.FC<Props> = ({ currentWorker, onBack }) => {
  const normalizedRole = String(currentWorker.role || '').toLowerCase();
  const isManager =
    normalizedRole === 'admin' ||
    normalizedRole === 'superadmin' ||
    normalizedRole === 'ingeniero';

  const [machines, setMachines] = useState<Machine[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [templates, setTemplates] = useState<InspectionTemplate[]>([]);
  const [executions, setExecutions] = useState<InspectionExecution[]>([]);
  const [components, setComponents] = useState<MachineComponent[]>([]);
  const [schemaNotice, setSchemaNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<'CHECKLISTS' | 'HISTORY' | 'COMPONENTS'>('CHECKLISTS');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyMyAssigned, setOnlyMyAssigned] = useState(!isManager);

  // Ejecución activa de checklist
  const [runningTemplate, setRunningTemplate] = useState<InspectionTemplate | null>(null);
  const [execDate, setExecDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [execResponses, setExecResponses] = useState<Record<string, InspectionResponseItem>>({});
  const [execGeneralNotes, setExecGeneralNotes] = useState('');
  const [savingExecution, setSavingExecution] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Modal de edición / creación de plantilla
  const [editingTemplate, setEditingTemplate] = useState<InspectionTemplate | null>(null);
  const [tplTitle, setTplTitle] = useState('');
  const [tplCode, setTplCode] = useState('');
  const [tplMachineId, setTplMachineId] = useState('');
  const [tplComponentId, setTplComponentId] = useState('');
  const [tplComponentName, setTplComponentName] = useState('');
  const [tplFrequency, setTplFrequency] = useState<InspectionFrequency>('SEMANAL');
  const [tplResponsibleId, setTplResponsibleId] = useState('');
  const [tplContextNote, setTplContextNote] = useState('');
  const [tplItemsText, setTplItemsText] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Modal de nuevo componente de máquina
  const [showCompModal, setShowCompModal] = useState(false);
  const [compMachineId, setCompMachineId] = useState('');
  const [compCode, setCompCode] = useState('');
  const [compName, setCompName] = useState('');
  const [compDesc, setCompDesc] = useState('');
  const [savingComp, setSavingComp] = useState(false);

  // Detalle expandido en historial
  const [expandedExecId, setExpandedExecId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [allMachines, allWorkers] = await Promise.all([getAllMachines(true), getWorkers(true)]);
      const bundle = await fetchReliabilityBundle(allMachines);
      setMachines(allMachines);
      setWorkers(allWorkers);
      setTemplates(bundle.templates);
      setExecutions(bundle.executions);
      setComponents(bundle.components);
      setSchemaNotice(bundle.schemaReady ? null : bundle.schemaMessage || null);
    } catch (e) {
      console.error('Error loading reliability inspections:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const workersMap = useMemo(() => new Map(workers.map(w => [w.id, w])), [workers]);
  const machinesMap = useMemo(() => new Map(machines.map(m => [m.id, m])), [machines]);

  const getResolvedMachine = useCallback(
    (tpl: InspectionTemplate): Machine | undefined => {
      if (tpl.machineId && machinesMap.has(tpl.machineId)) return machinesMap.get(tpl.machineId);
      return resolveMachineForHint(tpl.machineMatchHint, machines);
    },
    [machines, machinesMap]
  );

  // Última ejecución por plantilla para estado de vencimiento
  const latestExecutionByTpl = useMemo(() => {
    const map = new Map<string, InspectionExecution>();
    executions.forEach(ex => {
      const prev = map.get(ex.templateId);
      if (!prev || ex.date > prev.date) map.set(ex.templateId, ex);
    });
    return map;
  }, [executions]);

  const getDueStatus = (tpl: InspectionTemplate) => {
    const last = latestExecutionByTpl.get(tpl.id);
    if (!last) return { state: 'NEVER' as const, label: 'Pendiente inicial', daysSince: null as number | null };
    const daysSince = Math.floor((Date.now() - new Date(last.date).getTime()) / 86400000);
    if (daysSince > tpl.frequencyDays) {
      return { state: 'OVERDUE' as const, label: `Vencida (+${daysSince - tpl.frequencyDays} d)`, daysSince };
    }
    if (daysSince >= tpl.frequencyDays - 2) {
      return { state: 'SOON' as const, label: `Próxima (${tpl.frequencyDays - daysSince} d)`, daysSince };
    }
    return { state: 'OK' as const, label: `Al día (hace ${daysSince} d)`, daysSince };
  };

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return templates.filter(tpl => {
      if (!tpl.activo) return false;
      if (onlyMyAssigned && tpl.responsibleWorkerId && tpl.responsibleWorkerId !== currentWorker.id) {
        return false;
      }
      if (!q) return true;
      const m = getResolvedMachine(tpl);
      return (
        tpl.title.toLowerCase().includes(q) ||
        tpl.code.toLowerCase().includes(q) ||
        (tpl.componentName || '').toLowerCase().includes(q) ||
        (m?.name || '').toLowerCase().includes(q) ||
        (m?.companyCode || '').toLowerCase().includes(q)
      );
    });
  }, [templates, searchQuery, onlyMyAssigned, currentWorker.id, getResolvedMachine]);

  const startExecution = (tpl: InspectionTemplate) => {
    setRunningTemplate(tpl);
    setExecDate(new Date().toISOString().split('T')[0]);
    setExecGeneralNotes('');
    setFeedbackMsg(null);
    // CRÍTICO: Nunca autocompletar puntos como realizados ni correctos; todos empiezan en NOT_CHECKED
    const initial: Record<string, InspectionResponseItem> = {};
    tpl.items
      .filter(it => it.activo)
      .forEach(it => {
        initial[it.id] = {
          itemId: it.id,
          itemLabel: it.label,
          status: 'NOT_CHECKED',
          observation: '',
          photoDataUrl: undefined
        };
      });
    setExecResponses(initial);
  };

  const updateItemStatus = (itemId: string, status: InspectionItemStatus) => {
    setExecResponses(prev => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        status,
        observation: status === 'ANOMALY' ? prev[itemId]?.observation || '' : ''
      }
    }));
  };

  const updateItemObservation = (itemId: string, observation: string) => {
    setExecResponses(prev => ({
      ...prev,
      [itemId]: { ...prev[itemId], observation }
    }));
  };

  const handlePhotoUpload = async (itemId: string, file?: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file);
      setExecResponses(prev => ({
        ...prev,
        [itemId]: { ...prev[itemId], photoDataUrl: dataUrl }
      }));
    } catch (e) {
      console.error('Error procesando foto:', e);
    }
  };

  const handleSubmitExecution = async () => {
    if (!runningTemplate) return;
    const responseList = Object.values(execResponses);
    const anomaliesWithoutNote = responseList.filter(
      r => r.status === 'ANOMALY' && !r.observation?.trim()
    );
    if (anomaliesWithoutNote.length > 0) {
      setFeedbackMsg(
        `Indique una observación breve en las ${anomaliesWithoutNote.length} anomalía(s) marcada(s) antes de guardar.`
      );
      return;
    }

    setSavingExecution(true);
    setFeedbackMsg(null);
    try {
      const matchedMachine = getResolvedMachine(runningTemplate);
      const completedCount = responseList.filter(r => r.status !== 'NOT_CHECKED').length;
      const anomaliesCount = responseList.filter(r => r.status === 'ANOMALY').length;

      const saved = await saveInspectionExecution({
        templateId: runningTemplate.id,
        machineId: runningTemplate.machineId || matchedMachine?.id || null,
        componentId: runningTemplate.componentId || null,
        workerId: currentWorker.id,
        date: execDate,
        generalNotes: execGeneralNotes.trim() || undefined,
        anomaliesCount,
        completedCount,
        totalItems: responseList.length,
        responses: responseList
      });

      setExecutions(prev => [saved, ...prev]);
      setRunningTemplate(null);
      setActiveTab('HISTORY');
      setExpandedExecId(saved.id);
    } catch (err: any) {
      setFeedbackMsg(`Error al guardar la inspección: ${err?.message || 'Error desconocido'}`);
    } finally {
      setSavingExecution(false);
    }
  };

  const handleCreateActionFromAnomaly = async (
    exec: InspectionExecution,
    resp: InspectionResponseItem
  ) => {
    const tpl = templates.find(t => t.id === exec.templateId);
    const m = exec.machineId ? machinesMap.get(exec.machineId) : undefined;
    const label = m
      ? `${m.companyCode ? `[${m.companyCode}] ` : ''}${m.name}${tpl?.componentName ? ` — ${tpl.componentName}` : ''}`
      : tpl?.title || 'Equipo inspeccionado';
    try {
      await saveCorrectiveAction({
        title: `Anomalía inspección: ${resp.itemLabel.slice(0, 60)}`,
        machineId: exec.machineId || null,
        machineLabel: label,
        componentId: exec.componentId || null,
        problemDetected: `Detectado en inspección ${tpl?.code || ''} el ${exec.date}: ${resp.itemLabel}. Observación: ${resp.observation || 'Sin detalle'}.`,
        relatedLogIds: [],
        correctiveMeasure: 'Pendiente de definir actuación técnica por responsable de mantenimiento.',
        responsibleWorkerId: tpl?.responsibleWorkerId || currentWorker.id,
        metricType: 'BREAKDOWNS_PER_100H',
        trackingIndicator: 'Recurrencia de anomalías / averías asociadas',
        targetDescription: 'Eliminar anomalía detectada en próxima inspección',
        status: 'PENDIENTE',
        evaluationWindowDays: 60
      });
      setFeedbackMsg('Acción correctiva creada en el Plan de Mejora Continua.');
    } catch (e: any) {
      setFeedbackMsg(`No se pudo crear la acción correctiva: ${e?.message || 'Error'}`);
    }
  };

  const openTemplateEditor = (tpl?: InspectionTemplate) => {
    if (tpl) {
      setEditingTemplate(tpl);
      setTplTitle(tpl.title);
      setTplCode(tpl.code);
      setTplMachineId(tpl.machineId || getResolvedMachine(tpl)?.id || '');
      setTplComponentId(tpl.componentId || '');
      setTplComponentName(tpl.componentName || '');
      setTplFrequency(tpl.frequency);
      setTplResponsibleId(tpl.responsibleWorkerId || '');
      setTplContextNote(tpl.contextNote || '');
      setTplItemsText(tpl.items.map(i => i.label).join('\n'));
    } else {
      setEditingTemplate({
        id: '',
        code: `CHK-${Date.now().toString().slice(-4)}`,
        machineMatchHint: '',
        title: '',
        frequency: 'MENSUAL',
        frequencyDays: 30,
        activo: true,
        items: []
      });
      setTplTitle('');
      setTplCode(`CHK-${Date.now().toString().slice(-4)}`);
      setTplMachineId('');
      setTplComponentId('');
      setTplComponentName('');
      setTplFrequency('MENSUAL');
      setTplResponsibleId('');
      setTplContextNote('');
      setTplItemsText('');
    }
  };

  const handleSaveTemplate = async () => {
    if (!editingTemplate || !tplTitle.trim()) return;
    setSavingTemplate(true);
    try {
      const m = machinesMap.get(tplMachineId);
      const lines = tplItemsText
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean);
      const saved = await saveInspectionTemplate({
        id: editingTemplate.id || undefined,
        code: tplCode.trim() || `CHK-${Date.now().toString().slice(-4)}`,
        machineId: tplMachineId || null,
        machineMatchHint: m?.companyCode || m?.name || editingTemplate.machineMatchHint || tplTitle.trim(),
        componentId: tplComponentId || null,
        componentName: tplComponentName.trim() || undefined,
        title: tplTitle.trim(),
        contextNote: tplContextNote.trim() || undefined,
        frequency: tplFrequency,
        frequencyDays: FREQUENCY_DAYS[tplFrequency],
        responsibleWorkerId: tplResponsibleId || null,
        activo: true,
        items: lines.map((label, idx) => ({
          id: editingTemplate.items[idx]?.id || `item-${idx + 1}`,
          templateId: editingTemplate.id || tplCode,
          orderIndex: idx + 1,
          label,
          activo: true
        }))
      });
      setTemplates(prev => {
        const exists = prev.some(t => t.id === saved.id || t.code === saved.code);
        return exists ? prev.map(t => (t.id === saved.id || t.code === saved.code ? saved : t)) : [saved, ...prev];
      });
      setEditingTemplate(null);
    } catch (err: any) {
      setFeedbackMsg(`Error guardando checklist: ${err?.message || 'Error'}`);
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleSaveComponent = async () => {
    if (!compMachineId || !compName.trim()) return;
    setSavingComp(true);
    try {
      const saved = await saveMachineComponent({
        machineId: compMachineId,
        code: compCode.trim() || undefined,
        name: compName.trim(),
        description: compDesc.trim() || undefined,
        activo: true
      });
      setComponents(prev => [saved, ...prev]);
      setShowCompModal(false);
      setCompCode('');
      setCompName('');
      setCompDesc('');
    } catch (err: any) {
      setFeedbackMsg(`Error guardando componente: ${err?.message || 'Error'}`);
    } finally {
      setSavingComp(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 min-h-screen">
      {/* Header */}
      <div className="bg-white px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <button
            onClick={runningTemplate ? () => setRunningTemplate(null) : onBack}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="font-bold text-base sm:text-lg text-slate-900 flex items-center gap-2 leading-tight">
              <ClipboardCheck className="text-emerald-600" size={20} />
              {runningTemplate ? runningTemplate.title : 'Inspecciones de Fiabilidad'}
            </h2>
            <p className="text-xs text-slate-500">
              Módulo independiente del mantenimiento programado · Checklists por máquina y componente crítico
            </p>
          </div>
        </div>

        {!runningTemplate && (
          <div className="flex items-center gap-2">
            {isManager && (
              <button
                onClick={() => openTemplateEditor()}
                className="px-3 py-1.5 text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 rounded-lg flex items-center gap-1.5"
              >
                <Plus size={14} /> Nuevo checklist
              </button>
            )}
            <button
              onClick={loadData}
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        )}
      </div>

      <div className="p-4 sm:p-6 max-w-6xl mx-auto w-full space-y-5">
        {/* Aviso obligatorio de seguridad y manual del fabricante */}
        <div className="bg-slate-900 text-slate-100 rounded-xl px-4 py-3 text-xs flex items-start gap-3">
          <ShieldAlert size={18} className="text-amber-400 shrink-0 mt-0.5" />
          <div>
            <strong className="text-white">Seguridad y especificaciones técnicas:</strong> Todas las inspecciones deben
            realizarse exclusivamente en condiciones seguras (equipo detenido/consignado cuando proceda) y siguiendo las
            instrucciones y tolerancias del manual técnico del fabricante.
          </div>
        </div>

        {schemaNotice && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
            <Info size={16} className="shrink-0 mt-0.5 text-amber-600" />
            <span>{schemaNotice}</span>
          </div>
        )}

        {feedbackMsg && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 text-xs text-blue-900 flex items-center justify-between">
            <span>{feedbackMsg}</span>
            <button onClick={() => setFeedbackMsg(null)} className="text-blue-600 hover:text-blue-900">
              <X size={14} />
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center text-slate-400">
            <Loader2 className="animate-spin text-emerald-600 mb-3" size={36} />
            <p className="text-xs font-semibold uppercase tracking-wider">Cargando inspecciones de fiabilidad...</p>
          </div>
        ) : runningTemplate ? (
          /* ===================== EJECUCIÓN DE CHECKLIST (4 ESTADOS EXACTOS) ===================== */
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  {runningTemplate.code} · {runningTemplate.title}
                </p>
                {runningTemplate.componentName && (
                  <p className="text-xs text-emerald-700 font-semibold mt-0.5">
                    Componente individualizado: {runningTemplate.componentName}
                  </p>
                )}
                {runningTemplate.contextNote && (
                  <p className="text-[11px] text-slate-500 mt-1">{runningTemplate.contextNote}</p>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400">Fecha</label>
                  <input
                    type="date"
                    value={execDate}
                    onChange={e => setExecDate(e.target.value)}
                    className="border border-slate-300 rounded-lg px-2.5 py-1.5 font-semibold text-slate-800"
                  />
                </div>
                <div className="text-right">
                  <span className="block text-[10px] font-bold uppercase text-slate-400">Inspector</span>
                  <span className="font-bold text-slate-800">{currentWorker.name}</span>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              {runningTemplate.items
                .filter(it => it.activo)
                .map((item, idx) => {
                  const resp = execResponses[item.id] || {
                    itemId: item.id,
                    itemLabel: item.label,
                    status: 'NOT_CHECKED' as InspectionItemStatus
                  };
                  return (
                    <div
                      key={item.id}
                      className={`bg-white border rounded-xl p-4 space-y-3 ${
                        resp.status === 'ANOMALY'
                          ? 'border-red-300 bg-red-50/20'
                          : resp.status === 'OK'
                          ? 'border-emerald-200'
                          : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-semibold text-slate-900">
                          <span className="font-mono text-slate-400 mr-2">{idx + 1}.</span>
                          {item.label}
                        </p>
                      </div>

                      {/* Exactamente 4 estados */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <button
                          type="button"
                          onClick={() => updateItemStatus(item.id, 'OK')}
                          className={`py-2.5 px-3 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 transition-colors ${
                            resp.status === 'OK'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-emerald-50'
                          }`}
                        >
                          <CheckCircle2 size={15} /> Correcto
                        </button>
                        <button
                          type="button"
                          onClick={() => updateItemStatus(item.id, 'ANOMALY')}
                          className={`py-2.5 px-3 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 transition-colors ${
                            resp.status === 'ANOMALY'
                              ? 'bg-red-600 text-white border-red-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-red-50'
                          }`}
                        >
                          <AlertTriangle size={15} /> Anomalía
                        </button>
                        <button
                          type="button"
                          onClick={() => updateItemStatus(item.id, 'NOT_CHECKED')}
                          className={`py-2.5 px-3 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 transition-colors ${
                            resp.status === 'NOT_CHECKED'
                              ? 'bg-slate-700 text-white border-slate-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <HelpCircle size={15} /> No comprobado
                        </button>
                        <button
                          type="button"
                          onClick={() => updateItemStatus(item.id, 'NOT_APPLICABLE')}
                          className={`py-2.5 px-3 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 transition-colors ${
                            resp.status === 'NOT_APPLICABLE'
                              ? 'bg-slate-500 text-white border-slate-500'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <MinusCircle size={15} /> No aplica
                        </button>
                      </div>

                      {/* Solo pedir observación + foto opcional cuando existe anomalía */}
                      {resp.status === 'ANOMALY' && (
                        <div className="pt-2 border-t border-red-200/70 space-y-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-red-800 mb-1">
                              Observación de la anomalía *
                            </label>
                            <textarea
                              rows={2}
                              value={resp.observation || ''}
                              onChange={e => updateItemObservation(item.id, e.target.value)}
                              placeholder="Describa brevemente la anomalía detectada, ubicación o urgencia..."
                              className="w-full border border-red-300 rounded-lg p-2.5 text-xs bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-400"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                              <Camera size={14} />
                              {resp.photoDataUrl ? 'Cambiar foto opcional' : 'Adjuntar foto (opcional)'}
                              <input
                                type="file"
                                accept="image/*"
                                capture="environment"
                                className="hidden"
                                onChange={e => handlePhotoUpload(item.id, e.target.files?.[0])}
                              />
                            </label>
                            {resp.photoDataUrl && (
                              <div className="flex items-center gap-2">
                                <img
                                  src={resp.photoDataUrl}
                                  alt="Anomalía"
                                  className="w-12 h-12 object-cover rounded border border-slate-200"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExecResponses(prev => ({
                                      ...prev,
                                      [item.id]: { ...prev[item.id], photoDataUrl: undefined }
                                    }))
                                  }
                                  className="text-[11px] text-red-600 hover:underline"
                                >
                                  Quitar foto
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <label className="block text-xs font-bold text-slate-700">
                Notas generales de la inspección (opcional)
              </label>
              <textarea
                rows={2}
                value={execGeneralNotes}
                onChange={e => setExecGeneralNotes(e.target.value)}
                placeholder="Condiciones del equipo, recomendaciones o seguimiento..."
                className="w-full border border-slate-200 rounded-lg p-2.5 text-xs text-slate-800"
              />
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <span className="text-xs text-slate-500">
                  Comprobados:{' '}
                  <strong className="font-mono text-slate-900">
                    {Object.values(execResponses).filter(r => r.status !== 'NOT_CHECKED').length}/
                    {Object.values(execResponses).length}
                  </strong>{' '}
                  · Anomalías:{' '}
                  <strong className="font-mono text-red-600">
                    {Object.values(execResponses).filter(r => r.status === 'ANOMALY').length}
                  </strong>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRunningTemplate(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmitExecution}
                    disabled={savingExecution}
                    className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {savingExecution ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                    Guardar inspección
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ===================== VISTA PRINCIPAL DE CHECKLISTS / HISTORIAL / COMPONENTES ===================== */
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
                <button
                  onClick={() => setActiveTab('CHECKLISTS')}
                  className={`px-3.5 py-1.5 rounded-md transition-colors ${
                    activeTab === 'CHECKLISTS' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Checklists activos ({templates.filter(t => t.activo).length})
                </button>
                <button
                  onClick={() => setActiveTab('HISTORY')}
                  className={`px-3.5 py-1.5 rounded-md transition-colors flex items-center gap-1.5 ${
                    activeTab === 'HISTORY' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <History size={13} /> Historial ({executions.length})
                </button>
                {isManager && (
                  <button
                    onClick={() => setActiveTab('COMPONENTS')}
                    className={`px-3.5 py-1.5 rounded-md transition-colors flex items-center gap-1.5 ${
                      activeTab === 'COMPONENTS' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Layers size={13} /> Componentes ({components.length})
                  </button>
                )}
              </div>

              {activeTab === 'CHECKLISTS' && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Buscar máquina, código o componente..."
                    className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs bg-white w-56"
                  />
                  <label className="flex items-center gap-1.5 text-xs text-slate-600 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyMyAssigned}
                      onChange={e => setOnlyMyAssigned(e.target.checked)}
                    />
                    Solo asignadas a mí
                  </label>
                </div>
              )}
            </div>

            {activeTab === 'CHECKLISTS' && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredTemplates.map(tpl => {
                  const matchedMachine = getResolvedMachine(tpl);
                  const due = getDueStatus(tpl);
                  const lastExec = latestExecutionByTpl.get(tpl.id);
                  const respWorker = tpl.responsibleWorkerId ? workersMap.get(tpl.responsibleWorkerId) : undefined;

                  return (
                    <div
                      key={tpl.id}
                      className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between space-y-3 hover:border-slate-300 transition-colors"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-slate-500">{tpl.code}</span>
                          <span
                            className={`text-[11px] font-bold ${
                              due.state === 'OVERDUE'
                                ? 'text-red-600'
                                : due.state === 'SOON'
                                ? 'text-amber-700'
                                : due.state === 'OK'
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {due.label}
                          </span>
                        </div>

                        <h3 className="text-sm font-bold text-slate-900 leading-snug">{tpl.title}</h3>

                        {tpl.componentName && (
                          <p className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200/70 rounded px-2 py-1">
                            Componente: {tpl.componentName}
                          </p>
                        )}

                        {tpl.contextNote && <p className="text-[11px] text-slate-500 leading-relaxed">{tpl.contextNote}</p>}

                        <div className="text-[11px] text-slate-600 space-y-0.5 pt-1 border-t border-slate-100">
                          <div>
                            Máquina vinculada:{' '}
                            <strong className="text-slate-800">
                              {matchedMachine
                                ? `${matchedMachine.companyCode ? `[${matchedMachine.companyCode}] ` : ''}${matchedMachine.name}`
                                : `${tpl.machineMatchHint} (pendiente enlazar)`}
                            </strong>
                          </div>
                          <div>
                            Periodicidad: <strong className="text-slate-800">{tpl.frequency}</strong> · Puntos:{' '}
                            <strong className="font-mono">{tpl.items.filter(i => i.activo).length}</strong>
                          </div>
                          <div>
                            Responsable: <strong className="text-slate-800">{respWorker?.name || 'Sin asignar'}</strong>
                          </div>
                          {lastExec && (
                            <div className="text-slate-500">
                              Última: {lastExec.date} ({lastExec.anomaliesCount} anomalías)
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-2">
                        <button
                          onClick={() => startExecution(tpl)}
                          className="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors"
                        >
                          Realizar inspección
                        </button>
                        {isManager && (
                          <button
                            onClick={() => openTemplateEditor(tpl)}
                            className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200"
                            title="Configurar periodicidad, responsable y puntos"
                          >
                            <Edit3 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {activeTab === 'HISTORY' && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {executions.length === 0 ? (
                  <div className="p-12 text-center text-xs text-slate-400">
                    Todavía no hay inspecciones de fiabilidad registradas. Seleccione un checklist para realizar la primera.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {executions.map(ex => {
                      const tpl = templates.find(t => t.id === ex.templateId);
                      const w = workersMap.get(ex.workerId);
                      const isOpen = expandedExecId === ex.id;
                      return (
                        <div key={ex.id} className="p-4">
                          <div
                            onClick={() => setExpandedExecId(isOpen ? null : ex.id)}
                            className="flex flex-wrap items-center justify-between gap-3 cursor-pointer"
                          >
                            <div>
                              <div className="text-sm font-bold text-slate-900">
                                {tpl?.title || 'Inspección registrada'}
                              </div>
                              <div className="text-xs text-slate-500">
                                {ex.date} · Realizada por <strong>{w?.name || 'Trabajador'}</strong> · Comprobados{' '}
                                <span className="font-mono">
                                  {ex.completedCount}/{ex.totalItems}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-3 text-xs font-bold">
                              {ex.anomaliesCount > 0 ? (
                                <span className="text-red-600">{ex.anomaliesCount} anomalía(s)</span>
                              ) : (
                                <span className="text-emerald-700">Sin anomalías</span>
                              )}
                              <span className="text-slate-400">{isOpen ? 'Ocultar' : 'Ver detalle'}</span>
                            </div>
                          </div>

                          {isOpen && (
                            <div className="mt-4 pt-3 border-t border-slate-100 space-y-2.5 text-xs">
                              {ex.generalNotes && (
                                <p className="text-slate-600 bg-slate-50 p-2.5 rounded-lg">
                                  <strong>Notas generales:</strong> {ex.generalNotes}
                                </p>
                              )}
                              {ex.responses.map((r, idx) => (
                                <div
                                  key={`${ex.id}-${r.itemId}-${idx}`}
                                  className={`p-3 rounded-lg border ${
                                    r.status === 'ANOMALY'
                                      ? 'bg-red-50/40 border-red-200'
                                      : 'bg-slate-50/60 border-slate-200'
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-800">{r.itemLabel}</span>
                                    <span
                                      className={`font-bold ${
                                        r.status === 'OK'
                                          ? 'text-emerald-700'
                                          : r.status === 'ANOMALY'
                                          ? 'text-red-600'
                                          : 'text-slate-500'
                                      }`}
                                    >
                                      {r.status === 'OK'
                                        ? 'Correcto'
                                        : r.status === 'ANOMALY'
                                        ? 'Anomalía'
                                        : r.status === 'NOT_CHECKED'
                                        ? 'No comprobado'
                                        : 'No aplica'}
                                    </span>
                                  </div>
                                  {r.observation && (
                                    <p className="text-red-900 mt-1.5">{r.observation}</p>
                                  )}
                                  {r.photoDataUrl && (
                                    <img
                                      src={r.photoDataUrl}
                                      alt="Evidencia anomalía"
                                      className="mt-2 max-h-48 rounded-lg border border-slate-200"
                                    />
                                  )}
                                  {r.status === 'ANOMALY' && isManager && (
                                    <div className="mt-2">
                                      <button
                                        onClick={() => handleCreateActionFromAnomaly(ex, r)}
                                        className="px-2.5 py-1 text-[11px] font-bold bg-slate-900 text-white rounded hover:bg-slate-800 inline-flex items-center gap-1"
                                      >
                                        <Wrench size={12} /> Crear acción correctiva
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'COMPONENTS' && isManager && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Componentes individualizados de maquinaria</h3>
                    <p className="text-xs text-slate-500">
                      Permite dar seguimiento específico a subconjuntos dentro de equipos genéricos (p. ej. Cinta nº 5
                      alimentación HP100 bajo «Cintas transportadoras» Canto Rodado, independiente de CT-5).
                    </p>
                  </div>
                  <button
                    onClick={() => setShowCompModal(true)}
                    className="px-3 py-1.5 text-xs font-bold bg-slate-900 text-white rounded-lg flex items-center gap-1"
                  >
                    <Plus size={14} /> Nuevo componente
                  </button>
                </div>

                {components.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 space-y-1">
                    <p>
                      Al ejecutar el script SQL de migración en Supabase se creará automáticamente{' '}
                      <strong>Cinta nº 5 alimentación HP100</strong> bajo la máquina genérica{' '}
                      <strong>Cintas transportadoras</strong> (Canto Rodado).
                    </p>
                    <p>También puede añadir nuevos componentes manualmente desde el botón superior.</p>
                  </div>
                ) : (
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                        <th className="py-2.5 px-4 font-semibold">Código</th>
                        <th className="py-2.5 px-4 font-semibold">Componente</th>
                        <th className="py-2.5 px-4 font-semibold">Máquina padre</th>
                        <th className="py-2.5 px-4 font-semibold">Descripción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {components.map(c => {
                        const m = machinesMap.get(c.machineId);
                        return (
                          <tr key={c.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono font-semibold text-slate-700">{c.code || '—'}</td>
                            <td className="py-2.5 px-4 font-bold text-slate-900">{c.name}</td>
                            <td className="py-2.5 px-4 text-slate-700">
                              {m ? `${m.companyCode ? `[${m.companyCode}] ` : ''}${m.name}` : 'Máquina'}
                            </td>
                            <td className="py-2.5 px-4 text-slate-500">{c.description || '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal edición/creación plantilla checklist */}
      {editingTemplate && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">Configurar Checklist de Inspección</h3>
              <button onClick={() => setEditingTemplate(null)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Código</label>
                  <input
                    value={tplCode}
                    onChange={e => setTplCode(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg p-2 font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Título del checklist *</label>
                  <input
                    value={tplTitle}
                    onChange={e => setTplTitle(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg p-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Máquina vinculada</label>
                  <select
                    value={tplMachineId}
                    onChange={e => setTplMachineId(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white"
                  >
                    <option value="">Seleccionar máquina...</option>
                    {machines.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.companyCode ? `[${m.companyCode}] ` : ''}
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Componente (opcional)</label>
                  <input
                    value={tplComponentName}
                    onChange={e => setTplComponentName(e.target.value)}
                    placeholder="Ej. Cinta nº 5 alimentación HP100"
                    className="w-full border border-slate-300 rounded-lg p-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Periodicidad</label>
                  <select
                    value={tplFrequency}
                    onChange={e => setTplFrequency(e.target.value as InspectionFrequency)}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white"
                  >
                    <option value="SEMANAL">Semanal (7 días)</option>
                    <option value="QUINCENAL">Quincenal (15 días)</option>
                    <option value="MENSUAL">Mensual (30 días)</option>
                    <option value="TRIMESTRAL">Trimestral (90 días)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Responsable asignado</label>
                  <select
                    value={tplResponsibleId}
                    onChange={e => setTplResponsibleId(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white"
                  >
                    <option value="">Sin asignar (cualquier perfil autorizado)</option>
                    {workers
                      .filter(w => w.activo !== false)
                      .map(w => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.role})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nota técnica de contexto</label>
                <input
                  value={tplContextNote}
                  onChange={e => setTplContextNote(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Puntos de comprobación (uno por línea)
                </label>
                <textarea
                  rows={7}
                  value={tplItemsText}
                  onChange={e => setTplItemsText(e.target.value)}
                  placeholder="Estado visible de latiguillos y manguitos..."
                  className="w-full border border-slate-300 rounded-lg p-2 font-sans"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setEditingTemplate(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveTemplate}
                disabled={savingTemplate}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1.5 disabled:opacity-50"
              >
                {savingTemplate ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Guardar checklist
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal nuevo componente */}
      {showCompModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">Añadir Componente de Máquina</h3>
              <button onClick={() => setShowCompModal(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Máquina padre *</label>
                <select
                  value={compMachineId}
                  onChange={e => setCompMachineId(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2 bg-white"
                >
                  <option value="">Seleccionar...</option>
                  {machines.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.companyCode ? `[${m.companyCode}] ` : ''}
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Código interno</label>
                <input
                  value={compCode}
                  onChange={e => setCompCode(e.target.value)}
                  placeholder="Ej. CR-CINTA5-HP100"
                  className="w-full border border-slate-300 rounded-lg p-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nombre del componente *</label>
                <input
                  value={compName}
                  onChange={e => setCompName(e.target.value)}
                  placeholder="Ej. Cinta nº 5 alimentación HP100"
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Descripción técnica</label>
                <textarea
                  rows={2}
                  value={compDesc}
                  onChange={e => setCompDesc(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setShowCompModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveComponent}
                disabled={savingComp || !compMachineId || !compName.trim()}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 rounded-lg disabled:opacity-50"
              >
                Guardar componente
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
