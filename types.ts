
/**
 * GMAO Aridos Marraque - Types & Interfaces
 * Versión Integral: Mantenimiento, Producción y Prevención (PRL)
 */

// --- 1. ESTRUCTURA ORGANIZATIVA ---

export interface JobPosition {
  id: string;
  name: string;
  description?: string;
  requiredPPE?: string[]; // IDs de EPIs obligatorios
}

export interface CostCenter {
  id: string;
  name: string;
  companyCode?: string;
  selectableForReports?: boolean;
  location?: string;
  activo?: boolean;
}

export interface SubCenter {
  id: string;
  centerId: string;
  name: string;
  tracksProduction: boolean;
  productionField?: 'MACHACADORA' | 'MOLINOS' | 'LAVADO' | 'TRITURACION';
}

// --- 2. GESTIÓN DE PERSONAL Y PRL (PREVENCIÓN) ---

export type WorkerRole = 'admin' | 'worker' | 'cp' | 'cr' | 'reparador' | 'prevencion' | 'ingeniero';

export interface Worker {
  id: string;
  name: string;
  dni: string; 
  phone: string;
  email?: string;
  positionIds: string[];
  role: WorkerRole;
  activo?: boolean;
  expectedHours?: number; 
  requiresReport?: boolean; 
  
  // Datos de Prevención
  lastMedicalExam?: Date;
  nextMedicalExam?: Date;
  medicalAptitude?: 'APT' | 'APT_RESTRICTION' | 'NO_APT' | 'PENDING';
  lastPPEHandover?: Date;
  tallaRopa?: string;
  tallaCalzado?: string;
}

export interface PPEDelivery {
  id: string;
  workerId: string;
  date: Date;
  items: Array<{
    description: string;
    quantity: number;
    expiryDate?: Date;
  }>;
  signatureUrl?: string; 
}

export interface TrainingSession {
  id: string;
  title: string;
  date: Date;
  trainerName: string;
  durationHours: number;
  content: string;
  attendees: Array<{
    workerId: string;
    passed: boolean;
  }>;
}

// --- 3. GESTIÓN DOCUMENTAL (CALIDAD Y SEGURIDAD) ---

export type DocumentStatus = 'ACTIVE' | 'EXPIRED' | 'ARCHIVED' | 'PENDING_RENEWAL';

export interface BaseDocument {
  id: string;
  title: string;
  category: 'MAQUINA' | 'TRABAJADOR' | 'EMPRESA' | 'CENTRO' | 'PROYECTO';
  issueDate: Date;
  expiryDate?: Date;
  fileUrl?: string;
  status: DocumentStatus;
  notes?: string;
}

export interface WorkerDocument extends BaseDocument {
  workerId: string;
  docType: 'DNI' | 'CONTRATO' | 'CURSO_PRL' | 'APTITUD_MEDICA' | 'ENTREGA_EPI';
}

export interface MachineDocument extends BaseDocument {
  machineId: string;
  docType: 'SEGURO' | 'ITV' | 'FICHA_TECNICA' | 'CE' | 'MANUAL';
}

// --- 4. MANTENIMIENTO Y MAQUINARIA (GMAO) ---

export type MaintenancePeriod = 'HOURS' | 'DATE';

export interface MaintenanceDefinition {
  id?: string;
  machineId?: string;
  name: string;
  maintenanceType: MaintenancePeriod;
  intervalHours?: number;
  warningHours?: number;
  lastMaintenanceHours?: number | null;
  remainingHours?: number;
  intervalMonths?: number;
  nextDate?: Date;
  lastMaintenanceDate?: Date;
  tasks: string;
  pending?: boolean;
  
  // Control de notificaciones únicas
  notifiedWarning?: boolean;
  notifiedOverdue?: boolean;
}

export type FuelType = 'GASOIL_A' | 'GASOIL_B';
export type CounterUnit = 'HOURS' | 'KM';

export interface Machine {
  id: string;
  costCenterId: string;
  subCenterId?: string; 
  name: string;
  companyCode?: string;
  currentHours: number;
  requiresHours: boolean;
  adminExpenses: boolean;
  transportExpenses: boolean;
  selectableForReports?: boolean;
  responsibleWorkerId?: string;
  activo?: boolean;
  vinculadaProduccion?: boolean; 
  fuelType?: FuelType;
  counterUnit?: CounterUnit;
  counterVerified?: boolean;
  
  maintenanceDefs: MaintenanceDefinition[];
}

export interface ServiceProvider {
  id: string;
  name: string;
  cif?: string;
  contactName?: string;
  phone?: string;
  email?: string;
}

// --- 5. REGISTROS OPERATIVOS ---

export type OperationType = 'LEVELS' | 'BREAKDOWN' | 'MAINTENANCE' | 'SCHEDULED' | 'REFUELING';
export type StoppageStatus = 'YES' | 'NO' | 'UNKNOWN';

export interface OperationLog {
  id: string;
  date: Date;
  workerId: string;
  machineId: string;
  hoursAtExecution: number;
  type: OperationType;
  
  // Datos específicos según tipo
  motorOil?: number;
  hydraulicOil?: number;
  coolant?: number;
  breakdownCause?: string;
  breakdownSolution?: string;
  repairerId?: string;
  maintenanceType?: string; 
  description?: string;
  materials?: string;
  maintenanceDefId?: string;
  fuelLitres?: number;

  // Parada de producción (opcional para compatibilidad histórica; nunca 0 si es desconocido)
  causedStoppage?: StoppageStatus;
  stoppageMinutes?: number | null;
  stoppagePending?: boolean;
}

// --- 6. PRODUCCIÓN Y PARTES DIARIOS ---

export interface CPDailyReport {
    id: string;
    date: Date;
    workerId: string;
    crusherStart: number;
    crusherEnd: number;
    millsStart: number;
    millsEnd: number;
    comments?: string;
    aiAnalysis?: string;
}

export interface CRDailyReport {
    id: string;
    date: Date;
    workerId: string;
    washingStart: number;
    washingEnd: number;
    trituracion_inicio: number;
    trituracion_fin: number;
    comments?: string;
    aiAnalysis?: string;
}

export interface CPWeeklyPlan {
    id: string;
    mondayDate: string;
    hoursMon: number;
    hoursTue: number;
    hoursWed: number;
    hoursThu: number;
    hoursFri: number;
}

export interface PersonalReport {
    id: string;
    date: Date;
    workerId: string;
    hours: number;
    costCenterId?: string;
    machineId?: string;
    machineName?: string;
    costCenterName?: string;
    description?: string;
    location?: string;
}

// --- 8. PREVENCIÓN DE RIESGOS LABORALES (PRL) - INGENIERÍA ---

export type PRLCategory = 'EPI' | 'DOCUMENTO' | 'FORMACION';

export interface PRLDocumentType {
  id: string;
  name: string;
  category: PRLCategory;
  periodicityMonths?: number;
  warningDays: number;
  activo: boolean;
}

export interface Subcontractor {
  id: string;
  name: string;
  cif: string;
  contactName?: string;
  phone?: string;
  email?: string;
  activo: boolean;
}

export interface SubcontractorWorker {
  id: string;
  subcontractorId: string;
  name: string;
  dni: string;
  phone?: string;
  email?: string;
  activo: boolean;
}

export interface PRLAssignment {
  id: string;
  workerId?: string;
  subcontractorWorkerId?: string;
  documentTypeId: string;
  issueDate: Date;
  expiryDate?: Date;
  fileUrl?: string;
  notified: boolean;
  
  // Virtual fields for UI
  documentTypeName?: string;
  workerName?: string;
  category?: PRLCategory;
}

export interface CompanyPRLDocument {
  id: string;
  subcontractorId?: string;
  name: string;
  issueDate: Date;
  expiryDate?: Date;
  fileUrl?: string;
  warningDays: number;
  notified: boolean;
}

// --- 9. REPARTO DE COSTES ---

export interface SpecificCostRule {
    id: string;
    machineOriginId: string;
    targetCenterId: string;
    targetMachineId?: string | null;
    percentage: number;
}

// --- 10. FIABILIDAD, INSPECCIONES, MEJORA CONTINUA Y CALIDAD DE DATOS ---

export type BreakdownFamily =
  | 'Sistema hidráulico'
  | 'Latiguillos y manguitos'
  | 'Motor'
  | 'Refrigeración'
  | 'Transmisión'
  | 'Correas y poleas'
  | 'Rodamientos'
  | 'Reductores'
  | 'Mallas y telas de cribado'
  | 'Sistema eléctrico'
  | 'Baterías y arranque'
  | 'Neumáticos'
  | 'Engrase'
  | 'Desgaste estructural'
  | 'Frenos y dirección'
  | 'Otros';

export const BREAKDOWN_FAMILIES: BreakdownFamily[] = [
  'Sistema hidráulico',
  'Latiguillos y manguitos',
  'Motor',
  'Refrigeración',
  'Transmisión',
  'Correas y poleas',
  'Rodamientos',
  'Reductores',
  'Mallas y telas de cribado',
  'Sistema eléctrico',
  'Baterías y arranque',
  'Neumáticos',
  'Engrase',
  'Desgaste estructural',
  'Frenos y dirección',
  'Otros'
];

export type RepairType = 'PROVISIONAL' | 'DEFINITIVA' | 'PENDIENTE';

export interface MachineComponent {
  id: string;
  machineId: string;
  code?: string;
  name: string;
  description?: string;
  activo: boolean;
}

export interface BreakdownAnalysis {
  id?: string;
  logId: string;
  machineId: string;
  componentId?: string | null;
  affectedComponent?: string;
  proposedFamily: BreakdownFamily;
  confirmedFamily?: BreakdownFamily | null;
  familyConfirmed: boolean;
  confirmedRootCause?: string;
  repairType: RepairType;
  isContinuationOfLogId?: string | null;
  incidentGroupId?: string | null;
  stoppageMinutes?: number | null;
  repairMinutes?: number | null;
  waitingPartsMinutes?: number | null;
  costEur?: number | null;
  correctiveActionId?: string | null;
  notes?: string;
  updatedByWorkerId?: string;
  updatedAt?: string;
}

export interface RecurrenceConfig {
  shortWindowDays: number;       // default 30
  shortWindowCount: number;      // default 2
  longWindowDays: number;        // default 90
  longWindowCount: number;       // default 3
  alertPostCorrective: boolean;  // default true
  alertProvisionalPending: boolean; // default true
}

export type RecurrenceAlertType =
  | 'SHORT_WINDOW'
  | 'LONG_WINDOW'
  | 'POST_CORRECTIVE'
  | 'PROVISIONAL_PENDING';

export interface RecurrenceAlert {
  id: string;
  type: RecurrenceAlertType;
  severity: 'HIGH' | 'MEDIUM';
  machineId: string;
  machineName: string;
  componentLabel: string;
  family: BreakdownFamily;
  occurrencesCount: number;
  windowDays?: number;
  logIds: string[];
  latestDate: Date;
  summary: string;
  isConfirmedRootCause: boolean;
  relatedCorrectiveActionId?: string;
}

export type ProductionDowntimeCause =
  | 'AVERIA_MECANICA'
  | 'AVERIA_ELECTRICA'
  | 'MANTENIMIENTO_PROGRAMADO'
  | 'REPOSTAJES'
  | 'FALTA_MATERIAL'
  | 'ATRANQUES'
  | 'FALTA_MAQUINARIA_ALIMENTACION'
  | 'SILOS_LLENOS'
  | 'FALTA_DEMANDA'
  | 'LLUVIA'
  | 'VOLADURAS'
  | 'LIMPIEZA'
  | 'OTRAS_CAUSAS'
  | 'CAUSA_DESCONOCIDA';

export const PRODUCTION_DOWNTIME_CAUSES: {
  code: ProductionDowntimeCause;
  label: string;
  group: 'TECNICA' | 'OPERATIVA' | 'EXTERNA_DEMANDA' | 'DESCONOCIDA';
}[] = [
  { code: 'AVERIA_MECANICA', label: 'Averías mecánicas', group: 'TECNICA' },
  { code: 'AVERIA_ELECTRICA', label: 'Averías eléctricas', group: 'TECNICA' },
  { code: 'MANTENIMIENTO_PROGRAMADO', label: 'Mantenimiento programado', group: 'TECNICA' },
  { code: 'REPOSTAJES', label: 'Repostajes', group: 'OPERATIVA' },
  { code: 'FALTA_MATERIAL', label: 'Falta de material', group: 'OPERATIVA' },
  { code: 'ATRANQUES', label: 'Atranques', group: 'OPERATIVA' },
  { code: 'FALTA_MAQUINARIA_ALIMENTACION', label: 'Falta de maquinaria de alimentación o transporte', group: 'OPERATIVA' },
  { code: 'SILOS_LLENOS', label: 'Silos llenos', group: 'EXTERNA_DEMANDA' },
  { code: 'FALTA_DEMANDA', label: 'Falta de demanda', group: 'EXTERNA_DEMANDA' },
  { code: 'LLUVIA', label: 'Lluvia', group: 'EXTERNA_DEMANDA' },
  { code: 'VOLADURAS', label: 'Voladuras', group: 'OPERATIVA' },
  { code: 'LIMPIEZA', label: 'Limpieza', group: 'OPERATIVA' },
  { code: 'OTRAS_CAUSAS', label: 'Otras causas', group: 'OPERATIVA' },
  { code: 'CAUSA_DESCONOCIDA', label: 'Causa desconocida', group: 'DESCONOCIDA' }
];

export interface ProductionDowntimeRecord {
  id?: string;
  plant: 'CP' | 'CR';
  line?: 'MACHACADORA' | 'MOLINOS' | 'LAVADO' | 'TRITURACION' | 'GENERAL';
  reportId: string;
  date: string; // YYYY-MM-DD
  cause: ProductionDowntimeCause;
  durationMinutes: number | null; // null cuando no está indicada en el texto
  sourceText: string;
  extractedAutomatically: boolean;
  validationStatus: 'PROPOSED' | 'VALIDATED' | 'DISCARDED';
  linkedMaintenanceLogId?: string | null; // evita doble conteo con avería de mant_registros
  notes?: string;
}

export type InspectionItemStatus = 'OK' | 'ANOMALY' | 'NOT_CHECKED' | 'NOT_APPLICABLE';
export type InspectionFrequency = 'SEMANAL' | 'QUINCENAL' | 'MENSUAL' | 'TRIMESTRAL';

export interface InspectionItemTemplate {
  id: string;
  templateId: string;
  orderIndex: number;
  label: string;
  guidance?: string;
  activo: boolean;
}

export interface InspectionTemplate {
  id: string;
  code: string;
  machineId?: string | null;
  machineMatchHint: string;
  componentId?: string | null;
  componentName?: string;
  title: string;
  contextNote?: string;
  frequency: InspectionFrequency;
  frequencyDays: number;
  responsibleWorkerId?: string | null;
  activo: boolean;
  items: InspectionItemTemplate[];
}

export interface InspectionResponseItem {
  id?: string;
  executionId?: string;
  itemId: string;
  itemLabel: string;
  status: InspectionItemStatus;
  observation?: string;
  photoDataUrl?: string;
}

export interface InspectionExecution {
  id: string;
  templateId: string;
  machineId?: string | null;
  componentId?: string | null;
  workerId: string;
  date: string; // YYYY-MM-DD
  generalNotes?: string;
  anomaliesCount: number;
  completedCount: number;
  totalItems: number;
  responses: InspectionResponseItem[];
  createdAt?: string;
}

export type CorrectiveActionStatus =
  | 'PENDIENTE'
  | 'EN_EJECUCION'
  | 'IMPLANTADA'
  | 'EN_VERIFICACION'
  | 'EFICAZ'
  | 'NO_EFICAZ';

export type CorrectiveMetricType =
  | 'BREAKDOWNS_PER_100H'
  | 'HYDRAULIC_BREAKDOWNS_PER_100H'
  | 'HYDRAULIC_LITERS_PER_100H'
  | 'REFUELING_STOPPAGE_MIN'
  | 'SCREEN_MESH_PER_100H'
  | 'NO_MATERIAL_STOPPAGE_H'
  | 'PREVENTIVE_ON_TIME_PCT'
  | 'CUSTOM';

export interface CorrectiveAction {
  id: string;
  title: string;
  machineId?: string | null;
  machineIds?: string[];
  machineLabel: string;
  componentId?: string | null;
  problemDetected: string;
  relatedLogIds: string[];
  correctiveMeasure: string;
  responsibleWorkerId?: string | null;
  plannedDate?: string | null;
  implementationDate?: string | null;
  metricType: CorrectiveMetricType;
  trackingIndicator: string;
  initialValue?: number | null;
  targetDescription: string;
  targetReductionPct?: number | null;
  targetAbsoluteValue?: number | null;
  posteriorResult?: number | null;
  status: CorrectiveActionStatus;
  evaluationWindowDays: 30 | 60 | 90;
  notes?: string;
  isTemplateProposal?: boolean;
  createdAt?: string;
}

export type DataQualityIssueType =
  | 'HOROMETRO_INFERIOR'
  | 'INCREMENTO_ANORMAL'
  | 'UNIDAD_KM_COMO_HORAS'
  | 'CONTADOR_REINICIADO'
  | 'REGISTRO_DUPLICADO'
  | 'AVERIA_SIN_DURACION_PARADA'
  | 'MANTENIMIENTO_SIN_DATOS_VENCIMIENTO';

export interface DataQualityResolution {
  id?: string;
  issueKey: string;
  issueType: DataQualityIssueType;
  machineId?: string | null;
  recordId?: string | null;
  status: 'JUSTIFIED' | 'CORRECTED' | 'IGNORED';
  justification: string;
  resolvedByWorkerId?: string;
  resolvedAt?: string;
}
