import React, { useState, useEffect, useMemo } from 'react';
import { getAllMachines, getWorkers, getServiceProviders, saveOperationLog } from '../../services/db';
import { generateMaintenanceReportPDF } from '../../services/pdf';
import { sendEmail } from '../../services/api';
import { sendWhatsAppMessage, formatMaintenanceAlert } from '../../services/whatsapp';
import { Machine, MaintenanceDefinition, Worker, ServiceProvider } from '../../types';
import {
    ArrowLeft, Loader2, AlertTriangle, CheckCircle2, BellRing,
    LayoutGrid, CalendarClock, Info, Send, MessageSquare, ChevronRight,
    Ban, FastForward, X, Save, Check
} from 'lucide-react';
import { EditMachineForm } from './EditMachineForm';

interface Props {
    onBack: () => void;
    currentUser?: Worker | null;
}

interface MaintenanceAuditItem {
    machine: Machine;
    def: MaintenanceDefinition;
    isOverdue: boolean;
    isWarning: boolean;
    proximity: number;
    sortValue: number;
}

const getTodayInputValue = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const ScheduledMaintenanceReport: React.FC<Props> = ({ onBack, currentUser }) => {
    const [machines, setMachines] = useState<Machine[]>([]);
    const [workers, setWorkers] = useState<Worker[]>([]);
    const [providers, setProviders] = useState<ServiceProvider[]>([]);
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [sendingWhatsapp, setSendingWhatsapp] = useState<string | null>(null);
    const [selectedMachineForFicha, setSelectedMachineForFicha] = useState<Machine | null>(null);
    const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

    // Modal Omitir Mantenimiento
    const [omittingItem, setOmittingItem] = useState<MaintenanceAuditItem | null>(null);
    const [omitDate, setOmitDate] = useState(getTodayInputValue());
    const [omitHours, setOmitHours] = useState<number>(0);
    const [omitReason, setOmitReason] = useState('');
    const [savingAction, setSavingAction] = useState(false);

    // Modal Registrar / Adelantar Mantenimiento
    const [registeringItem, setRegisteringItem] = useState<MaintenanceAuditItem | null>(null);
    const [regDate, setRegDate] = useState(getTodayInputValue());
    const [regHours, setRegHours] = useState<number>(0);
    const [regProviderId, setRegProviderId] = useState('');
    const [regReason, setRegReason] = useState('');
    const [regMaterials, setRegMaterials] = useState('');

    useEffect(() => {
        loadData();
    }, []);

    const loadData = async () => {
        setLoading(true);
        try {
            const [machinesData, workersData, providersData] = await Promise.all([
                getAllMachines(true),
                getWorkers(false),
                getServiceProviders()
            ]);
            const sorted = machinesData.sort((a, b) => (a.companyCode || a.name).localeCompare(b.companyCode || b.name));
            setMachines(sorted);
            setWorkers(workersData);
            setProviders(providersData);
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    const resolveAdminWorkerId = (): string => {
        if (currentUser?.id) return currentUser.id;
        const adminWorker = workers.find(w => w.role?.toLowerCase() === 'admin' && w.activo !== false)
            || workers.find(w => w.role?.toLowerCase() === 'admin')
            || workers[0];
        return adminWorker?.id || '';
    };

    const showFeedback = (msg: string) => {
        setFeedbackMsg(msg);
        setTimeout(() => setFeedbackMsg(null), 4000);
    };

    const today = useMemo(() => {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        return d;
    }, []);

    const flattenedMaintenance = useMemo(() => {
        const list: MaintenanceAuditItem[] = [];
        machines.forEach(machine => {
            machine.maintenanceDefs.forEach(def => {
                let isOverdue = false;
                let isWarning = false;
                let proximity = 0;
                let sortValue = 0;

                if (def.maintenanceType === 'DATE') {
                    const nextDate = def.nextDate ? new Date(def.nextDate) : null;
                    if (nextDate) {
                        const d = new Date(nextDate);
                        d.setHours(0, 0, 0, 0);
                        const diffTime = d.getTime() - today.getTime();
                        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                        isOverdue = diffDays <= 0;
                        isWarning = diffDays > 0 && diffDays <= 15;
                        proximity = diffDays;
                        sortValue = diffDays * 10; // 1 day = 10 hours for sorting
                    } else {
                        proximity = 999999;
                        sortValue = 999999;
                    }
                } else {
                    const remaining = def.remainingHours ?? 0;
                    isOverdue = remaining <= 0;
                    isWarning = remaining > 0 && remaining <= (def.warningHours || 0);
                    proximity = remaining;
                    sortValue = remaining;
                }

                list.push({ machine, def, isOverdue, isWarning, proximity, sortValue });
            });
        });

        return list.sort((a, b) => {
            if (a.isOverdue && !b.isOverdue) return -1;
            if (!a.isOverdue && b.isOverdue) return 1;
            if (a.isWarning && !b.isWarning) return -1;
            if (!a.isWarning && b.isWarning) return 1;
            return a.sortValue - b.sortValue;
        });
    }, [machines, today]);

    const summary = useMemo(() => {
        const total = flattenedMaintenance.length;
        const overdue = flattenedMaintenance.filter(i => i.isOverdue).length;
        const warning = flattenedMaintenance.filter(i => i.isWarning).length;
        return { total, overdue, warning };
    }, [flattenedMaintenance]);

    const handleSendReport = async () => {
        if (sending) return;
        if (!confirm("¿Desea enviar la auditoría integral de preventivos a aridos@marraque.es?")) return;

        setSending(true);
        try {
            const pdfBase64 = generateMaintenanceReportPDF(machines, summary);
            const res = await sendEmail(
                ['aridos@marraque.es'],
                `Auditoría Preventivos - ${new Date().toLocaleDateString()}`,
                `<p>Se adjunta el informe detallado de mantenimientos programados (Horas y Fechas) de la flota.</p><p><b>Resumen actual:</b> ${summary.overdue} vencidos, ${summary.warning} en preaviso.</p>`,
                pdfBase64,
                `Auditoria_Preventivos_${new Date().toISOString().split('T')[0]}.pdf`
            );

            if (res.success) {
                alert("Informe enviado con éxito a aridos@marraque.es");
            } else {
                alert("Error al enviar el email: " + res.error);
            }
        } catch (e) {
            console.error(e);
            alert("Error crítico al generar o enviar el informe.");
        } finally {
            setSending(false);
        }
    };

    const handleSendWhatsApp = async (machine: Machine, def: MaintenanceDefinition) => {
        const responsible = workers.find(w => w.id === machine.responsibleWorkerId);
        if (!responsible || !responsible.phone) {
            alert("La máquina no tiene un responsable con teléfono asignado.");
            return;
        }

        setSendingWhatsapp(`${machine.id}-${def.id}`);
        const message = formatMaintenanceAlert(responsible, machine, def);
        const res = await sendWhatsAppMessage(responsible.phone, message);
        
        if (res.success) alert(`WhatsApp enviado a ${responsible.name}`);
        else alert("Error al enviar WhatsApp.");
        setSendingWhatsapp(null);
    };

    const openOmitModal = (item: MaintenanceAuditItem) => {
        setOmittingItem(item);
        setOmitDate(getTodayInputValue());
        setOmitHours(item.machine.currentHours);
        setOmitReason('');
    };

    const handleConfirmOmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!omittingItem || savingAction) return;
        if (!omittingItem.def.id) {
            alert("La tarea no dispone de identificador válido.");
            return;
        }
        const workerId = resolveAdminWorkerId();
        if (!workerId) {
            alert("No se ha encontrado un usuario administrador válido para registrar la omisión.");
            return;
        }

        setSavingAction(true);
        try {
            const cleanReason = omitReason.trim();
            await saveOperationLog({
                date: new Date(`${omitDate}T12:00:00`),
                workerId,
                machineId: omittingItem.machine.id,
                hoursAtExecution: Number(omitHours),
                type: 'SCHEDULED',
                maintenanceDefId: omittingItem.def.id,
                maintenanceType: 'OTHER',
                description: `NO REALIZADO - OMITIDO POR EL ADMINISTRADOR (${omittingItem.def.name})${cleanReason ? ` | Motivo: ${cleanReason}` : ''}`,
                materials: 'Estado: No realizado (omitido por el administrador)'
            });

            const machineLabel = omittingItem.machine.name;
            const taskLabel = omittingItem.def.name;
            setOmittingItem(null);
            await loadData();
            showFeedback(`Mantenimiento "${taskLabel}" de ${machineLabel} omitido y registrado como no realizado.`);
        } catch (err: any) {
            console.error(err);
            alert(err?.message || "Error al omitir el mantenimiento.");
        } finally {
            setSavingAction(false);
        }
    };

    const openRegisterModal = (item: MaintenanceAuditItem) => {
        setRegisteringItem(item);
        setRegDate(getTodayInputValue());
        setRegHours(item.machine.currentHours);
        setRegProviderId('');
        setRegReason('');
        setRegMaterials('');
    };

    const handleConfirmRegister = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!registeringItem || savingAction) return;
        if (!registeringItem.def.id) {
            alert("La tarea no dispone de identificador válido.");
            return;
        }
        const workerId = resolveAdminWorkerId();
        if (!workerId) {
            alert("No se ha encontrado un usuario administrador válido.");
            return;
        }

        const isEarlyAdvance = !registeringItem.isOverdue && !registeringItem.isWarning;
        const cleanReason = regReason.trim();

        setSavingAction(true);
        try {
            await saveOperationLog({
                date: new Date(`${regDate}T12:00:00`),
                workerId,
                machineId: registeringItem.machine.id,
                hoursAtExecution: Number(regHours),
                type: 'SCHEDULED',
                maintenanceDefId: registeringItem.def.id,
                maintenanceType: 'OTHER',
                repairerId: regProviderId || undefined,
                description: isEarlyAdvance
                    ? `ADELANTADO POR EL ADMINISTRADOR (Criterio Técnico): ${registeringItem.def.name}${cleanReason ? ` | Motivo: ${cleanReason}` : ''}`
                    : `${registeringItem.def.name}${cleanReason ? ` | ${cleanReason}` : ''}`,
                materials: regMaterials.trim() || undefined
            });

            const machineLabel = registeringItem.machine.name;
            const taskLabel = registeringItem.def.name;
            setRegisteringItem(null);
            await loadData();
            showFeedback(
                isEarlyAdvance
                    ? `Mantenimiento adelantado "${taskLabel}" registrado en ${machineLabel}. Próximo ciclo recalculado.`
                    : `Mantenimiento "${taskLabel}" registrado correctamente en ${machineLabel}.`
            );
        } catch (err: any) {
            console.error(err);
            alert(err?.message || "Error al registrar el mantenimiento.");
        } finally {
            setSavingAction(false);
        }
    };

    if (selectedMachineForFicha) {
        return (
            <div className="animate-in fade-in duration-300">
                <EditMachineForm 
                    machine={selectedMachineForFicha}
                    onBack={() => setSelectedMachineForFicha(null)}
                    onSuccess={() => {
                        setSelectedMachineForFicha(null);
                        loadData();
                    }}
                />
            </div>
        );
    }

    if (loading) return (
        <div className="p-10 flex flex-col items-center justify-center min-h-[400px] text-slate-400">
            <Loader2 className="animate-spin mb-4 text-blue-600" size={48} />
            <p className="font-black uppercase text-xs tracking-widest">Generando auditoría técnica...</p>
        </div>
    );

    const isRegisterAdvance = registeringItem ? (!registeringItem.isOverdue && !registeringItem.isWarning) : false;

    return (
        <div className="space-y-6 pb-20 animate-in fade-in duration-500">
            <div className="flex items-center justify-between border-b pb-4 bg-white p-4 rounded-xl shadow-sm">
                <div className="flex items-center gap-2">
                    <button type="button" onClick={onBack} className="text-slate-500 hover:text-slate-700 transition-colors">
                        <ArrowLeft size={24} />
                    </button>
                    <div>
                        <h3 className="text-xl font-black text-slate-800 tracking-tight leading-none">Control Preventivo</h3>
                        <p className="text-[10px] font-bold text-red-600 uppercase mt-1 tracking-widest flex items-center gap-1">
                            <CalendarClock size={10}/> Auditoría de Mantenimientos
                        </p>
                    </div>
                </div>
                <button 
                    onClick={handleSendReport}
                    disabled={sending}
                    className="p-3 bg-slate-900 text-white rounded-xl shadow-lg hover:bg-black transition-all disabled:opacity-50"
                    title="Enviar informe PDF por correo"
                >
                    {sending ? <Loader2 className="animate-spin" size={20}/> : <Send size={20}/>}
                </button>
            </div>

            {feedbackMsg && (
                <div className="mx-1 bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-sm animate-in fade-in">
                    <Check size={16} className="text-emerald-600 shrink-0" />
                    <span>{feedbackMsg}</span>
                </div>
            )}

            {/* Panel de Resumen Semafórico */}
            <div className="grid grid-cols-3 gap-3 px-1">
                <div className="bg-red-50 border-2 border-red-100 p-3 rounded-2xl text-center shadow-sm">
                    <div className="text-red-600 font-black text-2xl">{summary.overdue}</div>
                    <div className="text-[8px] font-black text-red-400 uppercase">Vencidos</div>
                </div>
                <div className="bg-amber-50 border-2 border-amber-100 p-3 rounded-2xl text-center shadow-sm">
                    <div className="text-amber-600 font-black text-2xl">{summary.warning}</div>
                    <div className="text-[8px] font-black text-amber-400 uppercase">Preaviso</div>
                </div>
                <div className="bg-slate-900 p-3 rounded-2xl text-center shadow-sm">
                    <div className="text-white font-black text-2xl">{summary.total}</div>
                    <div className="text-[8px] font-black text-slate-400 uppercase">Total</div>
                </div>
            </div>

            {/* LISTADO UNIFICADO DE MANTENIMIENTOS */}
            <div className="space-y-4">
                <h4 className="flex items-center gap-2 text-slate-800 font-black text-sm uppercase tracking-tight px-2">
                    <LayoutGrid size={18} className="text-blue-600" /> Listado de Intervenciones
                </h4>
                <div className="space-y-3 px-1">
                    {flattenedMaintenance.map((item) => {
                        const { machine, def, isOverdue, isWarning, proximity } = item;
                        const isDate = def.maintenanceType === 'DATE';
                        const canAdvanceEarly = !isOverdue && !isWarning;
                        
                        return (
                            <div key={def.id} className={`bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden ${isOverdue ? 'border-l-4 border-l-red-500' : isWarning ? 'border-l-4 border-l-amber-500' : ''}`}>
                                <div className="p-4 flex justify-between items-start gap-3">
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                                            <span className="font-bold text-blue-600">
                                                {machine.companyCode ? `[${machine.companyCode}] ` : ''}{machine.name}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setSelectedMachineForFicha(machine)}
                                                className="inline-flex items-center justify-center w-5 h-5 bg-yellow-400 hover:bg-yellow-500 text-slate-950 font-black rounded shadow-xs transition-all hover:scale-110 active:scale-95 border border-yellow-500/50"
                                                title="Ver ficha de la máquina"
                                            >
                                                <ChevronRight size={14} className="stroke-[3]" />
                                            </button>
                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter">
                                                • {isDate ? 'Calendario' : 'Horas'}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className={`w-2 h-2 rounded-full shrink-0 ${isOverdue ? 'bg-red-500 animate-pulse' : isWarning ? 'bg-amber-500' : 'bg-green-500'}`}></span>
                                            <h5 className="font-black text-slate-700 text-xs uppercase">{def.name}</h5>
                                        </div>
                                        {def.tasks && <p className="text-[9px] text-slate-400 mt-1 ml-4 italic line-clamp-1">{def.tasks}</p>}
                                        {isDate && def.nextDate && (
                                            <p className="text-[9px] text-slate-400 mt-0.5 ml-4">Vence: <span className="font-bold text-slate-600">{new Date(def.nextDate).toLocaleDateString()}</span></p>
                                        )}
                                    </div>
                                    <div className="text-right flex items-center gap-2 shrink-0">
                                        <div>
                                            <p className="text-[7px] font-black text-slate-400 uppercase">{isDate ? 'Días Restantes' : 'Horas Restantes'}</p>
                                            <p className={`text-xs font-mono font-black ${isOverdue ? 'text-red-600' : isWarning ? 'text-amber-600' : 'text-green-600'}`}>
                                                {isDate ? (isOverdue ? 'VENCIDO' : `${proximity} Días`) : `${proximity}h`}
                                            </p>
                                        </div>
                                        <div className={`p-2 rounded-xl ${isOverdue ? 'bg-red-100 text-red-600' : isWarning ? 'bg-amber-100 text-amber-600' : 'bg-green-100 text-green-600'}`}>
                                            {isOverdue ? <AlertTriangle size={18}/> : isWarning ? <BellRing size={18}/> : <CheckCircle2 size={18}/>}
                                        </div>
                                    </div>
                                </div>

                                {/* Barra de Acciones del Administrador */}
                                <div className="px-4 py-2.5 bg-slate-50/80 border-t border-slate-100 flex items-center justify-end gap-2 flex-wrap">
                                    {(isOverdue || isWarning) && (
                                        <button
                                            type="button"
                                            onClick={() => handleSendWhatsApp(machine, def)}
                                            disabled={sendingWhatsapp === `${machine.id}-${def.id}`}
                                            className="px-2.5 py-1.5 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-all disabled:opacity-50 text-[10px] font-black uppercase flex items-center gap-1"
                                            title="Reenviar WhatsApp al responsable"
                                        >
                                            {sendingWhatsapp === `${machine.id}-${def.id}` ? (
                                                <Loader2 className="animate-spin" size={13} />
                                            ) : (
                                                <MessageSquare size={13} />
                                            )}
                                            <span>Aviso</span>
                                        </button>
                                    )}

                                    <button
                                        type="button"
                                        onClick={() => openRegisterModal(item)}
                                        className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase flex items-center gap-1 transition-all ${
                                            canAdvanceEarly
                                                ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm'
                                                : 'bg-slate-800 hover:bg-black text-white shadow-sm'
                                        }`}
                                        title={canAdvanceEarly ? 'Registrar mantenimiento adelantado antes de su vencimiento' : 'Registrar mantenimiento como realizado'}
                                    >
                                        {canAdvanceEarly ? <FastForward size={13} /> : <CheckCircle2 size={13} />}
                                        <span>{canAdvanceEarly ? 'Adelantar' : 'Registrar'}</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => openOmitModal(item)}
                                        className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[10px] font-black uppercase flex items-center gap-1 transition-all"
                                        title="Omitir este ciclo y registrar como no realizado"
                                    >
                                        <Ban size={13} />
                                        <span>Omitir</span>
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {machines.every(m => m.maintenanceDefs.length === 0) && (
                <div className="py-20 text-center opacity-30 flex flex-col items-center gap-4">
                    <Info size={64} className="text-slate-300"/>
                    <p className="font-black uppercase tracking-widest text-[10px]">Sin planes preventivos configurados</p>
                </div>
            )}

            {/* MODAL: OMITIR MANTENIMIENTO (NO REALIZADO) */}
            {omittingItem && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden border border-slate-100">
                        <div className="bg-rose-700 text-white p-4 flex justify-between items-center">
                            <h4 className="font-bold flex items-center gap-2 text-sm uppercase">
                                <Ban size={18} /> Omitir Mantenimiento
                            </h4>
                            <button type="button" onClick={() => setOmittingItem(null)} disabled={savingAction}>
                                <X size={20} />
                            </button>
                        </div>
                        <form onSubmit={handleConfirmOmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
                            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                                <p className="text-xs font-black text-blue-700">
                                    {omittingItem.machine.companyCode ? `[${omittingItem.machine.companyCode}] ` : ''}{omittingItem.machine.name}
                                </p>
                                <p className="text-sm font-black text-slate-800 uppercase mt-0.5">{omittingItem.def.name}</p>
                                <p className="text-[10px] font-bold text-slate-500 mt-1">
                                    Estado actual: {omittingItem.def.maintenanceType === 'DATE'
                                        ? (omittingItem.isOverdue ? 'Vencido por calendario' : `${omittingItem.proximity} días restantes`)
                                        : `${omittingItem.proximity}h restantes`}
                                </p>
                            </div>

                            <div className="bg-rose-50 border border-rose-200 p-3 rounded-xl text-[11px] text-rose-800 font-medium">
                                Quedará registrado en el histórico como <b>NO REALIZADO - OMITIDO POR EL ADMINISTRADOR</b> y el contador preventivo se reiniciará para el siguiente ciclo.
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Fecha *</label>
                                    <input
                                        type="date"
                                        required
                                        value={omitDate}
                                        onChange={e => setOmitDate(e.target.value)}
                                        className="w-full p-2.5 border border-slate-300 rounded-xl font-bold text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Horas Máquina *</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        required
                                        min={omittingItem.machine.currentHours}
                                        value={omitHours}
                                        onChange={e => setOmitHours(Number(e.target.value))}
                                        className="w-full p-2.5 border border-slate-300 rounded-xl font-bold text-sm"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Motivo de la Omisión (Opcional)</label>
                                <textarea
                                    rows={3}
                                    value={omitReason}
                                    onChange={e => setOmitReason(e.target.value)}
                                    placeholder="Ej. Realizado junto con otra reparación, máquina parada esta campaña..."
                                    className="w-full p-3 border border-slate-300 rounded-xl text-sm"
                                />
                            </div>

                            <div className="flex gap-2 pt-2">
                                <button
                                    type="button"
                                    disabled={savingAction}
                                    onClick={() => setOmittingItem(null)}
                                    className="flex-1 py-3 font-bold text-slate-600 bg-slate-100 rounded-xl text-xs uppercase"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingAction}
                                    className="flex-1 py-3 font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl flex items-center justify-center gap-2 text-xs uppercase disabled:opacity-50"
                                >
                                    {savingAction ? <Loader2 className="animate-spin" size={16} /> : <Ban size={16} />}
                                    {savingAction ? 'Registrando...' : 'Confirmar Omisión'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL: REGISTRAR O ADELANTAR MANTENIMIENTO */}
            {registeringItem && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden border border-slate-100">
                        <div className={`text-white p-4 flex justify-between items-center ${isRegisterAdvance ? 'bg-indigo-700' : 'bg-slate-800'}`}>
                            <h4 className="font-bold flex items-center gap-2 text-sm uppercase">
                                {isRegisterAdvance ? <FastForward size={18} /> : <CheckCircle2 size={18} />}
                                {isRegisterAdvance ? 'Adelantar Mantenimiento' : 'Registrar Mantenimiento'}
                            </h4>
                            <button type="button" onClick={() => setRegisteringItem(null)} disabled={savingAction}>
                                <X size={20} />
                            </button>
                        </div>
                        <form onSubmit={handleConfirmRegister} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
                            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                                <p className="text-xs font-black text-blue-700">
                                    {registeringItem.machine.companyCode ? `[${registeringItem.machine.companyCode}] ` : ''}{registeringItem.machine.name}
                                </p>
                                <p className="text-sm font-black text-slate-800 uppercase mt-0.5">{registeringItem.def.name}</p>
                                {registeringItem.def.tasks && (
                                    <p className="text-[11px] text-slate-600 mt-1.5 bg-white p-2 rounded-lg border border-slate-100">
                                        {registeringItem.def.tasks}
                                    </p>
                                )}
                            </div>

                            {isRegisterAdvance && (
                                <div className="bg-indigo-50 border border-indigo-200 p-3 rounded-xl text-[11px] text-indigo-800 font-medium">
                                    <b>Adelanto por criterio técnico:</b> Faltan todavía{' '}
                                    <b>
                                        {registeringItem.def.maintenanceType === 'DATE'
                                            ? `${registeringItem.proximity} días`
                                            : `${registeringItem.proximity}h`}
                                    </b>{' '}
                                    para su vencimiento. Al confirmar, se registrará como realizado y el nuevo ciclo partirá desde las horas/fecha indicadas.
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Fecha Ejecución *</label>
                                    <input
                                        type="date"
                                        required
                                        value={regDate}
                                        onChange={e => setRegDate(e.target.value)}
                                        className="w-full p-2.5 border border-slate-300 rounded-xl font-bold text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Horas al Ejecutar *</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        required
                                        min={registeringItem.machine.currentHours}
                                        value={regHours}
                                        onChange={e => setRegHours(Number(e.target.value))}
                                        className="w-full p-2.5 border border-slate-300 rounded-xl font-bold text-sm"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Quién lo realiza *</label>
                                <select
                                    required
                                    value={regProviderId}
                                    onChange={e => setRegProviderId(e.target.value)}
                                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-bold text-sm"
                                >
                                    <option value="">-- Seleccionar --</option>
                                    {providers.map(p => (
                                        <option key={p.id} value={p.id}>{p.name}</option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
                                    {isRegisterAdvance ? 'Motivo Técnico del Adelanto *' : 'Observaciones (Opcional)'}
                                </label>
                                <textarea
                                    rows={2}
                                    required={isRegisterAdvance}
                                    value={regReason}
                                    onChange={e => setRegReason(e.target.value)}
                                    placeholder={isRegisterAdvance ? 'Ej. Aprovechar parada en taller, desgaste prematuro detectado...' : 'Notas adicionales...'}
                                    className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
                                />
                            </div>

                            <div>
                                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Materiales / Repuestos (Opcional)</label>
                                <textarea
                                    rows={2}
                                    value={regMaterials}
                                    onChange={e => setRegMaterials(e.target.value)}
                                    placeholder="Filtros, aceite, juntas..."
                                    className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
                                />
                            </div>

                            <div className="flex gap-2 pt-2">
                                <button
                                    type="button"
                                    disabled={savingAction}
                                    onClick={() => setRegisteringItem(null)}
                                    className="flex-1 py-3 font-bold text-slate-600 bg-slate-100 rounded-xl text-xs uppercase"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingAction}
                                    className={`flex-1 py-3 font-bold text-white rounded-xl flex items-center justify-center gap-2 text-xs uppercase disabled:opacity-50 ${
                                        isRegisterAdvance ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-slate-900 hover:bg-black'
                                    }`}
                                >
                                    {savingAction ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
                                    {savingAction ? 'Guardando...' : isRegisterAdvance ? 'Confirmar Adelanto' : 'Confirmar Registro'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};
