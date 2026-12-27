import React, { useState, useEffect } from 'react';
import { 
  Worker, Machine, CostCenter, OperationType, OperationLog, 
  CPDailyReport, PersonalReport, CRDailyReport 
} from './types';

// Servicios
import { 
  saveOperationLog, saveCPReport, saveCRReport, syncPendingData, 
  savePersonalReport, getWorkers, calculateAndSyncMachineStatus
} from './services/db';
import { checkPRLThresholds } from './services/notifications';
import { getQueue } from './services/offlineQueue';
import { sendCPTriggerEmails } from './services/cpReportEmails';
import { checkAndSendMonthlyFleetReports } from './services/automation';
import { setReliabilitySession, clearReliabilitySession } from './services/reliabilityDb';

// Iconos
import { 
  LayoutDashboard, CheckCircle2, DatabaseZap, Menu, X, Factory, 
  Truck, Settings, TrendingUp, WifiOff, RefreshCcw, LogOut, 
  SearchCheck, LayoutGrid, ChevronDown, ChevronUp, Fuel, 
  Database, Users, Wrench, Droplet, MessageSquare, Loader2, 
  FileText, BarChart3, CalendarClock, Coins, Clock, Calculator, 
  Plus, Search, ArrowLeft, Printer, Play, User, ShieldCheck,
  Activity, ClipboardCheck, Target, Droplets
} from 'lucide-react';

/* --- COMPONENTES DE USUARIO Y MANTENIMIENTO --- */
// Added missing component imports
import { Login } from './components/Login';
import { MachineSelector } from './components/MachineSelector';
import { MainMenu } from './components/MainMenu';

// Added missing form imports
import { LevelsForm } from './components/forms/LevelsForm';
import { BreakdownForm } from './components/forms/BreakdownForm';
import { MaintenanceForm } from './components/forms/MaintenanceForm';
import { ScheduledMaintenanceForm } from './components/forms/ScheduledMaintenanceForm';
import { RefuelingForm } from './components/forms/RefuelingForm';

// Added missing role-specific component imports
import { WorkerSelection } from './components/personal/WorkerSelection';
import { PersonalReportForm } from './components/personal/PersonalReportForm';
import { CPSelection } from './components/cp/CPSelection';
import { DailyReportForm } from './components/cp/DailyReportForm';
import { CRSelection } from './components/cr/CRSelection';
import { DailyReportFormCR } from './components/cr/DailyReportFormCR';

// Componentes Admin
import { CreateCenterForm } from './components/admin/CreateCenterForm';
import { CreateMachineForm } from './components/admin/CreateMachineForm';
import { EditMachineForm } from './components/admin/EditMachineForm';
import { MachineLogsViewer } from './components/admin/MachineLogsViewer';
import { DailyAuditViewer } from './components/admin/DailyAuditViewer';
import { WorkerManager } from './components/admin/WorkerManager';
import { ProviderManager } from './components/admin/ProviderManager';
import { SubCenterManager } from './components/admin/SubCenterManager';
import { WeeklyPlanning } from './components/admin/WeeklyPlanning';
import { ProductionDashboard } from './components/admin/ProductionDashboard';
import { DatabaseDiagnostics } from './components/admin/DatabaseDiagnostics';
import { FuelReportViewer } from './components/admin/FuelReportViewer';
import { FluidReportViewer } from './components/admin/FluidReportViewer';
import { WhatsAppConfig } from './components/admin/WhatsAppConfig';
import { ScheduledMaintenanceReport } from './components/admin/ScheduledMaintenanceReport';
import { CostDistributionReport } from './components/admin/CostDistributionReport';
import { WorkerHoursDistributionReport } from './components/admin/WorkerHoursDistributionReport';
import { SpecificCostRulesManager } from './components/admin/SpecificCostRulesManager';
import { FuelCostDistributionReport } from './components/admin/FuelCostDistributionReport';
import { MaintenanceResponsiblesReport } from './components/admin/MaintenanceResponsiblesReport';
import { EngineerDashboard } from './components/engineer/EngineerDashboard';
import { ReliabilityDashboard } from './components/admin/ReliabilityDashboard';
import { ReliabilityInspections } from './components/admin/ReliabilityInspections';
import { ContinuousImprovementPlan } from './components/admin/ContinuousImprovementPlan';
import { FluidAnomaliesDashboard } from './components/admin/FluidAnomaliesDashboard';
import { DataQualityDashboard } from './components/admin/DataQualityDashboard';

enum ViewState {
  LOGIN,
  WORKER_SELECTION,
  PERSONAL_REPORT,
  CP_SELECTION,
  CP_DAILY_REPORT,
  CR_SELECTION,
  CR_DAILY_REPORT,
  CONTEXT_SELECTION,
  ACTION_MENU,
  FORM,
  // Admin Views
  ADMIN_CREATE_CENTER,
  ADMIN_MANAGE_SUBCENTERS,
  ADMIN_CREATE_MACHINE,
  ADMIN_SELECT_MACHINE_TO_EDIT,
  ADMIN_EDIT_MACHINE,
  ADMIN_VIEW_LOGS,
  ADMIN_DAILY_AUDIT,
  ADMIN_CP_PLANNING,
  ADMIN_PRODUCTION_DASHBOARD,
  ADMIN_MANAGE_WORKERS,
  ADMIN_MANAGE_PROVIDERS,
  ADMIN_DIAGNOSTICS,
  ADMIN_FUEL_REPORT,
  ADMIN_FLUID_REPORT,
  ADMIN_WHATSAPP_CONFIG,
  ADMIN_MAINTENANCE_REPORT,
  ADMIN_COST_DISTRIBUTION,
  ADMIN_WORKER_HOURS_DISTRIBUTION,
  ADMIN_SPECIFIC_COSTS,
  ADMIN_FUEL_RATIO_DISTRIBUTION,
  ADMIN_MAINTENANCE_RESPONSIBLES,
  ADMIN_RELIABILITY_DASHBOARD,
  ADMIN_RELIABILITY_INSPECTIONS,
  ADMIN_IMPROVEMENT_PLAN,
  ADMIN_FLUID_ANOMALIES,
  ADMIN_DATA_QUALITY,
  ENGINEER_DASHBOARD
}

type MenuCategory = 'datos' | 'produccion' | 'costes' | 'fiabilidad' | 'informes' | 'config' | null;

const App: React.FC = () => {
  const [viewState, setViewState] = useState<ViewState>(ViewState.LOGIN);
  const [currentUser, setCurrentUser] = useState<Worker | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [selectedContext, setSelectedContext] = useState<{ machine: Machine, center: CostCenter } | null>(null);
  const [machineToEdit, setMachineToEdit] = useState<Machine | null>(null);
  const [selectedAction, setSelectedAction] = useState<OperationType | null>(null);
  const [successMsg, setSuccessMsg] = useState('');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingItems, setPendingItems] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [openCategory, setOpenCategory] = useState<MenuCategory>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const handleStatusChange = () => setIsOnline(navigator.onLine);
    const checkQueue = () => setPendingItems(getQueue().length);
    window.addEventListener('online', handleStatusChange);
    window.addEventListener('offline', handleStatusChange);
    const interval = setInterval(checkQueue, 3000);
    checkQueue();
    return () => {
      window.removeEventListener('online', handleStatusChange);
      window.removeEventListener('offline', handleStatusChange);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const role = currentUser?.role?.toLowerCase();
    if (role === 'admin' || role === 'ingeniero' || role === 'prevencion') {
      checkPRLThresholds();
    }
  }, [currentUser]);

  useEffect(() => {
    if (isOnline) {
      checkAndSendMonthlyFleetReports(currentUser?.role);
    }
  }, [isOnline, currentUser]);

  const handleLogin = (worker: Worker, pin: string) => {
    setReliabilitySession(worker.id, pin, worker.role);
    setCurrentUser(worker);
    const role = worker.role?.toLowerCase();
    if (role === 'admin' || role === 'superadmin') setViewState(ViewState.CONTEXT_SELECTION);
    else if (role === 'cp') setViewState(ViewState.CP_SELECTION);
    else if (role === 'cr') setViewState(ViewState.CR_SELECTION);
    else if (role === 'ingeniero' || role === 'prevencion') setViewState(ViewState.ENGINEER_DASHBOARD);
    else setViewState(ViewState.WORKER_SELECTION);
  };

  const handleLogout = () => {
    clearReliabilitySession();
    setCurrentUser(null); 
    setViewState(ViewState.LOGIN); 
    setIsMenuOpen(false); 
    setOpenCategory(null); 
  };

  const navigateBack = () => {
    if (viewState === ViewState.FORM) {
      setViewState(ViewState.ACTION_MENU);
      return;
    }
    if (viewState === ViewState.ACTION_MENU) {
      setViewState(ViewState.CONTEXT_SELECTION);
      return;
    }

    if (isUserAdmin && viewState !== ViewState.CONTEXT_SELECTION) {
      setViewState(ViewState.CONTEXT_SELECTION);
      return;
    }

    const role = currentUser?.role?.toLowerCase();
    if (role === 'cp') setViewState(ViewState.CP_SELECTION);
    else if (role === 'cr') setViewState(ViewState.CR_SELECTION);
    else if (role === 'ingeniero' || role === 'prevencion') {
      if (viewState === ViewState.ENGINEER_DASHBOARD) setViewState(ViewState.LOGIN);
      else setViewState(ViewState.ENGINEER_DASHBOARD);
    }
    else setViewState(ViewState.WORKER_SELECTION);
  };

  const isUserAdmin =
    currentUser?.role?.toLowerCase() === 'admin' ||
    currentUser?.role?.toLowerCase() === 'superadmin';

  const isWideAnalyticalView =
    viewState === ViewState.ADMIN_RELIABILITY_DASHBOARD ||
    viewState === ViewState.ADMIN_PRODUCTION_DASHBOARD ||
    viewState === ViewState.ADMIN_RELIABILITY_INSPECTIONS ||
    viewState === ViewState.ADMIN_IMPROVEMENT_PLAN ||
    viewState === ViewState.ADMIN_FLUID_ANOMALIES ||
    viewState === ViewState.ADMIN_DATA_QUALITY;

  // --- HANDLERS DE PERSISTENCIA ---

  const handlePersonalReportSubmit = async (data: Omit<PersonalReport, 'id'>) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await savePersonalReport(data);
      setSuccessMsg('Reporte Guardado ✅');
      setTimeout(() => { 
        setSuccessMsg(''); 
        navigateBack(); 
        setIsSubmitting(false);
      }, 1500);
    } catch (e: any) { 
      setIsSubmitting(false);
      alert(e.message); 
    }
  };

  const handleCPReportSubmit = async (data: Omit<CPDailyReport, 'id'>) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await saveCPReport(data);
      // Generar y enviar los 3 correos (Rendimiento Plantas PDF, Auditoría Diaria y Gasoil Acumulado Mes)
      if (isOnline) {
          await sendCPTriggerEmails(data, currentUser?.name || '');
      }
      setSuccessMsg('Parte Cantera Guardado ✅');
      setTimeout(() => { 
        setSuccessMsg(''); 
        setViewState(ViewState.CP_SELECTION); 
        setIsSubmitting(false);
      }, 2000);
    } catch (e: any) { 
      setIsSubmitting(false);
      alert(e.message); 
    }
  };

  const handleCRReportSubmit = async (data: Omit<CRDailyReport, 'id'>) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await saveCRReport(data);
      setSuccessMsg('Parte Rodado Guardado ✅');
      setTimeout(() => { 
        setSuccessMsg(''); 
        setViewState(ViewState.CR_SELECTION); 
        setIsSubmitting(false);
      }, 2000);
    } catch (e: any) { 
      setIsSubmitting(false);
      alert(e.message); 
    }
  };

  const handleFormSubmit = async (data: Partial<OperationLog>) => {
    if (!currentUser || !selectedContext || !selectedAction || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const logData: Omit<OperationLog, 'id'> = { 
        date: selectedDate, 
        workerId: currentUser.id, 
        machineId: selectedContext.machine.id, 
        type: selectedAction, 
        hoursAtExecution: data.hoursAtExecution || selectedContext.machine.currentHours, 
        ...data 
      };
      await saveOperationLog(logData);
      
      // REFRESH: Actualizamos el estado de la máquina en el contexto local
      try {
        const updatedMachine = await calculateAndSyncMachineStatus(selectedContext.machine);
        setSelectedContext({ ...selectedContext, machine: updatedMachine });
      } catch (err) {
        console.error("Error al refrescar estado de máquina:", err);
      }

      setSuccessMsg('Registro Correcto');
      setTimeout(() => { 
        setSuccessMsg(''); 
        setViewState(ViewState.ACTION_MENU); 
        setSelectedAction(null); 
        setIsSubmitting(false);
      }, 2000);
    } catch (e: any) { 
      setIsSubmitting(false);
      alert("Error al guardar: " + e.message); 
    }
  };

  const handleForceSync = async () => {
    if (!isOnline) { alert("No hay conexión."); return; }
    setIsSyncing(true);
    const res = await syncPendingData();
    setIsSyncing(false);
    setPendingItems(getQueue().length);
    if (res.synced > 0) {
      setSuccessMsg(`${res.synced} sincronizados.`);
      setTimeout(() => setSuccessMsg(''), 2000);
    }
  };

  if (viewState === ViewState.LOGIN) return <Login onLogin={handleLogin} />;

  return (
    <div className={`min-h-screen flex flex-col ${isWideAnalyticalView ? 'max-w-6xl' : 'max-w-lg'} mx-auto bg-slate-50 shadow-xl relative overflow-x-hidden print:max-w-none print:bg-white print:p-0 transition-[max-width] duration-200`}>
      <header className="bg-slate-800 text-white shadow-lg sticky top-0 z-20 print:hidden">
        {(!isOnline || pendingItems > 0) && (
          <div className={`text-white text-[10px] text-center p-2 font-black uppercase flex items-center justify-between px-4 ${isOnline ? 'bg-orange-500' : 'bg-red-600'}`}>
            <div className="flex items-center gap-2">
              {!isOnline ? <WifiOff size={12} /> : <DatabaseZap size={12} />} 
              <span>{!isOnline ? 'Modo Offline' : 'Pendiente'}: {pendingItems}</span>
            </div>
            {isOnline && pendingItems > 0 && (
              <button onClick={handleForceSync} disabled={isSyncing} className="bg-white/20 px-2 py-0.5 rounded border border-white/30 flex items-center gap-1">
                <RefreshCcw size={10} className={isSyncing ? 'animate-spin' : ''} /> {isSyncing ? 'Enviando...' : 'Sincronizar'}
              </button>
            )}
          </div>
        )}

        <div className="p-4 flex justify-between items-center relative">
          <div className="flex flex-col">
            <h1 className="font-black text-lg flex items-center gap-2 text-white leading-none">
              <LayoutDashboard className="w-5 h-5 text-red-500" /> ARIDOS MARRAQUE
            </h1>
            <span className="text-[10px] font-bold text-slate-400 mt-1 uppercase tracking-widest">Panel de Gestión Integral</span>
          </div>
          
          <div className="flex items-center gap-2">
            {isUserAdmin ? (
              <button onClick={() => setIsMenuOpen(!isMenuOpen)} className={`p-2 rounded-lg transition-all ${isMenuOpen ? 'bg-red-600 text-white' : 'bg-slate-700 text-slate-300'}`}>
                {isMenuOpen ? <X size={20} /> : <Menu size={20} />}
              </button>
            ) : (
              <button onClick={handleLogout} className="p-2 bg-slate-700 text-slate-300 rounded-lg hover:text-white transition-colors">
                <LogOut size={20} />
              </button>
            )}
            {viewState !== ViewState.WORKER_SELECTION && viewState !== ViewState.CP_SELECTION && viewState !== ViewState.CR_SELECTION && viewState !== ViewState.CONTEXT_SELECTION && (
               <button onClick={navigateBack} className="text-[10px] font-black uppercase bg-slate-600 px-3 py-2 rounded-lg border border-slate-500">Volver</button>
            )}
          </div>
        </div>
        
        {/* SIDEBAR / DROPDOWN MENU ADMIN */}
        {isMenuOpen && isUserAdmin && (
          <div className="absolute top-full right-0 w-80 bg-white shadow-2xl rounded-bl-3xl overflow-y-auto max-h-[85vh] border-l border-b border-slate-200 z-30">
            {/* CATEGORÍA: DATOS MAESTROS */}
            <div className="border-b border-slate-100">
              <button onClick={() => setOpenCategory(openCategory === 'datos' ? null : 'datos')} className={`w-full px-5 py-4 flex items-center justify-between transition-colors ${openCategory === 'datos' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}>
                <div className="flex items-center gap-3">
                  <DatabaseZap className={`w-5 h-5 ${openCategory === 'datos' ? 'text-blue-400' : 'text-blue-600'}`} />
                  <span className="text-xs font-black uppercase tracking-tight">Estructura y Equipos</span>
                </div>
                {openCategory === 'datos' ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
              {openCategory === 'datos' && (
                <div className="bg-slate-50 divide-y divide-slate-100">
                  <button onClick={() => { setViewState(ViewState.ADMIN_MANAGE_WORKERS); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Users size={14} className="text-blue-400" /> Plantilla Personal</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_CREATE_CENTER); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Factory size={14} className="text-blue-400" /> Centros de Coste</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_MANAGE_SUBCENTERS); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><LayoutGrid size={14} className="text-blue-400" /> Subcentros / Plantas</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_MANAGE_PROVIDERS); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Truck size={14} className="text-blue-400" /> Gestión de Proveedores</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_CREATE_MACHINE); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Truck size={14} className="text-blue-400" /> Alta de Maquinaria</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_SELECT_MACHINE_TO_EDIT); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Settings size={14} className="text-blue-400" /> Editar Maquinaria</button>
                </div>
              )}
            </div>

            {/* CATEGORÍA: REPARTO DE COSTES */}
            <div className="border-b border-slate-100">
              <button onClick={() => setOpenCategory(openCategory === 'costes' ? null : 'costes')} className={`w-full px-5 py-4 flex items-center justify-between transition-colors ${openCategory === 'costes' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}>
                <div className="flex items-center gap-3">
                  <Coins className={`w-5 h-5 ${openCategory === 'costes' ? 'text-green-400' : 'text-green-600'}`} />
                  <span className="text-xs font-black uppercase tracking-tight">Reparto de Costes</span>
                </div>
                {openCategory === 'costes' ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
              {openCategory === 'costes' && (
                <div className="bg-slate-50 divide-y divide-slate-100">
                  <button onClick={() => { setViewState(ViewState.ADMIN_SPECIFIC_COSTS); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Calculator size={14} className="text-green-500" /> Reglas Costes Específicos</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_COST_DISTRIBUTION); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Fuel size={14} className="text-green-500" /> Gasoil (Matriz Diaria)</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_FUEL_RATIO_DISTRIBUTION); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><TrendingUp size={14} className="text-green-500" /> Gasoil (Reparto Ratios)</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_WORKER_HOURS_DISTRIBUTION); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Clock size={14} className="text-green-500" /> Horas y Costes Personal</button>
                </div>
              )}
            </div>

            {/* CATEGORÍA: FIABILIDAD Y MEJORA */}
            <div className="border-b border-slate-100">
              <button onClick={() => setOpenCategory(openCategory === 'fiabilidad' ? null : 'fiabilidad')} className={`w-full px-5 py-4 flex items-center justify-between transition-colors ${openCategory === 'fiabilidad' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}>
                <div className="flex items-center gap-3">
                  <Activity className={`w-5 h-5 ${openCategory === 'fiabilidad' ? 'text-red-400' : 'text-red-600'}`} />
                  <span className="text-xs font-black uppercase tracking-tight">Fiabilidad y Mejora</span>
                </div>
                {openCategory === 'fiabilidad' ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
              {openCategory === 'fiabilidad' && (
                <div className="bg-slate-50 divide-y divide-slate-100">
                  <button onClick={() => { setViewState(ViewState.ADMIN_RELIABILITY_DASHBOARD); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-black text-red-700 hover:bg-white flex items-center gap-2"><Activity size={14} /> Fiabilidad y Mantenimiento</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_RELIABILITY_INSPECTIONS); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-700 hover:bg-white flex items-center gap-2"><ClipboardCheck size={14} className="text-emerald-600" /> Inspecciones de Fiabilidad</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_IMPROVEMENT_PLAN); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-700 hover:bg-white flex items-center gap-2"><Target size={14} className="text-indigo-600" /> Plan de Mejora Continua</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_FLUID_ANOMALIES); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-700 hover:bg-white flex items-center gap-2"><Droplets size={14} className="text-sky-600" /> Consumos Anormales Fluidos</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_DATA_QUALITY); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-700 hover:bg-white flex items-center gap-2"><ShieldCheck size={14} className="text-teal-600" /> Calidad de los Datos</button>
                </div>
              )}
            </div>

            {/* CATEGORÍA: INFORMES Y AUDITORÍA */}
            <div className="border-b border-slate-100">
              <button onClick={() => setOpenCategory(openCategory === 'informes' ? null : 'informes')} className={`w-full px-5 py-4 flex items-center justify-between transition-colors ${openCategory === 'informes' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}>
                <div className="flex items-center gap-3">
                  <SearchCheck className={`w-5 h-5 ${openCategory === 'informes' ? 'text-indigo-400' : 'text-indigo-600'}`} />
                  <span className="text-xs font-black uppercase tracking-tight">Informes</span>
                </div>
                {openCategory === 'informes' ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
              {openCategory === 'informes' && (
                <div className="bg-slate-50 divide-y divide-slate-100">
                  <button onClick={() => { setViewState(ViewState.ADMIN_MAINTENANCE_REPORT); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-black text-red-600 hover:bg-white flex items-center gap-2"><CalendarClock size={14} /> Mantenimientos Programados</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_MAINTENANCE_RESPONSIBLES); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><User size={14} className="text-blue-500" /> Responsables de Mantenimiento</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_PRODUCTION_DASHBOARD); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-black text-amber-700 hover:bg-white flex items-center gap-2">Dashboards Rendimiento</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_DAILY_AUDIT); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-black text-indigo-700 hover:bg-white flex items-center gap-2">Auditoría de Partes</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_VIEW_LOGS); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2">Histórico de Registros</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_FUEL_REPORT); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Fuel size={14} /> Monitor de Gasoil</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_FLUID_REPORT); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Droplet size={14} /> Monitor de Fluidos</button>
                </div>
              )}
            </div>

            {/* CATEGORÍA: CONFIGURACIÓN */}
            <div className="border-b border-slate-100">
              <button onClick={() => setOpenCategory(openCategory === 'config' ? null : 'config')} className={`w-full px-5 py-4 flex items-center justify-between transition-colors ${openCategory === 'config' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}>
                <div className="flex items-center gap-3">
                  <Settings className={`w-5 h-5 ${openCategory === 'config' ? 'text-slate-400' : 'text-slate-500'}`} />
                  <span className="text-xs font-black uppercase tracking-tight">Sistema</span>
                </div>
                {openCategory === 'config' ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
              {openCategory === 'config' && (
                <div className="bg-slate-50 divide-y divide-slate-100">
                  <button onClick={() => { setViewState(ViewState.ENGINEER_DASHBOARD); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><ShieldCheck size={14} className="text-blue-500" /> Ingeniería y PRL</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_WHATSAPP_CONFIG); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><MessageSquare size={14} /> Canal WhatsApp</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_DIAGNOSTICS); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><Database size={14} /> Diagnóstico DB</button>
                  <button onClick={() => { setViewState(ViewState.ADMIN_CP_PLANNING); setIsMenuOpen(false); }} className="w-full text-left pl-14 py-3 text-xs font-bold text-slate-600 hover:bg-white flex items-center gap-2"><CalendarClock size={14} /> Plan Semanal Cantera</button>
                </div>
              )}
            </div>
            
            <div className="p-5 bg-slate-100">
              <button onClick={handleLogout} className="text-red-600 text-xs font-black uppercase w-full py-3 bg-white rounded-xl border border-red-100 shadow-sm flex items-center justify-center gap-2">
                <LogOut size={16} /> Salir del Sistema
              </button>
            </div>
          </div>
        )}
      </header>
      
      {isMenuOpen && <div className="fixed inset-0 bg-slate-900/60 z-10 backdrop-blur-sm print:hidden" onClick={() => setIsMenuOpen(false)}></div>}

      <main className={`flex-1 ${isWideAnalyticalView ? 'p-0' : 'p-4'} overflow-y-auto print:overflow-visible print:p-0`}>
        {successMsg && (
          <div className="flex flex-col items-center justify-center h-full text-green-600 animate-in zoom-in-95 duration-300 absolute inset-0 bg-white/95 z-50">
            <CheckCircle2 className="w-20 h-20 mb-6" />
            <h2 className="text-2xl font-black text-center px-10 uppercase tracking-tighter">{successMsg}</h2>
          </div>
        )}

        {/* --- VISTAS POR ROL --- */}
        {viewState === ViewState.WORKER_SELECTION && currentUser && (
            <WorkerSelection 
                workerName={currentUser.name} 
                onSelectMachines={() => setViewState(ViewState.CONTEXT_SELECTION)} 
                onSelectPersonalReport={() => setViewState(ViewState.PERSONAL_REPORT)} 
                onLogout={handleLogout} 
            />
        )}
        {viewState === ViewState.CP_SELECTION && currentUser && (
            <CPSelection 
                workerName={currentUser.name} 
                onSelectMaintenance={() => setViewState(ViewState.CONTEXT_SELECTION)} 
                onSelectProduction={() => setViewState(ViewState.CP_DAILY_REPORT)} 
                onSelectPersonalReport={() => setViewState(ViewState.PERSONAL_REPORT)} 
                onLogout={handleLogout} 
            />
        )}
        {viewState === ViewState.CR_SELECTION && currentUser && (
            <CRSelection 
                workerName={currentUser.name} 
                onSelectMaintenance={() => setViewState(ViewState.CONTEXT_SELECTION)} 
                onSelectProduction={() => setViewState(ViewState.CR_DAILY_REPORT)} 
                onSelectPersonalReport={() => setViewState(ViewState.PERSONAL_REPORT)} 
                onLogout={handleLogout} 
            />
        )}
        
        {/* --- FORMULARIOS ESPECIALISTAS --- */}
        {viewState === ViewState.PERSONAL_REPORT && currentUser && (
            <PersonalReportForm workerId={currentUser.id} onBack={navigateBack} onSubmit={handlePersonalReportSubmit} />
        )}
        {viewState === ViewState.CP_DAILY_REPORT && currentUser && (
            <DailyReportForm workerId={currentUser.id} onBack={() => setViewState(ViewState.CP_SELECTION)} onSubmit={handleCPReportSubmit} />
        )}
        {viewState === ViewState.CR_DAILY_REPORT && currentUser && (
            <DailyReportFormCR workerId={currentUser.id} onBack={() => setViewState(ViewState.CR_SELECTION)} onSubmit={handleCRReportSubmit} />
        )}

        {/* --- FLUJO MANTENIMIENTO --- */}
        {viewState === ViewState.CONTEXT_SELECTION && (
            <MachineSelector selectedDate={selectedDate} onChangeDate={setSelectedDate} onSelect={(m, c) => { setSelectedContext({machine: m, center: c}); setViewState(ViewState.ACTION_MENU); }} />
        )}
        {viewState === ViewState.ACTION_MENU && selectedContext && (
            <MainMenu machineName={selectedContext.machine.name} onSelect={(type) => { setSelectedAction(type); setViewState(ViewState.FORM); }} onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />
        )}

        {viewState === ViewState.FORM && selectedContext && selectedAction && (
          <div className="animate-in slide-in-from-right duration-500">
            {selectedAction === 'LEVELS' && <LevelsForm machine={selectedContext.machine} onSubmit={handleFormSubmit} onCancel={() => setViewState(ViewState.ACTION_MENU)}/>}
            {selectedAction === 'BREAKDOWN' && <BreakdownForm machine={selectedContext.machine} onSubmit={handleFormSubmit} onCancel={() => setViewState(ViewState.ACTION_MENU)}/>}
            {selectedAction === 'MAINTENANCE' && <MaintenanceForm machine={selectedContext.machine} onSubmit={handleFormSubmit} onCancel={() => setViewState(ViewState.ACTION_MENU)}/>}
            {selectedAction === 'SCHEDULED' && <ScheduledMaintenanceForm machine={selectedContext.machine} isAdmin={isUserAdmin} onSubmit={handleFormSubmit} onCancel={() => setViewState(ViewState.ACTION_MENU)}/>}
            {selectedAction === 'REFUELING' && <RefuelingForm machine={selectedContext.machine} onSubmit={handleFormSubmit} onCancel={() => setViewState(ViewState.ACTION_MENU)}/>}
          </div>
        )}

        {/* --- VISTAS ADMINISTRACIÓN --- */}
        {viewState === ViewState.ADMIN_MANAGE_WORKERS && <WorkerManager onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_CREATE_CENTER && <CreateCenterForm onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} onSuccess={() => setViewState(ViewState.CONTEXT_SELECTION)}/>}
        {viewState === ViewState.ADMIN_MANAGE_SUBCENTERS && <SubCenterManager onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_CREATE_MACHINE && <CreateMachineForm onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} onSuccess={() => setViewState(ViewState.CONTEXT_SELECTION)}/>}
        {viewState === ViewState.ADMIN_SELECT_MACHINE_TO_EDIT && (
          <div className="animate-in fade-in duration-500 space-y-4">
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-blue-100 flex items-center gap-3">
              <div className="p-2 bg-blue-50 text-blue-600 rounded-lg"><Settings size={20}/></div>
              <div>
                <h4 className="font-black text-slate-800 uppercase text-xs tracking-tight">Gestión de Fichas Técnicas</h4>
                <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Seleccione unidad para modificar sus parámetros</p>
              </div>
            </div>
            <MachineSelector selectedDate={selectedDate} onChangeDate={setSelectedDate} onSelect={(m) => { setMachineToEdit(m); setViewState(ViewState.ADMIN_EDIT_MACHINE); }} showInactive={true} />
          </div>
        )}
        {viewState === ViewState.ADMIN_EDIT_MACHINE && machineToEdit && <EditMachineForm machine={machineToEdit} onBack={() => setViewState(ViewState.ADMIN_SELECT_MACHINE_TO_EDIT)} onSuccess={() => setViewState(ViewState.CONTEXT_SELECTION)}/>}
        
        {/* Auditorías e Informes */}
        {viewState === ViewState.ADMIN_VIEW_LOGS && <MachineLogsViewer onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_DAILY_AUDIT && <DailyAuditViewer onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_CP_PLANNING && <WeeklyPlanning onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_PRODUCTION_DASHBOARD && <ProductionDashboard onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_MANAGE_PROVIDERS && <ProviderManager onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_FUEL_REPORT && <FuelReportViewer onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_FLUID_REPORT && <FluidReportViewer onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_WHATSAPP_CONFIG && <WhatsAppConfig onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_DIAGNOSTICS && <DatabaseDiagnostics onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_MAINTENANCE_REPORT && <ScheduledMaintenanceReport currentUser={currentUser} onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_MAINTENANCE_RESPONSIBLES && <MaintenanceResponsiblesReport onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ENGINEER_DASHBOARD && <EngineerDashboard onBack={navigateBack} />}
        
        {/* Reparto de Costes */}
        {viewState === ViewState.ADMIN_SPECIFIC_COSTS && <SpecificCostRulesManager onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_COST_DISTRIBUTION && <CostDistributionReport onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_FUEL_RATIO_DISTRIBUTION && <FuelCostDistributionReport onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_WORKER_HOURS_DISTRIBUTION && <WorkerHoursDistributionReport onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}

        {/* Fiabilidad, Inspecciones, Mejora Continua y Calidad de Datos */}
        {viewState === ViewState.ADMIN_RELIABILITY_DASHBOARD && <ReliabilityDashboard currentUser={currentUser} onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_RELIABILITY_INSPECTIONS && currentUser && <ReliabilityInspections currentWorker={currentUser} onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_IMPROVEMENT_PLAN && <ContinuousImprovementPlan onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_FLUID_ANOMALIES && <FluidAnomaliesDashboard onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
        {viewState === ViewState.ADMIN_DATA_QUALITY && <DataQualityDashboard onBack={() => setViewState(ViewState.CONTEXT_SELECTION)} />}
      </main>
    </div>
  );
}

export default App;
