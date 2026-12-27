import { supabase, isConfigured } from './client';
import {
  BreakdownAnalysis,
  CorrectiveAction,
  DataQualityResolution,
  InspectionExecution,
  InspectionFrequency,
  InspectionTemplate,
  Machine,
  MachineComponent,
  ProductionDowntimeRecord,
  RecurrenceConfig
} from '../types';

// --- SESIÓN EN MEMORIA (NUNCA EN localStorage/sessionStorage) ---
// Almacena temporalmente las credenciales verificadas del trabajador autenticado
// para enviarlas a los RPC SECURITY DEFINER de Supabase sin exponer claves privadas.

interface ActiveSessionCredentials {
  workerId: string;
  pin: string;
  role: string;
}

let inMemorySession: ActiveSessionCredentials | null = null;

export const setReliabilitySession = (workerId: string, pin: string, role: string) => {
  inMemorySession = { workerId, pin, role };
};

export const clearReliabilitySession = () => {
  inMemorySession = null;
};

export const getReliabilitySession = (): ActiveSessionCredentials | null => inMemorySession;

// --- CONFIGURACIÓN POR DEFECTO ---

export const DEFAULT_RECURRENCE_CONFIG: RecurrenceConfig = {
  shortWindowDays: 30,
  shortWindowCount: 2,
  longWindowDays: 90,
  longWindowCount: 3,
  alertPostCorrective: true,
  alertProvisionalPending: true
};

// --- CATÁLOGO INICIAL DE CHECKLISTS ESPECÍFICOS (SECCIÓN 6) ---

export const INITIAL_INSPECTION_TEMPLATES: Omit<InspectionTemplate, 'id'>[] = [
  {
    code: 'CHK-PC6',
    machineMatchHint: 'PC-6',
    title: 'Inspección Fiabilidad PC-6 Volvo L180E',
    contextNote: 'Problema principal: averías hidráulicas recurrentes (16 registros en 2026).',
    frequency: 'SEMANAL',
    frequencyDays: 7,
    activo: true,
    items: [
      { id: 'pc6-1', templateId: 'CHK-PC6', orderIndex: 1, label: 'Estado visible de latiguillos y manguitos.', activo: true },
      { id: 'pc6-2', templateId: 'CHK-PC6', orderIndex: 2, label: 'Presencia de fugas hidráulicas.', activo: true },
      { id: 'pc6-3', templateId: 'CHK-PC6', orderIndex: 3, label: 'Estado de protecciones, abrazaderas y zonas de roce.', activo: true },
      { id: 'pc6-4', templateId: 'CHK-PC6', orderIndex: 4, label: 'Funcionamiento del engrase centralizado.', activo: true },
      { id: 'pc6-5', templateId: 'CHK-PC6', orderIndex: 5, label: 'Registro de alarmas o calentamientos anormales.', activo: true },
      { id: 'pc6-6', templateId: 'CHK-PC6', orderIndex: 6, label: 'Estado general de neumáticos.', activo: true }
    ]
  },
  {
    code: 'CHK-PC10',
    machineMatchHint: 'PC-10',
    title: 'Inspección Fiabilidad PC-10 Volvo L180F',
    contextNote: 'Seguimiento preventivo de circuito hidráulico y engrase centralizado.',
    frequency: 'SEMANAL',
    frequencyDays: 7,
    activo: true,
    items: [
      { id: 'pc10-1', templateId: 'CHK-PC10', orderIndex: 1, label: 'Estado visible de latiguillos de la botella central.', activo: true },
      { id: 'pc10-2', templateId: 'CHK-PC10', orderIndex: 2, label: 'Latiguillos situados bajo la cabina.', activo: true },
      { id: 'pc10-3', templateId: 'CHK-PC10', orderIndex: 3, label: 'Latiguillos de los brazos.', activo: true },
      { id: 'pc10-4', templateId: 'CHK-PC10', orderIndex: 4, label: 'Presencia de fugas y pérdidas de nivel.', activo: true },
      { id: 'pc10-5', templateId: 'CHK-PC10', orderIndex: 5, label: 'Estado de protecciones contra roces.', activo: true },
      { id: 'pc10-6', templateId: 'CHK-PC10', orderIndex: 6, label: 'Funcionamiento del engrase centralizado.', activo: true }
    ]
  },
  {
    code: 'CHK-PC7',
    machineMatchHint: 'PC-7',
    title: 'Inspección Fiabilidad PC-7 CAT 972 GII',
    contextNote: 'Control de conducciones hidráulicas, dirección, engrase y refrigeración.',
    frequency: 'SEMANAL',
    frequencyDays: 7,
    activo: true,
    items: [
      { id: 'pc7-1', templateId: 'CHK-PC7', orderIndex: 1, label: 'Estado de las conducciones hidráulicas.', activo: true },
      { id: 'pc7-2', templateId: 'CHK-PC7', orderIndex: 2, label: 'Conducciones del sistema de dirección.', activo: true },
      { id: 'pc7-3', templateId: 'CHK-PC7', orderIndex: 3, label: 'Estado de engrase del balancín y cazo.', activo: true },
      { id: 'pc7-4', templateId: 'CHK-PC7', orderIndex: 4, label: 'Fugas de refrigerante.', activo: true },
      { id: 'pc7-5', templateId: 'CHK-PC7', orderIndex: 5, label: 'Estado general de dientes y elementos de desgaste.', activo: true }
    ]
  },
  {
    code: 'CHK-DP6',
    machineMatchHint: 'DP-6',
    title: 'Inspección Fiabilidad DP-6 Volvo A35D',
    contextNote: 'En 2026 se registraron 470 L de reposición de aceite hidráulico y 116,5 L de refrigerante.',
    frequency: 'SEMANAL',
    frequencyDays: 7,
    activo: true,
    items: [
      { id: 'dp6-1', templateId: 'CHK-DP6', orderIndex: 1, label: 'Fugas hidráulicas.', activo: true },
      { id: 'dp6-2', templateId: 'CHK-DP6', orderIndex: 2, label: 'Estado visible de bombas, conexiones y latiguillos.', activo: true },
      { id: 'dp6-3', templateId: 'CHK-DP6', orderIndex: 3, label: 'Alarmas de temperatura hidráulica.', activo: true },
      { id: 'dp6-4', templateId: 'CHK-DP6', orderIndex: 4, label: 'Estado del circuito de refrigeración.', activo: true },
      { id: 'dp6-5', templateId: 'CHK-DP6', orderIndex: 5, label: 'Nivel de refrigerante.', activo: true },
      { id: 'dp6-6', templateId: 'CHK-DP6', orderIndex: 6, label: 'Estado general de neumáticos.', activo: true },
      { id: 'dp6-7', templateId: 'CHK-DP6', orderIndex: 7, label: 'Anomalías del sistema de frenado.', activo: true }
    ]
  },
  {
    code: 'CHK-RE2',
    machineMatchHint: 'RE-2',
    title: 'Inspección Fiabilidad RE-2 Volvo EC460',
    contextNote: 'En 2026 se registraron 300 L de reposición de aceite hidráulico.',
    frequency: 'SEMANAL',
    frequencyDays: 7,
    activo: true,
    items: [
      { id: 're2-1', templateId: 'CHK-RE2', orderIndex: 1, label: 'Fugas hidráulicas.', activo: true },
      { id: 're2-2', templateId: 'CHK-RE2', orderIndex: 2, label: 'Estado visible de latiguillos del brazo y cazo.', activo: true },
      { id: 're2-3', templateId: 'CHK-RE2', orderIndex: 3, label: 'Estado de cadenas y tren de rodaje.', activo: true },
      { id: 're2-4', templateId: 'CHK-RE2', orderIndex: 4, label: 'Estado de bulones y casquillos.', activo: true },
      { id: 're2-5', templateId: 'CHK-RE2', orderIndex: 5, label: 'Funcionamiento del sistema de engrase.', activo: true },
      { id: 're2-6', templateId: 'CHK-RE2', orderIndex: 6, label: 'Desgastes y holguras anormales.', activo: true }
    ]
  },
  {
    code: 'CHK-TR1',
    machineMatchHint: 'TR-1',
    title: 'Inspección Fiabilidad TR-1 Renault Kerax',
    contextNote: '15 averías registradas en 2026. Foco en intarder, refrigeración, neumática y frenos.',
    frequency: 'SEMANAL',
    frequencyDays: 7,
    activo: true,
    items: [
      { id: 'tr1-1', templateId: 'CHK-TR1', orderIndex: 1, label: 'Estado visible de manguitos del circuito del intarder.', activo: true },
      { id: 'tr1-2', templateId: 'CHK-TR1', orderIndex: 2, label: 'Fugas de refrigerante.', activo: true },
      { id: 'tr1-3', templateId: 'CHK-TR1', orderIndex: 3, label: 'Alarmas de temperatura.', activo: true },
      { id: 'tr1-4', templateId: 'CHK-TR1', orderIndex: 4, label: 'Anomalías del circuito neumático.', activo: true },
      { id: 'tr1-5', templateId: 'CHK-TR1', orderIndex: 5, label: 'Estado de neumáticos.', activo: true },
      { id: 'tr1-6', templateId: 'CHK-TR1', orderIndex: 6, label: 'Estado de silentblocks y elementos de unión.', activo: true },
      { id: 'tr1-7', templateId: 'CHK-TR1', orderIndex: 7, label: 'Anomalías de los sistemas de frenado.', activo: true }
    ]
  },
  {
    code: 'CHK-CINTAS-CR-C5HP100',
    machineMatchHint: 'CINTAS TRANSPORTADORAS',
    componentName: 'Cinta nº 5 alimentación HP100 (Canto Rodado)',
    title: 'Cintas Transportadoras Canto Rodado — Cinta nº 5 alimentación HP100',
    contextNote: '7 incidencias de correas y avería posterior de reductor en 2026. Pertenece al grupo «Cintas transportadoras» (NO confundir con CT-5 cinta reversible de arena del lavado).',
    frequency: 'SEMANAL',
    frequencyDays: 7,
    activo: true,
    items: [
      { id: 'c5-1', templateId: 'CHK-CINTAS-CR-C5HP100', orderIndex: 1, label: 'Estado de correas de transmisión.', activo: true },
      { id: 'c5-2', templateId: 'CHK-CINTAS-CR-C5HP100', orderIndex: 2, label: 'Estado de poleas.', activo: true },
      { id: 'c5-3', templateId: 'CHK-CINTAS-CR-C5HP100', orderIndex: 3, label: 'Alineación y tensión según especificaciones técnicas.', activo: true },
      { id: 'c5-4', templateId: 'CHK-CINTAS-CR-C5HP100', orderIndex: 4, label: 'Estado del reductor.', activo: true },
      { id: 'c5-5', templateId: 'CHK-CINTAS-CR-C5HP100', orderIndex: 5, label: 'Estado de bancada y anclajes.', activo: true },
      { id: 'c5-6', templateId: 'CHK-CINTAS-CR-C5HP100', orderIndex: 6, label: 'Estado de rodamientos y rodillos.', activo: true },
      { id: 'c5-7', templateId: 'CHK-CINTAS-CR-C5HP100', orderIndex: 7, label: 'Indicios de sobrecarga, deslizamiento o atranques.', activo: true },
      { id: 'c5-8', templateId: 'CHK-CINTAS-CR-C5HP100', orderIndex: 8, label: 'Estado de los sistemas de protección.', activo: true }
    ]
  },
  {
    code: 'CHK-CR1',
    machineMatchHint: 'CR-1',
    title: 'Inspección Fiabilidad CR-1 Criba Nordberg TS303',
    contextNote: '12 averías registradas en 2026. Foco en mallas, fijaciones, soportes y fatiga estructural.',
    frequency: 'SEMANAL',
    frequencyDays: 7,
    activo: true,
    items: [
      { id: 'cr1-1', templateId: 'CHK-CR1', orderIndex: 1, label: 'Estado de mallas y elementos de fijación.', activo: true },
      { id: 'cr1-2', templateId: 'CHK-CR1', orderIndex: 2, label: 'Estado de bandejas.', activo: true },
      { id: 'cr1-3', templateId: 'CHK-CR1', orderIndex: 3, label: 'Estado de anclajes y soportes del motor.', activo: true },
      { id: 'cr1-4', templateId: 'CHK-CR1', orderIndex: 4, label: 'Estado de correas.', activo: true },
      { id: 'cr1-5', templateId: 'CHK-CR1', orderIndex: 5, label: 'Vibraciones o ruidos anormales.', activo: true },
      { id: 'cr1-6', templateId: 'CHK-CR1', orderIndex: 6, label: 'Indicios de fatiga estructural o fisuras.', activo: true }
    ]
  },
  {
    code: 'CHK-CR2',
    machineMatchHint: 'CR-2',
    title: 'Inspección Fiabilidad CR-2 Escurridor del hidrociclón',
    contextNote: 'Revisión periódica de paneles, vigas, vibradores y abrasión.',
    frequency: 'MENSUAL',
    frequencyDays: 30,
    activo: true,
    items: [
      { id: 'cr2-1', templateId: 'CHK-CR2', orderIndex: 1, label: 'Estado de mallas y paneles.', activo: true },
      { id: 'cr2-2', templateId: 'CHK-CR2', orderIndex: 2, label: 'Estado de guías y vigas de sujeción.', activo: true },
      { id: 'cr2-3', templateId: 'CHK-CR2', orderIndex: 3, label: 'Desgaste de soportes.', activo: true },
      { id: 'cr2-4', templateId: 'CHK-CR2', orderIndex: 4, label: 'Estado de vibradores.', activo: true },
      { id: 'cr2-5', templateId: 'CHK-CR2', orderIndex: 5, label: 'Estado visible de cables y protecciones.', activo: true },
      { id: 'cr2-6', templateId: 'CHK-CR2', orderIndex: 6, label: 'Fugas y desgaste por abrasión.', activo: true }
    ]
  },
  {
    code: 'CHK-ML1',
    machineMatchHint: 'ML-1',
    title: 'Inspección Fiabilidad ML-1 HP100 Canto Rodado',
    contextNote: '7 averías en 2026. Foco en elementos de desgaste, lubricación, hidráulica y contaminación por arena.',
    frequency: 'SEMANAL',
    frequencyDays: 7,
    activo: true,
    items: [
      { id: 'ml1-1', templateId: 'CHK-ML1', orderIndex: 1, label: 'Estado de segmentos y elementos de desgaste.', activo: true },
      { id: 'ml1-2', templateId: 'CHK-ML1', orderIndex: 2, label: 'Estado de espárragos y fijaciones.', activo: true },
      { id: 'ml1-3', templateId: 'CHK-ML1', orderIndex: 3, label: 'Estado de correas.', activo: true },
      { id: 'ml1-4', templateId: 'CHK-ML1', orderIndex: 4, label: 'Estado del sistema de lubricación.', activo: true },
      { id: 'ml1-5', templateId: 'CHK-ML1', orderIndex: 5, label: 'Fugas hidráulicas.', activo: true },
      { id: 'ml1-6', templateId: 'CHK-ML1', orderIndex: 6, label: 'Presencia de contaminantes o entrada de arena.', activo: true },
      { id: 'ml1-7', templateId: 'CHK-ML1', orderIndex: 7, label: 'Alarmas y temperaturas anormales.', activo: true }
    ]
  },
  {
    code: 'CHK-CT8-CT19',
    machineMatchHint: 'CT-8',
    componentName: 'CT-8 y CT-19 (Cantera Pura)',
    title: 'Inspección Fiabilidad CT-8 y CT-19 Cantera Pura',
    contextNote: 'Revisión de transmisiones, rodillos, anclajes y acumulación de material.',
    frequency: 'MENSUAL',
    frequencyDays: 30,
    activo: true,
    items: [
      { id: 'ct8-1', templateId: 'CHK-CT8-CT19', orderIndex: 1, label: 'Estado de correas y poleas.', activo: true },
      { id: 'ct8-2', templateId: 'CHK-CT8-CT19', orderIndex: 2, label: 'Estado de rodamientos y rodillos.', activo: true },
      { id: 'ct8-3', templateId: 'CHK-CT8-CT19', orderIndex: 3, label: 'Alineación de las transmisiones.', activo: true },
      { id: 'ct8-4', templateId: 'CHK-CT8-CT19', orderIndex: 4, label: 'Estado de anclajes.', activo: true },
      { id: 'ct8-5', templateId: 'CHK-CT8-CT19', orderIndex: 5, label: 'Acumulación de material y riesgo de atranque.', activo: true }
    ]
  },
  {
    code: 'CHK-GR2',
    machineMatchHint: 'GR-2',
    title: 'Inspección Fiabilidad GR-2 Grupo electrógeno CAT',
    contextNote: 'Supervisión de consumo de aceite de motor, presión, refrigeración y baterías.',
    frequency: 'MENSUAL',
    frequencyDays: 30,
    activo: true,
    items: [
      { id: 'gr2-1', templateId: 'CHK-GR2', orderIndex: 1, label: 'Reposiciones de aceite de motor.', activo: true },
      { id: 'gr2-2', templateId: 'CHK-GR2', orderIndex: 2, label: 'Alarmas de presión de aceite.', activo: true },
      { id: 'gr2-3', templateId: 'CHK-GR2', orderIndex: 3, label: 'Fugas externas.', activo: true },
      { id: 'gr2-4', templateId: 'CHK-GR2', orderIndex: 4, label: 'Anomalías del circuito de refrigeración.', activo: true },
      { id: 'gr2-5', templateId: 'CHK-GR2', orderIndex: 5, label: 'Estado de baterías.', activo: true },
      { id: 'gr2-6', templateId: 'CHK-GR2', orderIndex: 6, label: 'Alarmas de funcionamiento.', activo: true }
    ]
  },
  {
    code: 'CHK-SF3-SF4-SF7',
    machineMatchHint: 'SF-3',
    componentName: 'SF-3, SF-4 y SF-7 (Planta de Mortero)',
    title: 'Inspección Fiabilidad SF-3, SF-4 y SF-7 Planta de Mortero',
    contextNote: 'Seguimiento de sinfines: soportes intermedios, casquillos, ejes, rodamientos y humedad.',
    frequency: 'MENSUAL',
    frequencyDays: 30,
    activo: true,
    items: [
      { id: 'sf-1', templateId: 'CHK-SF3-SF4-SF7', orderIndex: 1, label: 'Estado de soportes intermedios.', activo: true },
      { id: 'sf-2', templateId: 'CHK-SF3-SF4-SF7', orderIndex: 2, label: 'Desgaste de casquillos.', activo: true },
      { id: 'sf-3', templateId: 'CHK-SF3-SF4-SF7', orderIndex: 3, label: 'Estado de uniones de ejes.', activo: true },
      { id: 'sf-4', templateId: 'CHK-SF3-SF4-SF7', orderIndex: 4, label: 'Ruidos y vibraciones anormales.', activo: true },
      { id: 'sf-5', templateId: 'CHK-SF3-SF4-SF7', orderIndex: 5, label: 'Estado de rodamientos.', activo: true },
      { id: 'sf-6', templateId: 'CHK-SF3-SF4-SF7', orderIndex: 6, label: 'Indicios de atranques o problemas asociados a la humedad del material.', activo: true }
    ]
  }
];

// --- CATÁLOGO INICIAL DE ACCIONES CORRECTIVAS PROPUESTAS (SECCIÓN 7) ---
// Son objetivos configurables y propuestas de seguimiento, NUNCA resultados ya conseguidos.

export const INITIAL_CORRECTIVE_ACTION_PROPOSALS: Omit<CorrectiveAction, 'id'>[] = [
  {
    title: 'Roturas de correas cinta 5 HP100',
    machineLabel: 'Cintas transportadoras Canto Rodado — Cinta nº 5 alimentación HP100',
    problemDetected: 'Siete incidencias de correas y avería posterior del reductor en 2026 en la cinta nº 5 de alimentación del HP100.',
    relatedLogIds: [],
    correctiveMeasure: 'Verificación de alineación, tensión de correas, estado de poleas, anclaje de bancada y revisión del reductor.',
    metricType: 'BREAKDOWNS_PER_100H',
    trackingIndicator: 'Reincidencias por cada 100 horas de funcionamiento de la línea',
    targetDescription: 'Reducir al menos un 50 % (objetivo configurable)',
    targetReductionPct: 50,
    status: 'PENDIENTE',
    evaluationWindowDays: 60,
    isTemplateProposal: true
  },
  {
    title: 'Roturas hidráulicas PC-6 y PC-10',
    machineLabel: 'PC-6 Volvo L180E / PC-10 Volvo L180F',
    problemDetected: 'Alta recurrencia de roturas de latiguillos y fugas hidráulicas (16 averías en PC-6 y 9 en PC-10 durante 2026).',
    relatedLogIds: [],
    correctiveMeasure: 'Inspección semanal de zonas de roce, sustitución preventiva de protecciones y abrazaderas y control de presiones/temperaturas.',
    metricType: 'HYDRAULIC_BREAKDOWNS_PER_100H',
    trackingIndicator: 'Averías hidráulicas por cada 100 horas',
    targetDescription: 'Reducir al menos un 30 % (objetivo configurable)',
    targetReductionPct: 30,
    status: 'PENDIENTE',
    evaluationWindowDays: 60,
    isTemplateProposal: true
  },
  {
    title: 'Reposiciones hidráulicas DP-6',
    machineLabel: 'DP-6 Volvo A35D',
    problemDetected: 'Elevado volumen de reposiciones registradas en 2026 (470 L de aceite hidráulico y 116,5 L de refrigerante).',
    relatedLogIds: [],
    correctiveMeasure: 'Evaluación técnica completa de circuito hidráulico, bombas, conexiones y circuito de refrigeración.',
    metricType: 'HYDRAULIC_LITERS_PER_100H',
    trackingIndicator: 'Litros repuestos por cada 100 horas',
    targetDescription: 'Reducir al menos un 30 %, previa evaluación técnica (objetivo configurable)',
    targetReductionPct: 30,
    status: 'PENDIENTE',
    evaluationWindowDays: 60,
    isTemplateProposal: true
  },
  {
    title: 'Paradas por repostaje en Pura',
    machineLabel: 'Cantera Pura (Machacadora y Molinos)',
    problemDetected: '19 jornadas con interrupciones relacionadas con repostajes (~11 h 20 min anotadas).',
    relatedLogIds: [],
    correctiveMeasure: 'Reorganizar franjas de repostaje fuera del horario de marcha de planta o en pausas coordinadas.',
    metricType: 'REFUELING_STOPPAGE_MIN',
    trackingIndicator: 'Minutos de parada por repostaje',
    targetDescription: 'Cero paradas evitables (objetivo configurable)',
    targetAbsoluteValue: 0,
    status: 'PENDIENTE',
    evaluationWindowDays: 30,
    isTemplateProposal: true
  },
  {
    title: 'Averías de mallas CR-1',
    machineLabel: 'CR-1 Criba Nordberg TS303',
    problemDetected: '12 registros de avería en 2026 con impacto recurrente en mallas, fijaciones y soportes.',
    relatedLogIds: [],
    correctiveMeasure: 'Inspección semanal de tensionado de mallas, elementos de fijación, bandejas y soportes.',
    metricType: 'SCREEN_MESH_PER_100H',
    trackingIndicator: 'Roturas por cada 100 horas de funcionamiento',
    targetDescription: 'Reducir al menos un 30 % (objetivo configurable)',
    targetReductionPct: 30,
    status: 'PENDIENTE',
    evaluationWindowDays: 60,
    isTemplateProposal: true
  },
  {
    title: 'Paradas por falta de material',
    machineLabel: 'Cantera Pura (Alimentación Machacadora)',
    problemDetected: 'Interrupciones de planta cuando la retroexcavadora carga escollera o falta transporte de alimentación.',
    relatedLogIds: [],
    correctiveMeasure: 'Planificar acopio intermedio / coordinación de carga de escollera fuera de picos de alimentación.',
    metricType: 'NO_MATERIAL_STOPPAGE_H',
    trackingIndicator: 'Horas mensuales de parada por esta causa',
    targetDescription: 'Reducir al menos un 50 % (objetivo configurable)',
    targetReductionPct: 50,
    status: 'PENDIENTE',
    evaluationWindowDays: 60,
    isTemplateProposal: true
  },
  {
    title: 'Cumplimiento del mantenimiento preventivo',
    machineLabel: 'Toda la flota (equipos con plan programado)',
    problemDetected: 'Seguimiento del porcentaje de tareas preventivas ejecutadas dentro de su ventana planificada.',
    relatedLogIds: [],
    correctiveMeasure: 'Seguimiento semanal en Control Preventivo y coordinación con responsables asignados.',
    metricType: 'PREVENTIVE_ON_TIME_PCT',
    trackingIndicator: 'Porcentaje de tareas ejecutadas dentro de plazo',
    targetDescription: 'Superior al 95 % (objetivo configurable)',
    targetAbsoluteValue: 95,
    status: 'PENDIENTE',
    evaluationWindowDays: 90,
    isTemplateProposal: true
  }
];

// --- RESOLUCIÓN SEGURA DE MÁQUINA PARA CHECKLISTS (SIN CONFUNDIR CT-5) ---

export const resolveMachineForHint = (hint: string, machines: Machine[]): Machine | undefined => {
  const normHint = hint.trim().toUpperCase();
  if (!normHint) return undefined;

  if (normHint.includes('CINTAS TRANSPORTADORAS')) {
    // Excluir explícitamente CT-5 (cinta reversible de arena del lavado)
    return machines.find(m => {
      const code = (m.companyCode || '').toUpperCase().trim();
      const name = (m.name || '').toUpperCase();
      if (code === 'CT-5' || code === 'CT5') return false;
      return name.includes('CINTAS TRANSPORTADORAS');
    });
  }

  if (normHint === 'TR-1' || normHint === 'TR1') {
    return (
      machines.find(m => {
        const name = (m.name || '').toUpperCase();
        return name.includes('KERAX') || (name.includes('RENAULT') && !name.includes('TORILLO') && !name.includes('LINDE'));
      }) ||
      machines.find(m => {
        const code = (m.companyCode || '').toUpperCase().trim();
        const name = (m.name || '').toUpperCase();
        return (code === 'TR1' || code === 'TR-1' || name.startsWith('TR-1')) && !name.includes('TORILLO') && !name.includes('LINDE');
      })
    );
  }

  return (
    machines.find(m => (m.companyCode || '').toUpperCase().trim() === normHint) ||
    machines.find(m => (m.name || '').toUpperCase().startsWith(normHint)) ||
    machines.find(m => (m.name || '').toUpperCase().includes(normHint))
  );
};

// --- ESTADO DE ESQUEMA Y PERSISTENCIA VÍA RPC SEGURA ---

export interface ReliabilityBundle {
  schemaReady: boolean;
  schemaMessage?: string;
  analyses: BreakdownAnalysis[];
  components: MachineComponent[];
  templates: InspectionTemplate[];
  executions: InspectionExecution[];
  correctiveActions: CorrectiveAction[];
  downtimeRecords: ProductionDowntimeRecord[];
  dataQualityResolutions: DataQualityResolution[];
  recurrenceConfig: RecurrenceConfig;
}

// Almacén temporal en memoria para previsualización si aún no se ha ejecutado el SQL en Supabase
const fallbackStore: Omit<ReliabilityBundle, 'schemaReady' | 'schemaMessage'> = {
  analyses: [],
  components: [],
  templates: [],
  executions: [],
  correctiveActions: [],
  downtimeRecords: [],
  dataQualityResolutions: [],
  recurrenceConfig: { ...DEFAULT_RECURRENCE_CONFIG }
};

let rpcAvailableCache: boolean | null = null;

const getAuthRpcParams = () => ({
  p_worker_id: inMemorySession?.workerId || null,
  p_pin: inMemorySession?.pin || null
});

const mapAnalysisFromDb = (row: any): BreakdownAnalysis => ({
  id: row.id,
  logId: row.registro_id,
  machineId: row.maquina_id,
  componentId: row.componente_id || null,
  affectedComponent: row.componente_afectado || '',
  proposedFamily: row.familia_propuesta || 'Otros',
  confirmedFamily: row.familia_confirmada || null,
  familyConfirmed: Boolean(row.familia_confirmada_flag),
  confirmedRootCause: row.causa_raiz_confirmada || '',
  repairType: row.tipo_reparacion || 'PENDIENTE',
  isContinuationOfLogId: row.continuacion_de_registro_id || null,
  incidentGroupId: row.grupo_incidencia_id || null,
  stoppageMinutes: row.duracion_parada_min != null ? Number(row.duracion_parada_min) : null,
  repairMinutes: row.tiempo_reparacion_min != null ? Number(row.tiempo_reparacion_min) : null,
  waitingPartsMinutes: row.tiempo_espera_repuestos_min != null ? Number(row.tiempo_espera_repuestos_min) : null,
  costEur: row.coste_eur != null ? Number(row.coste_eur) : null,
  correctiveActionId: row.accion_correctiva_id || null,
  notes: row.notas || '',
  updatedByWorkerId: row.actualizado_por || undefined,
  updatedAt: row.updated_at || undefined
});

const mapComponentFromDb = (row: any): MachineComponent => ({
  id: row.id,
  machineId: row.maquina_id,
  code: row.codigo || undefined,
  name: row.nombre,
  description: row.descripcion || undefined,
  activo: row.activo !== false
});

const mapTemplateFromDb = (row: any): InspectionTemplate => ({
  id: row.id,
  code: row.codigo,
  machineId: row.maquina_id || null,
  machineMatchHint: row.maquina_referencia || '',
  componentId: row.componente_id || null,
  componentName: row.componente_nombre || undefined,
  title: row.titulo,
  contextNote: row.nota_contexto || undefined,
  frequency: (row.periodicidad as InspectionFrequency) || 'MENSUAL',
  frequencyDays: Number(row.periodicidad_dias || 30),
  responsibleWorkerId: row.responsable_id || null,
  activo: row.activo !== false,
  items: (row.items || []).map((it: any) => ({
    id: it.id,
    templateId: it.plantilla_id,
    orderIndex: Number(it.orden || 0),
    label: it.descripcion,
    guidance: it.guia_tecnica || undefined,
    activo: it.activo !== false
  })).sort((a: any, b: any) => a.orderIndex - b.orderIndex)
});

const mapExecutionFromDb = (row: any): InspectionExecution => ({
  id: row.id,
  templateId: row.plantilla_id,
  machineId: row.maquina_id || null,
  componentId: row.componente_id || null,
  workerId: row.trabajador_id,
  date: row.fecha,
  generalNotes: row.observaciones_generales || undefined,
  anomaliesCount: Number(row.anomalias_count || 0),
  completedCount: Number(row.comprobados_count || 0),
  totalItems: Number(row.total_items || 0),
  createdAt: row.created_at,
  responses: (row.respuestas || []).map((r: any) => ({
    id: r.id,
    executionId: r.ejecucion_id,
    itemId: r.item_id,
    itemLabel: r.item_texto || '',
    status: r.estado,
    observation: r.observacion || undefined,
    photoDataUrl: r.foto_url || undefined
  }))
});

const mapCorrectiveActionFromDb = (row: any): CorrectiveAction => ({
  id: row.id,
  title: row.titulo,
  machineId: row.maquina_id || null,
  machineIds: Array.isArray(row.maquinas_ids) ? row.maquinas_ids : [],
  machineLabel: row.maquina_etiqueta || '',
  componentId: row.componente_id || null,
  problemDetected: row.problema_detectado || '',
  relatedLogIds: Array.isArray(row.averias_relacionadas) ? row.averias_relacionadas : [],
  correctiveMeasure: row.medida_correctiva || '',
  responsibleWorkerId: row.responsable_id || null,
  plannedDate: row.fecha_prevista || null,
  implementationDate: row.fecha_implantacion_real || null,
  metricType: row.tipo_indicador || 'CUSTOM',
  trackingIndicator: row.indicador_seguimiento || '',
  initialValue: row.valor_inicial != null ? Number(row.valor_inicial) : null,
  targetDescription: row.objetivo_descripcion || '',
  targetReductionPct: row.objetivo_reduccion_pct != null ? Number(row.objetivo_reduccion_pct) : null,
  targetAbsoluteValue: row.objetivo_valor_absoluto != null ? Number(row.objetivo_valor_absoluto) : null,
  posteriorResult: row.resultado_posterior != null ? Number(row.resultado_posterior) : null,
  status: row.estado || 'PENDIENTE',
  evaluationWindowDays: (Number(row.ventana_evaluacion_dias || 60) as 30 | 60 | 90),
  notes: row.notas || undefined,
  isTemplateProposal: Boolean(row.es_propuesta_inicial),
  createdAt: row.created_at
});

const mapDowntimeFromDb = (row: any): ProductionDowntimeRecord => ({
  id: row.id,
  plant: row.planta === 'CR' ? 'CR' : 'CP',
  line: row.linea || 'GENERAL',
  reportId: row.parte_id,
  date: row.fecha,
  cause: row.causa_parada,
  durationMinutes: row.duracion_min != null ? Number(row.duracion_min) : null,
  sourceText: row.texto_origen || '',
  extractedAutomatically: Boolean(row.extraido_automaticamente),
  validationStatus: row.estado_validacion || 'PROPOSED',
  linkedMaintenanceLogId: row.registro_averia_id || null,
  notes: row.notas || undefined
});

const mapResolutionFromDb = (row: any): DataQualityResolution => ({
  id: row.id,
  issueKey: row.clave_incidencia,
  issueType: row.tipo_anomalia,
  machineId: row.maquina_id || null,
  recordId: row.registro_id || null,
  status: row.estado || 'JUSTIFIED',
  justification: row.justificacion || '',
  resolvedByWorkerId: row.resuelto_por || undefined,
  resolvedAt: row.updated_at || undefined
});

export const buildLocalSeededTemplates = (machines: Machine[]): InspectionTemplate[] => {
  return INITIAL_INSPECTION_TEMPLATES.map(tpl => {
    const matched = resolveMachineForHint(tpl.machineMatchHint, machines);
    return {
      ...tpl,
      id: tpl.code,
      machineId: matched?.id || null,
      responsibleWorkerId: matched?.responsibleWorkerId || null
    };
  });
};

export const buildLocalSeededActions = (machines: Machine[]): CorrectiveAction[] => {
  return INITIAL_CORRECTIVE_ACTION_PROPOSALS.map((prop, idx) => {
    const matchHint =
      idx === 0 ? 'CINTAS TRANSPORTADORAS' :
      idx === 1 ? 'PC-6' :
      idx === 2 ? 'DP-6' :
      idx === 4 ? 'CR-1' : '';
    const matched = matchHint ? resolveMachineForHint(matchHint, machines) : undefined;
    return {
      ...prop,
      id: `proposal-${idx + 1}`,
      machineId: matched?.id || null
    };
  });
};

export const fetchReliabilityBundle = async (machines: Machine[]): Promise<ReliabilityBundle> => {
  if (!isConfigured) {
    const templates = fallbackStore.templates.length > 0 ? fallbackStore.templates : buildLocalSeededTemplates(machines);
    const actions = fallbackStore.correctiveActions.length > 0 ? fallbackStore.correctiveActions : buildLocalSeededActions(machines);
    return {
      schemaReady: false,
      schemaMessage: 'Modo local/sin Supabase configurado. Los análisis se calculan en tiempo real; ejecute el script SQL en Supabase para persistencia multiusuario.',
      ...fallbackStore,
      templates,
      correctiveActions: actions
    };
  }

  try {
    const { data, error } = await supabase.rpc('fiab_fetch_bundle', getAuthRpcParams());
    if (error) {
      const msg = String(error.message || '');
      const missingRpc = msg.includes('fiab_fetch_bundle') || msg.includes('does not exist') || error.code === '42883' || error.code === 'PGRST202';
      rpcAvailableCache = !missingRpc;
      const templates = fallbackStore.templates.length > 0 ? fallbackStore.templates : buildLocalSeededTemplates(machines);
      const actions = fallbackStore.correctiveActions.length > 0 ? fallbackStore.correctiveActions : buildLocalSeededActions(machines);
      return {
        schemaReady: false,
        schemaMessage: missingRpc
          ? 'Módulos de Fiabilidad listos en modo análisis. Ejecute el script SQL de migración (Sistema > Diagnóstico DB) en el SQL Editor de Supabase para persistir clasificaciones, checklists y acciones correctivas.'
          : `Acceso restringido o sesión pendiente: ${msg}`,
        ...fallbackStore,
        templates,
        correctiveActions: actions
      };
    }

    rpcAvailableCache = true;
    const payload: any = data || {};
    const dbTemplates = (payload.templates || []).map(mapTemplateFromDb);
    const dbActions = (payload.corrective_actions || []).map(mapCorrectiveActionFromDb);
    const cfg = payload.recurrence_config || {};

    return {
      schemaReady: true,
      analyses: (payload.analyses || []).map(mapAnalysisFromDb),
      components: (payload.components || []).map(mapComponentFromDb),
      templates: dbTemplates.length > 0 ? dbTemplates : buildLocalSeededTemplates(machines),
      executions: (payload.executions || []).map(mapExecutionFromDb),
      correctiveActions: dbActions,
      downtimeRecords: (payload.downtime_records || []).map(mapDowntimeFromDb),
      dataQualityResolutions: (payload.data_quality_resolutions || []).map(mapResolutionFromDb),
      recurrenceConfig: {
        shortWindowDays: Number(cfg.ventana_corta_dias ?? DEFAULT_RECURRENCE_CONFIG.shortWindowDays),
        shortWindowCount: Number(cfg.ventana_corta_umbral ?? DEFAULT_RECURRENCE_CONFIG.shortWindowCount),
        longWindowDays: Number(cfg.ventana_larga_dias ?? DEFAULT_RECURRENCE_CONFIG.longWindowDays),
        longWindowCount: Number(cfg.ventana_larga_umbral ?? DEFAULT_RECURRENCE_CONFIG.longWindowCount),
        alertPostCorrective: cfg.alerta_post_correctiva !== false,
        alertProvisionalPending: cfg.alerta_provisional_pendiente !== false
      }
    };
  } catch (e: any) {
    const templates = fallbackStore.templates.length > 0 ? fallbackStore.templates : buildLocalSeededTemplates(machines);
    const actions = fallbackStore.correctiveActions.length > 0 ? fallbackStore.correctiveActions : buildLocalSeededActions(machines);
    return {
      schemaReady: false,
      schemaMessage: e?.message || 'No se pudo cargar el módulo de fiabilidad desde Supabase.',
      ...fallbackStore,
      templates,
      correctiveActions: actions
    };
  }
};

export const saveBreakdownAnalysis = async (analysis: BreakdownAnalysis): Promise<BreakdownAnalysis> => {
  if (!isConfigured || rpcAvailableCache === false) {
    const saved: BreakdownAnalysis = { ...analysis, id: analysis.id || `local-ba-${analysis.logId}`, updatedAt: new Date().toISOString() };
    const idx = fallbackStore.analyses.findIndex(a => a.logId === analysis.logId);
    if (idx >= 0) fallbackStore.analyses[idx] = saved;
    else fallbackStore.analyses.push(saved);
    return saved;
  }

  const { data, error } = await supabase.rpc('fiab_upsert_breakdown_analysis', {
    ...getAuthRpcParams(),
    p_payload: {
      registro_id: analysis.logId,
      maquina_id: analysis.machineId,
      componente_id: analysis.componentId || null,
      componente_afectado: analysis.affectedComponent || null,
      familia_propuesta: analysis.proposedFamily,
      familia_confirmada: analysis.confirmedFamily || null,
      familia_confirmada_flag: analysis.familyConfirmed,
      causa_raiz_confirmada: analysis.confirmedRootCause || null,
      tipo_reparacion: analysis.repairType,
      continuacion_de_registro_id: analysis.isContinuationOfLogId || null,
      grupo_incidencia_id: analysis.incidentGroupId || null,
      duracion_parada_min: analysis.stoppageMinutes ?? null,
      tiempo_reparacion_min: analysis.repairMinutes ?? null,
      tiempo_espera_repuestos_min: analysis.waitingPartsMinutes ?? null,
      coste_eur: analysis.costEur ?? null,
      accion_correctiva_id: analysis.correctiveActionId || null,
      notas: analysis.notes || null
    }
  });
  if (error) throw new Error(error.message);
  return mapAnalysisFromDb(data);
};

export const saveMachineComponent = async (comp: Omit<MachineComponent, 'id'> & { id?: string }): Promise<MachineComponent> => {
  if (!isConfigured || rpcAvailableCache === false) {
    const saved: MachineComponent = { ...comp, id: comp.id || `local-comp-${Date.now()}` };
    const idx = fallbackStore.components.findIndex(c => c.id === saved.id);
    if (idx >= 0) fallbackStore.components[idx] = saved;
    else fallbackStore.components.push(saved);
    return saved;
  }

  const { data, error } = await supabase.rpc('fiab_upsert_machine_component', {
    ...getAuthRpcParams(),
    p_payload: {
      id: comp.id || null,
      maquina_id: comp.machineId,
      codigo: comp.code || null,
      nombre: comp.name,
      descripcion: comp.description || null,
      activo: comp.activo
    }
  });
  if (error) throw new Error(error.message);
  return mapComponentFromDb(data);
};

export const saveInspectionTemplate = async (tpl: Omit<InspectionTemplate, 'id'> & { id?: string }): Promise<InspectionTemplate> => {
  if (!isConfigured || rpcAvailableCache === false) {
    const saved: InspectionTemplate = { ...tpl, id: tpl.id || tpl.code || `local-tpl-${Date.now()}` };
    const idx = fallbackStore.templates.findIndex(t => t.id === saved.id || t.code === saved.code);
    if (idx >= 0) fallbackStore.templates[idx] = saved;
    else fallbackStore.templates.push(saved);
    return saved;
  }

  const { data, error } = await supabase.rpc('fiab_upsert_inspection_template', {
    ...getAuthRpcParams(),
    p_payload: {
      id: tpl.id && !tpl.id.startsWith('CHK-') ? tpl.id : null,
      codigo: tpl.code,
      maquina_id: tpl.machineId || null,
      maquina_referencia: tpl.machineMatchHint,
      componente_id: tpl.componentId || null,
      componente_nombre: tpl.componentName || null,
      titulo: tpl.title,
      nota_contexto: tpl.contextNote || null,
      periodicidad: tpl.frequency,
      periodicidad_dias: tpl.frequencyDays,
      responsable_id: tpl.responsibleWorkerId || null,
      activo: tpl.activo,
      items: tpl.items.map((it, i) => ({
        orden: i + 1,
        descripcion: it.label,
        guia_tecnica: it.guidance || null,
        activo: it.activo
      }))
    }
  });
  if (error) throw new Error(error.message);
  return mapTemplateFromDb(data);
};

export const saveInspectionExecution = async (exec: Omit<InspectionExecution, 'id'>): Promise<InspectionExecution> => {
  if (!isConfigured || rpcAvailableCache === false) {
    const saved: InspectionExecution = { ...exec, id: `local-exec-${Date.now()}`, createdAt: new Date().toISOString() };
    fallbackStore.executions.unshift(saved);
    return saved;
  }

  const { data, error } = await supabase.rpc('fiab_save_inspection_execution', {
    ...getAuthRpcParams(),
    p_payload: {
      plantilla_id: exec.templateId,
      maquina_id: exec.machineId || null,
      componente_id: exec.componentId || null,
      fecha: exec.date,
      observaciones_generales: exec.generalNotes || null,
      anomalias_count: exec.anomaliesCount,
      comprobados_count: exec.completedCount,
      total_items: exec.totalItems,
      respuestas: exec.responses.map(r => ({
        item_id: r.itemId,
        item_texto: r.itemLabel,
        estado: r.status,
        observacion: r.observation || null,
        foto_url: r.photoDataUrl || null
      }))
    }
  });
  if (error) throw new Error(error.message);
  return mapExecutionFromDb(data);
};

export const saveCorrectiveAction = async (action: Omit<CorrectiveAction, 'id'> & { id?: string }): Promise<CorrectiveAction> => {
  if (!isConfigured || rpcAvailableCache === false) {
    const saved: CorrectiveAction = {
      ...action,
      id: action.id && !action.id.startsWith('proposal-') ? action.id : `local-ca-${Date.now()}`,
      isTemplateProposal: false,
      createdAt: action.createdAt || new Date().toISOString()
    };
    const idx = fallbackStore.correctiveActions.findIndex(a => a.id === saved.id);
    if (idx >= 0) fallbackStore.correctiveActions[idx] = saved;
    else fallbackStore.correctiveActions.unshift(saved);
    return saved;
  }

  const { data, error } = await supabase.rpc('fiab_upsert_corrective_action', {
    ...getAuthRpcParams(),
    p_payload: {
      id: action.id && !action.id.startsWith('proposal-') && !action.id.startsWith('local-') ? action.id : null,
      titulo: action.title,
      maquina_id: action.machineId || null,
      maquinas_ids: action.machineIds || [],
      maquina_etiqueta: action.machineLabel,
      componente_id: action.componentId || null,
      problema_detectado: action.problemDetected,
      averias_relacionadas: action.relatedLogIds || [],
      medida_correctiva: action.correctiveMeasure,
      responsable_id: action.responsibleWorkerId || null,
      fecha_prevista: action.plannedDate || null,
      fecha_implantacion_real: action.implementationDate || null,
      tipo_indicador: action.metricType,
      indicador_seguimiento: action.trackingIndicator,
      valor_inicial: action.initialValue ?? null,
      objetivo_descripcion: action.targetDescription,
      objetivo_reduccion_pct: action.targetReductionPct ?? null,
      objetivo_valor_absoluto: action.targetAbsoluteValue ?? null,
      resultado_posterior: action.posteriorResult ?? null,
      estado: action.status,
      ventana_evaluacion_dias: action.evaluationWindowDays || 60,
      notas: action.notes || null,
      es_propuesta_inicial: false
    }
  });
  if (error) throw new Error(error.message);
  return mapCorrectiveActionFromDb(data);
};

export const saveProductionDowntime = async (rec: ProductionDowntimeRecord): Promise<ProductionDowntimeRecord> => {
  if (!isConfigured || rpcAvailableCache === false) {
    const saved: ProductionDowntimeRecord = { ...rec, id: rec.id || `local-dt-${Date.now()}` };
    const idx = fallbackStore.downtimeRecords.findIndex(d => d.id === saved.id || (d.reportId === rec.reportId && d.cause === rec.cause && d.date === rec.date));
    if (idx >= 0) fallbackStore.downtimeRecords[idx] = saved;
    else fallbackStore.downtimeRecords.push(saved);
    return saved;
  }

  const { data, error } = await supabase.rpc('fiab_upsert_production_downtime', {
    ...getAuthRpcParams(),
    p_payload: {
      id: rec.id && !rec.id.startsWith('auto-') && !rec.id.startsWith('local-') ? rec.id : null,
      planta: rec.plant,
      linea: rec.line || 'GENERAL',
      parte_id: rec.reportId,
      fecha: rec.date,
      causa_parada: rec.cause,
      duracion_min: rec.durationMinutes,
      texto_origen: rec.sourceText,
      extraido_automaticamente: rec.extractedAutomatically,
      estado_validacion: rec.validationStatus,
      registro_averia_id: rec.linkedMaintenanceLogId || null,
      notas: rec.notes || null
    }
  });
  if (error) throw new Error(error.message);
  return mapDowntimeFromDb(data);
};

export const saveDataQualityResolution = async (res: DataQualityResolution): Promise<DataQualityResolution> => {
  if (!isConfigured || rpcAvailableCache === false) {
    const saved: DataQualityResolution = { ...res, id: res.id || `local-dq-${Date.now()}`, resolvedAt: new Date().toISOString() };
    const idx = fallbackStore.dataQualityResolutions.findIndex(r => r.issueKey === res.issueKey);
    if (idx >= 0) fallbackStore.dataQualityResolutions[idx] = saved;
    else fallbackStore.dataQualityResolutions.push(saved);
    return saved;
  }

  const { data, error } = await supabase.rpc('fiab_upsert_data_quality_resolution', {
    ...getAuthRpcParams(),
    p_payload: {
      clave_incidencia: res.issueKey,
      tipo_anomalia: res.issueType,
      maquina_id: res.machineId || null,
      registro_id: res.recordId || null,
      estado: res.status,
      justificacion: res.justification
    }
  });
  if (error) throw new Error(error.message);
  return mapResolutionFromDb(data);
};

export const saveRecurrenceConfig = async (cfg: RecurrenceConfig): Promise<RecurrenceConfig> => {
  if (!isConfigured || rpcAvailableCache === false) {
    fallbackStore.recurrenceConfig = { ...cfg };
    return cfg;
  }
  const { error } = await supabase.rpc('fiab_save_recurrence_config', {
    ...getAuthRpcParams(),
    p_payload: {
      ventana_corta_dias: cfg.shortWindowDays,
      ventana_corta_umbral: cfg.shortWindowCount,
      ventana_larga_dias: cfg.longWindowDays,
      ventana_larga_umbral: cfg.longWindowCount,
      alerta_post_correctiva: cfg.alertPostCorrective,
      alerta_provisional_pendiente: cfg.alertProvisionalPending
    }
  });
  if (error) throw new Error(error.message);
  return cfg;
};
