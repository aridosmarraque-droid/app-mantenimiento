import {
  BreakdownAnalysis,
  BreakdownFamily,
  CPDailyReport,
  CRDailyReport,
  CorrectiveAction,
  DataQualityIssueType,
  DataQualityResolution,
  Machine,
  OperationLog,
  ProductionDowntimeCause,
  ProductionDowntimeRecord,
  RecurrenceAlert,
  RecurrenceConfig
} from '../types';

// --- HELPERS DE NORMALIZACIÓN ---

export const normalizeText = (text?: string | null): string =>
  String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export const toISODateKey = (d: Date | string): string => {
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.substring(0, 10);
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

// ============================================================================
// 1. CLASIFICACIÓN AUTOMÁTICA DE AVERÍAS (16 FAMILIAS) — PROPUESTA SIN MUTAR TEXTO
// ============================================================================

const FAMILY_RULES: { family: BreakdownFamily; patterns: RegExp[]; componentHint: string }[] = [
  {
    family: 'Latiguillos y manguitos',
    patterns: [/latiguill/, /manguit/, /racor/, /tubo flexible/, /flexible hidraul/, /tuberia flexible/],
    componentHint: 'Latiguillo / Manguito'
  },
  {
    family: 'Mallas y telas de cribado',
    patterns: [/malla/, /tela/, /crib/, /panel.*crib/, /tamiz/, /bandeja.*crib/],
    componentHint: 'Malla / Tela de cribado'
  },
  {
    family: 'Correas y poleas',
    patterns: [/correa/, /polea/, /tensor.*correa/, /patina.*correa/, /transmision.*correa/],
    componentHint: 'Correas / Poleas'
  },
  {
    family: 'Reductores',
    patterns: [/reductor/, /grupo conico/, /corona.*reductor/, /pinon.*reductor/],
    componentHint: 'Reductor'
  },
  {
    family: 'Rodamientos',
    patterns: [/rodamiento/, /cojinete/, /chumacera/, /rodillo/, /tambor.*cinta/, /buje/],
    componentHint: 'Rodamiento / Rodillo'
  },
  {
    family: 'Baterías y arranque',
    patterns: [/bateria/, /arranque/, /motor de arranque/, /alternador/, /bornes/, /no arranca/, /bendix/],
    componentHint: 'Batería / Arranque'
  },
  {
    family: 'Sistema eléctrico',
    patterns: [/electr/, /cable/, /fusible/, /rele/, /sensor/, /interruptor/, /cuadro/, /contactor/, /termico/, /cortocircuito/, /faro/, /foco/, /bobina/, /electrovalvula/, /enchufe/, /centralita/],
    componentHint: 'Sistema eléctrico'
  },
  {
    family: 'Refrigeración',
    patterns: [/refriger/, /radiador/, /termostato/, /bomba.*agua/, /anticongel/, /calentamiento/, /sobrecalent/, /temperatura.*agua/, /intarder/, /ventilador.*motor/],
    componentHint: 'Circuito de refrigeración'
  },
  {
    family: 'Sistema hidráulico',
    patterns: [/hidraul/, /botella/, /cilindro/, /bomba.*hidraul/, /distribuidor/, /valvula.*presion/, /reten.*botella/, /fuga.*aceite.*hidraul/, /aceite hidraul/, /circuito hidraul/],
    componentHint: 'Sistema hidráulico'
  },
  {
    family: 'Frenos y dirección',
    patterns: [/freno/, /pastilla/, /disco.*freno/, /zapata/, /direccion/, /orbitrol/, /neumatic.*freno/, /calderin/, /compresor.*aire/, /valvula.*freno/, /retarder/],
    componentHint: 'Frenos / Dirección'
  },
  {
    family: 'Neumáticos',
    patterns: [/neumatic/, /rueda/, /pinchaz/, /cubierta/, /llanta/, /valvula.*rueda/, /reventon/],
    componentHint: 'Neumáticos'
  },
  {
    family: 'Engrase',
    patterns: [/engrase/, /engrasador/, /grasa/, /bomba.*grasa/, /engrase central/],
    componentHint: 'Sistema de engrase'
  },
  {
    family: 'Transmisión',
    patterns: [/transmision/, /cardan/, /palier/, /diferencial/, /caja.*cambio/, /embrague/, /convertidor/, /grupo.*traccion/, /eje.*trasero/, /eje.*delantero/, /cruceta/],
    componentHint: 'Transmisión'
  },
  {
    family: 'Motor',
    patterns: [/motor/, /inyector/, /turbo/, /culata/, /cig.?enal/, /piston/, /aceite.*motor/, /presion.*aceite/, /bomba.*inyeccion/, /filtro.*gasoil/, /escape/, /valvula.*motor/],
    componentHint: 'Motor'
  },
  {
    family: 'Desgaste estructural',
    patterns: [/chasis/, /solda/, /fisura/, /grieta/, /rotura.*chapa/, /diente/, /cazo/, /cuchilla/, /forro/, /blindaje/, /tolva/, /estructura/, /soporte/, /anclaje/, /bulon/, /casquillo/, /cadena/, /teja/, /segmento/, /mandibula/, /cono/, /esparrago/, /silentblock/],
    componentHint: 'Estructura / Desgaste'
  }
];

const PROVISIONAL_PATTERN = /provisional|temporal|apano|parche|pendiente.*definitiv|hasta.*recib|hasta.*repuesto|de momento|solucion.*provisional|reparacion.*provisional/;

export interface AutoClassificationResult {
  proposedFamily: BreakdownFamily;
  componentHint: string;
  looksProvisional: boolean;
  detectedComponentCode?: string;
}

export const classifyBreakdownAuto = (cause?: string, solution?: string): AutoClassificationResult => {
  const combined = normalizeText(`${cause || ''} ${solution || ''}`);
  const looksProvisional = PROVISIONAL_PATTERN.test(combined);

  // Detectar mención explícita de cinta 5 / HP100 o botella central
  let detectedComponentCode: string | undefined;
  if (/cinta\s*(n.?|numero)?\s*5|hp\s*100|hp100/.test(combined)) {
    detectedComponentCode = 'Cinta nº 5 alimentación HP100';
  } else if (/botella\s*central/.test(combined)) {
    detectedComponentCode = 'Botella central';
  } else if (/intarder/.test(combined)) {
    detectedComponentCode = 'Circuito intarder';
  } else if (/bajo\s*(la\s*)?cabina/.test(combined)) {
    detectedComponentCode = 'Latiguillos bajo cabina';
  }

  for (const rule of FAMILY_RULES) {
    if (rule.patterns.some(p => p.test(combined))) {
      return {
        proposedFamily: rule.family,
        componentHint: detectedComponentCode || rule.componentHint,
        looksProvisional,
        detectedComponentCode
      };
    }
  }

  return {
    proposedFamily: 'Otros',
    componentHint: detectedComponentCode || 'General',
    looksProvisional,
    detectedComponentCode
  };
};

// ============================================================================
// 2. CÁLCULO DE PARETO (MÁQUINAS Y FAMILIAS DE AVERÍA)
// ============================================================================

export interface ParetoItem {
  key: string;
  label: string;
  count: number;
  percentage: number;
  cumulativePct: number;
  stoppageHours?: number;
}

export const computePareto = (items: { key: string; label: string; count: number; stoppageHours?: number }[]): ParetoItem[] => {
  const sorted = [...items].filter(i => i.count > 0).sort((a, b) => b.count - a.count);
  const total = sorted.reduce((acc, i) => acc + i.count, 0);
  if (total === 0) return [];

  let cumulative = 0;
  return sorted.map(item => {
    const pct = (item.count / total) * 100;
    cumulative += pct;
    return {
      key: item.key,
      label: item.label,
      count: item.count,
      percentage: Number(pct.toFixed(1)),
      cumulativePct: Number(Math.min(100, cumulative).toFixed(1)),
      stoppageHours: item.stoppageHours
    };
  });
};

// ============================================================================
// 3. DETECCIÓN DE AVERÍAS RECURRENTES (CONFIGURABLE, DISTINGUIENDO CONTINUACIONES)
// ============================================================================

export interface EnrichedBreakdown {
  log: OperationLog;
  machine?: Machine;
  analysis?: BreakdownAnalysis;
  effectiveFamily: BreakdownFamily;
  isFamilyConfirmed: boolean;
  componentLabel: string;
  effectiveStoppageMinutes: number | null; // null = desconocido, NUNCA 0
  repairType: 'PROVISIONAL' | 'DEFINITIVA' | 'PENDIENTE';
  isContinuation: boolean;
  likelySameRepairContinuation: boolean;
}

export const enrichBreakdowns = (
  breakdownLogs: OperationLog[],
  machinesById: Map<string, Machine>,
  analysesByLogId: Map<string, BreakdownAnalysis>
): EnrichedBreakdown[] => {
  const sorted = [...breakdownLogs].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const enriched: EnrichedBreakdown[] = [];

  for (const log of sorted) {
    const analysis = analysesByLogId.get(log.id);
    const auto = classifyBreakdownAuto(log.breakdownCause, log.breakdownSolution);
    const effectiveFamily: BreakdownFamily =
      (analysis?.familyConfirmed && analysis?.confirmedFamily)
        ? analysis.confirmedFamily
        : (analysis?.confirmedFamily || analysis?.proposedFamily || auto.proposedFamily);

    const componentLabel =
      analysis?.affectedComponent?.trim() ||
      auto.componentHint;

    const effectiveStoppageMinutes =
      analysis?.stoppageMinutes != null
        ? analysis.stoppageMinutes
        : (log.stoppageMinutes != null ? log.stoppageMinutes : null);

    const repairType =
      analysis?.repairType ||
      (auto.looksProvisional ? 'PROVISIONAL' : 'PENDIENTE');

    const isContinuation = Boolean(analysis?.isContinuationOfLogId);

    // Heurística prudente: si hay otra avería de la misma máquina y misma familia en <= 2 días y texto muy similar,
    // marcarla como "posible continuación de misma reparación" para revisión del responsable
    let likelySameRepairContinuation = false;
    if (!isContinuation) {
      const prevSame = enriched.find(prev => {
        if (prev.log.machineId !== log.machineId) return false;
        if (prev.effectiveFamily !== effectiveFamily) return false;
        const diffDays = Math.abs(new Date(log.date).getTime() - new Date(prev.log.date).getTime()) / (1000 * 60 * 60 * 24);
        if (diffDays > 2) return false;
        const t1 = normalizeText(prev.log.breakdownCause);
        const t2 = normalizeText(log.breakdownCause);
        if (!t1 || !t2) return false;
        return t1 === t2 || (t1.length > 10 && (t2.includes(t1.slice(0, 12)) || t1.includes(t2.slice(0, 12))));
      });
      if (prevSame) likelySameRepairContinuation = true;
    }

    enriched.push({
      log,
      machine: machinesById.get(log.machineId),
      analysis,
      effectiveFamily,
      isFamilyConfirmed: Boolean(analysis?.familyConfirmed),
      componentLabel,
      effectiveStoppageMinutes,
      repairType,
      isContinuation,
      likelySameRepairContinuation
    });
  }

  return enriched;
};

export const detectRecurrentBreakdowns = (
  enrichedBreakdowns: EnrichedBreakdown[],
  config: RecurrenceConfig,
  correctiveActions: CorrectiveAction[]
): RecurrenceAlert[] => {
  const alerts: RecurrenceAlert[] = [];

  // Agrupar solo eventos independientes (excluyendo continuaciones confirmadas de una misma reparación)
  const independent = enrichedBreakdowns.filter(e => !e.isContinuation);
  const byGroup = new Map<string, EnrichedBreakdown[]>();

  independent.forEach(item => {
    const key = `${item.log.machineId}__${item.effectiveFamily}__${normalizeText(item.componentLabel)}`;
    const list = byGroup.get(key) || [];
    list.push(item);
    byGroup.set(key, list);
  });

  byGroup.forEach((items, key) => {
    const sorted = [...items].sort((a, b) => new Date(a.log.date).getTime() - new Date(b.log.date).getTime());
    const latest = sorted[sorted.length - 1];
    const machineName = latest.machine
      ? `${latest.machine.companyCode ? `[${latest.machine.companyCode}] ` : ''}${latest.machine.name}`
      : 'Máquina desconocida';

    const latestTime = new Date(latest.log.date).getTime();

    // 1. Ventana corta (p.ej. >= 2 en 30 días)
    const shortCutoff = latestTime - config.shortWindowDays * 86400000;
    const inShort = sorted.filter(i => new Date(i.log.date).getTime() >= shortCutoff);
    if (inShort.length >= config.shortWindowCount) {
      alerts.push({
        id: `short-${key}`,
        type: 'SHORT_WINDOW',
        severity: 'HIGH',
        machineId: latest.log.machineId,
        machineName,
        componentLabel: latest.componentLabel,
        family: latest.effectiveFamily,
        occurrencesCount: inShort.length,
        windowDays: config.shortWindowDays,
        logIds: inShort.map(i => i.log.id),
        latestDate: new Date(latest.log.date),
        summary: `${inShort.length} averías similares en ${config.shortWindowDays} días (${latest.effectiveFamily} · ${latest.componentLabel}). Coincidencia automática pendiente de confirmar causa raíz.`,
        isConfirmedRootCause: inShort.some(i => Boolean(i.analysis?.confirmedRootCause))
      });
    }

    // 2. Ventana larga (p.ej. >= 3 en 90 días)
    const longCutoff = latestTime - config.longWindowDays * 86400000;
    const inLong = sorted.filter(i => new Date(i.log.date).getTime() >= longCutoff);
    if (inLong.length >= config.longWindowCount) {
      alerts.push({
        id: `long-${key}`,
        type: 'LONG_WINDOW',
        severity: inLong.length >= config.longWindowCount + 2 ? 'HIGH' : 'MEDIUM',
        machineId: latest.log.machineId,
        machineName,
        componentLabel: latest.componentLabel,
        family: latest.effectiveFamily,
        occurrencesCount: inLong.length,
        windowDays: config.longWindowDays,
        logIds: inLong.map(i => i.log.id),
        latestDate: new Date(latest.log.date),
        summary: `${inLong.length} averías similares en ${config.longWindowDays} días (${latest.effectiveFamily} · ${latest.componentLabel}).`,
        isConfirmedRootCause: inLong.some(i => Boolean(i.analysis?.confirmedRootCause))
      });
    }
  });

  // 3. Reincidencia después de una acción correctiva implantada
  if (config.alertPostCorrective) {
    correctiveActions.forEach(action => {
      if (!action.implementationDate || !action.machineId) return;
      const implTime = new Date(action.implementationDate).getTime();
      if (isNaN(implTime)) return;

      const postLogs = independent.filter(e => {
        if (e.log.machineId !== action.machineId && !(action.machineIds || []).includes(e.log.machineId)) return false;
        return new Date(e.log.date).getTime() > implTime;
      });

      if (postLogs.length > 0) {
        const latest = postLogs[postLogs.length - 1];
        const machineName = latest.machine
          ? `${latest.machine.companyCode ? `[${latest.machine.companyCode}] ` : ''}${latest.machine.name}`
          : action.machineLabel;
        alerts.push({
          id: `post-ca-${action.id}`,
          type: 'POST_CORRECTIVE',
          severity: 'HIGH',
          machineId: latest.log.machineId,
          machineName,
          componentLabel: latest.componentLabel,
          family: latest.effectiveFamily,
          occurrencesCount: postLogs.length,
          logIds: postLogs.map(p => p.log.id),
          latestDate: new Date(latest.log.date),
          summary: `${postLogs.length} avería(s) registrada(s) tras implantar la acción correctiva «${action.title}» (${action.implementationDate}).`,
          isConfirmedRootCause: Boolean(latest.analysis?.confirmedRootCause),
          relatedCorrectiveActionId: action.id
        });
      }
    });
  }

  // 4. Reparación provisional pendiente de solución definitiva
  if (config.alertProvisionalPending) {
    enrichedBreakdowns
      .filter(e => e.repairType === 'PROVISIONAL')
      .forEach(item => {
        const machineName = item.machine
          ? `${item.machine.companyCode ? `[${item.machine.companyCode}] ` : ''}${item.machine.name}`
          : 'Máquina desconocida';
        alerts.push({
          id: `prov-${item.log.id}`,
          type: 'PROVISIONAL_PENDING',
          severity: 'MEDIUM',
          machineId: item.log.machineId,
          machineName,
          componentLabel: item.componentLabel,
          family: item.effectiveFamily,
          occurrencesCount: 1,
          logIds: [item.log.id],
          latestDate: new Date(item.log.date),
          summary: `Reparación marcada/detectada como provisional el ${new Date(item.log.date).toLocaleDateString('es-ES')} pendiente de solución definitiva.`,
          isConfirmedRootCause: Boolean(item.analysis?.confirmedRootCause)
        });
      });
  }

  return alerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'HIGH' ? -1 : 1;
    return b.latestDate.getTime() - a.latestDate.getTime();
  });
};

// ============================================================================
// 4. EXTRACCIÓN DE PARADAS DE PRODUCCIÓN DESDE COMENTARIOS (CP Y CR)
//    — NO altera comentarios originales, NO inventa duraciones, evita doble conteo
// ============================================================================

const DOWNTIME_CAUSE_RULES: { cause: ProductionDowntimeCause; patterns: RegExp[] }[] = [
  { cause: 'REPOSTAJES', patterns: [/repost/, /gasoil/, /combustible/, /echar\s*gasoil/, /llenar\s*deposito/] },
  { cause: 'FALTA_MAQUINARIA_ALIMENTACION', patterns: [/escollera/, /sin\s*retro/, /retro.*cargando/, /cargando\s*escollera/, /falta\s*de\s*(retro|pala|camion|dumper|maquinaria)/, /sin\s*camion/, /sin\s*pala/, /maquina.*fuera/, /alimentacion.*planta/] },
  { cause: 'FALTA_MATERIAL', patterns: [/falta\s*(de\s*)?material/, /sin\s*material/, /sin\s*piedra/, /sin\s*arido/, /sin\s*alimentar/, /no\s*hay\s*material/, /falta\s*de\s*piedra/] },
  { cause: 'SILOS_LLENOS', patterns: [/silo.*lleno/, /silos\s*llenos/, /tolva\s*llena/, /acopio\s*lleno/, /parada.*silo/] },
  { cause: 'ATRANQUES', patterns: [/atranq/, /atasc/, /emboz/, /piedra\s*grande/, /bloqueo\s*boca/, /tapon/] },
  { cause: 'AVERIA_ELECTRICA', patterns: [/averia\s*electr/, /fallo\s*electr/, /salta\s*(el\s*)?termico/, /diferencial/, /cuadro\s*electr/, /sin\s*luz/, /corte\s*(de\s*)?luz/, /grupo\s*electrogeno/, /motor\s*quemado/, /fusible/, /contactor/] },
  { cause: 'AVERIA_MECANICA', patterns: [/averia/, /rotura/, /rompe/, /correa/, /malla/, /cinta/, /rodamiento/, /reductor/, /latiguillo/, /soldar/, /soldadura/, /reparacion/, /mecanico/, /molino\s*parado/, /machacadora\s*averi/] },
  { cause: 'MANTENIMIENTO_PROGRAMADO', patterns: [/mantenimiento/, /engrase/, /revision/, /cambio\s*(de\s*)?(aceite|filtros|mallas|martillos|forros)/, /preventivo/] },
  { cause: 'VOLADURAS', patterns: [/voladura/, /barreno/, /tiro\s*cantera/, /explosiv/] },
  { cause: 'LLUVIA', patterns: [/lluvia/, /lloviendo/, /agua.*barro/, /barro/, /temporal/, /tormenta/, /viento\s*fuerte/] },
  { cause: 'LIMPIEZA', patterns: [/limpieza/, /limpiando/, /limpiar/, /desbroce/, /sacar\s*lodos/] },
  { cause: 'FALTA_DEMANDA', patterns: [/falta\s*de\s*demanda/, /sin\s*pedidos/, /no\s*hace\s*falta/, /stock\s*suficiente/, /sin\s*necesidad/, /no\s*se\s*arranca.*lavado/, /no\s*hace\s*falta\s*lavar/] }
];

/**
 * Extrae duración en minutos SOLO si está explícitamente escrita en el texto.
 * Si no hay duración explícita, devuelve null (NUNCA inventa duraciones).
 */
export const extractExplicitDurationMinutes = (segment: string): number | null => {
  const s = normalizeText(segment);
  if (!s) return null;

  // Caso "1h 20m", "1 h 30 min", "2 horas y 15 minutos"
  const hmMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hs|hora|horas)\s*(?:y\s*)?(\d+)\s*(?:m|min|mins|minuto|minutos|')/);
  if (hmMatch) {
    const h = parseFloat(hmMatch[1].replace(',', '.'));
    const m = parseInt(hmMatch[2], 10);
    if (!isNaN(h) && !isNaN(m) && h >= 0 && h <= 16 && m >= 0 && m < 60) {
      return Math.round(h * 60 + m);
    }
  }

  // Caso "media hora" / "1/2 hora"
  if (/media\s*hora|1\/2\s*hora/.test(s)) return 30;
  if (/cuarto\s*de\s*hora|1\/4\s*hora/.test(s)) return 15;
  if (/hora\s*y\s*media/.test(s)) return 90;

  // Caso "45 min", "30 minutos", "25'"
  const minMatch = s.match(/(\d+)\s*(?:min|mins|minuto|minutos|')/);
  if (minMatch) {
    const m = parseInt(minMatch[1], 10);
    if (!isNaN(m) && m > 0 && m <= 600) return m;
  }

  // Caso "1,5 h", "2 horas" (evitar confundir con lecturas de horómetro como 14500h)
  const hMatch = s.match(/\b(\d(?:[.,]\d+)?)\s*(?:h|hs|hora|horas)\b/);
  if (hMatch) {
    const h = parseFloat(hMatch[1].replace(',', '.'));
    if (!isNaN(h) && h > 0 && h <= 12) return Math.round(h * 60);
  }

  // Rango horario explícito "de 10:00 a 10:45" o "10:15-11:00"
  const rangeMatch = s.match(/(\d{1,2}):(\d{2})\s*(?:a|-|hasta)\s*(\d{1,2}):(\d{2})/);
  if (rangeMatch) {
    const startM = parseInt(rangeMatch[1], 10) * 60 + parseInt(rangeMatch[2], 10);
    const endM = parseInt(rangeMatch[3], 10) * 60 + parseInt(rangeMatch[4], 10);
    const diff = endM - startM;
    if (diff > 0 && diff <= 600) return diff;
  }

  return null;
};

export const extractProductionDowntimesFromComments = (
  cpReports: CPDailyReport[],
  crReports: CRDailyReport[],
  savedRecords: ProductionDowntimeRecord[],
  maintenanceBreakdowns: OperationLog[],
  machines: Machine[],
  costCentersById: Map<string, string>
): ProductionDowntimeRecord[] => {
  const savedByKey = new Map<string, ProductionDowntimeRecord>();
  savedRecords.forEach(r => {
    savedByKey.set(`${r.plant}_${r.reportId}_${r.cause}`, r);
  });

  // Índice de averías de mantenimiento por fecha y planta para evitar doble conteo
  const breakdownByDatePlant = new Map<string, OperationLog[]>();
  maintenanceBreakdowns.forEach(log => {
    const dateKey = toISODateKey(log.date);
    const m = machines.find(mm => mm.id === log.machineId);
    const centerName = normalizeText(m ? costCentersById.get(m.costCenterId) : '');
    const plantTag = centerName.includes('pura') ? 'CP' : centerName.includes('rodado') ? 'CR' : 'OTHER';
    if (plantTag === 'CP' || plantTag === 'CR') {
      const k = `${plantTag}_${dateKey}`;
      const list = breakdownByDatePlant.get(k) || [];
      list.push(log);
      breakdownByDatePlant.set(k, list);
    }
  });

  const results: ProductionDowntimeRecord[] = [...savedRecords];
  const existingKeys = new Set(savedRecords.map(r => `${r.plant}_${r.reportId}_${r.cause}`));

  const processReport = (
    plant: 'CP' | 'CR',
    reportId: string,
    date: Date,
    rawComments?: string,
    rawAiAnalysis?: string,
    lineHint: ProductionDowntimeRecord['line'] = 'GENERAL'
  ) => {
    const combinedRaw = [rawComments, rawAiAnalysis].filter(Boolean).join(' | ').trim();
    if (!combinedRaw) return;

    const dateStr = toISODateKey(date);
    // Dividir en frases / cláusulas para extraer causas múltiples sin mezclar duraciones
    const segments = combinedRaw.split(/[.;\n]+|\s+\|\s+/).map(s => s.trim()).filter(Boolean);
    const matchedCausesInReport = new Set<ProductionDowntimeCause>();

    for (const seg of segments) {
      const normSeg = normalizeText(seg);
      if (normSeg.length < 3) continue;

      let matchedCause: ProductionDowntimeCause | null = null;
      for (const rule of DOWNTIME_CAUSE_RULES) {
        if (rule.patterns.some(p => p.test(normSeg))) {
          matchedCause = rule.cause;
          break;
        }
      }

      if (!matchedCause && /parada|parado|paro\b|interrup/.test(normSeg)) {
        matchedCause = 'CAUSA_DESCONOCIDA';
      }

      if (!matchedCause) continue;
      if (matchedCausesInReport.has(matchedCause)) continue;
      matchedCausesInReport.add(matchedCause);

      const dedupeKey = `${plant}_${reportId}_${matchedCause}`;
      if (existingKeys.has(dedupeKey)) continue;

      const durationMinutes = extractExplicitDurationMinutes(seg);

      // Comprobar si existe una avería de mantenimiento el mismo día en esa planta para prevenir doble conteo
      let linkedMaintenanceLogId: string | null = null;
      if (matchedCause === 'AVERIA_MECANICA' || matchedCause === 'AVERIA_ELECTRICA') {
        const sameDayBreakdowns = breakdownByDatePlant.get(`${plant}_${dateStr}`) || [];
        if (sameDayBreakdowns.length > 0) {
          linkedMaintenanceLogId = sameDayBreakdowns[0].id;
        }
      }

      let detectedLine = lineHint;
      if (plant === 'CP') {
        if (/machacadora/.test(normSeg)) detectedLine = 'MACHACADORA';
        else if (/molino/.test(normSeg)) detectedLine = 'MOLINOS';
      } else {
        if (/lavado/.test(normSeg)) detectedLine = 'LAVADO';
        else if (/trituracion|hp\s*100|hp100/.test(normSeg)) detectedLine = 'TRITURACION';
      }

      results.push({
        id: `auto-${dedupeKey}`,
        plant,
        line: detectedLine,
        reportId,
        date: dateStr,
        cause: matchedCause,
        durationMinutes,
        sourceText: rawComments || combinedRaw,
        extractedAutomatically: true,
        validationStatus: 'PROPOSED',
        linkedMaintenanceLogId
      });
      existingKeys.add(dedupeKey);
    }
  };

  cpReports.forEach(r => processReport('CP', r.id, r.date, r.comments, r.aiAnalysis, 'GENERAL'));
  crReports.forEach(r => processReport('CR', r.id, r.date, r.comments, r.aiAnalysis, 'GENERAL'));

  return results.sort((a, b) => b.date.localeCompare(a.date));
};

// ============================================================================
// 5. CONTROL DE CONSUMOS ANORMALES DE FLUIDOS (UMBRAL INDIVIDUAL POR MÁQUINA)
// ============================================================================

export type FluidKind = 'hydraulic' | 'motor' | 'coolant';

export interface MachineFluidAnomalySummary {
  machine: Machine;
  unitLabel: 'h' | 'km';
  counterReliable: boolean;
  reliabilityNote: string;
  periodTotals: { hydraulic: number; motor: number; coolant: number; workedDelta: number | null; logsCount: number };
  periodRatesPer100: { hydraulic: number | null; motor: number | null; coolant: number | null };
  historicalBaselinePer100: { hydraulic: number | null; motor: number | null; coolant: number | null };
  historicalAvgEventLiters: { hydraulic: number; motor: number; coolant: number };
  alerts: {
    fluid: FluidKind;
    fluidLabel: string;
    severity: 'HIGH' | 'MEDIUM';
    periodLiters: number;
    periodRatePer100: number | null;
    baselineRatePer100: number | null;
    ratioVsBaseline: number;
    explanation: string;
  }[];
  timeline: {
    date: string;
    hours: number;
    hydraulic: number;
    motor: number;
    coolant: number;
  }[];
}

export const isLikelyKmMachine = (machine: Machine): boolean => {
  if (machine.counterUnit === 'KM') return true;
  const txt = normalizeText(`${machine.companyCode || ''} ${machine.name || ''}`);
  return /\btr-\d|camion|furgon|furgoneta|pickup|pick-up|turismo|coche|renault kerax|mercedes|iveco|man\b|scania|volvo fh|volvo fm/.test(txt);
};

export const analyzeFleetFluidAnomalies = (
  machines: Machine[],
  allLevelLogs: OperationLog[],
  periodStart: Date,
  periodEnd: Date
): MachineFluidAnomalySummary[] => {
  const startMs = periodStart.getTime();
  const endMs = periodEnd.getTime();

  const logsByMachine = new Map<string, OperationLog[]>();
  allLevelLogs.forEach(log => {
    const list = logsByMachine.get(log.machineId) || [];
    list.push(log);
    logsByMachine.set(log.machineId, list);
  });

  const summaries: MachineFluidAnomalySummary[] = [];

  for (const machine of machines) {
    const mLogs = (logsByMachine.get(machine.id) || [])
      .filter(l => (l.hydraulicOil || 0) > 0 || (l.motorOil || 0) > 0 || (l.coolant || 0) > 0)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    if (mLogs.length === 0) continue;

    // Verificar fiabilidad del contador de esta máquina (evitar retrocesos o unidad sin confirmar)
    let hasBackwards = false;
    let hasExtremeJump = false;
    for (let i = 1; i < mLogs.length; i++) {
      const prev = mLogs[i - 1];
      const curr = mLogs[i];
      const delta = curr.hoursAtExecution - prev.hoursAtExecution;
      const days = Math.max(1, (new Date(curr.date).getTime() - new Date(prev.date).getTime()) / 86400000);
      if (delta < 0) hasBackwards = true;
      if (machine.counterUnit !== 'KM' && delta / days > 24 && delta > 300) hasExtremeJump = true;
    }

    const likelyKm = isLikelyKmMachine(machine);
    const unitLabel: 'h' | 'km' = machine.counterUnit === 'KM' ? 'km' : 'h';
    const unitMismatchWarning = likelyKm && machine.counterUnit !== 'KM' && !machine.counterVerified;
    const counterReliable = Boolean(machine.requiresHours) && !hasBackwards && !hasExtremeJump && !unitMismatchWarning;

    const reliabilityNote = !machine.requiresHours
      ? 'Equipo sin contador de horas/km activo: solo se muestran litros totales.'
      : unitMismatchWarning
      ? 'Posible contador en km sin verificar unidad: tasa por 100h omitida hasta verificar.'
      : hasBackwards
      ? 'Lecturas de contador con retroceso detectado: tasa por 100u omitida hasta revisar en Calidad de Datos.'
      : hasExtremeJump
      ? 'Incremento de contador anómalo detectado: tasa omitida hasta validar.'
      : machine.counterVerified
      ? `Contador verificado (${unitLabel}).`
      : `Contador coherente (${unitLabel}, pendiente verificación formal).`;

    const periodLogs = mLogs.filter(l => {
      const ms = new Date(l.date).getTime();
      return ms >= startMs && ms <= endMs;
    });
    const histLogs = mLogs.filter(l => new Date(l.date).getTime() < startMs);

    const sumFluid = (arr: OperationLog[], field: 'hydraulicOil' | 'motorOil' | 'coolant') =>
      arr.reduce((acc, l) => acc + (Number(l[field]) || 0), 0);

    const periodHyd = sumFluid(periodLogs, 'hydraulicOil');
    const periodMot = sumFluid(periodLogs, 'motorOil');
    const periodCool = sumFluid(periodLogs, 'coolant');

    if (periodLogs.length === 0 && histLogs.length === 0) continue;

    // Delta de horas/km en periodo usando ancla anterior si existe
    let periodDelta: number | null = null;
    if (counterReliable && periodLogs.length > 0) {
      const anchor = histLogs.length > 0 ? histLogs[histLogs.length - 1] : periodLogs[0];
      const last = periodLogs[periodLogs.length - 1];
      const d = last.hoursAtExecution - anchor.hoursAtExecution;
      if (d > 0) periodDelta = d;
    }

    // Delta histórico
    let histDelta: number | null = null;
    if (counterReliable && histLogs.length >= 2) {
      const d = histLogs[histLogs.length - 1].hoursAtExecution - histLogs[0].hoursAtExecution;
      if (d > 0) histDelta = d;
    }

    const rate = (liters: number, delta: number | null) =>
      delta && delta >= 10 ? Number(((liters / delta) * 100).toFixed(2)) : null;

    const periodRates = {
      hydraulic: rate(periodHyd, periodDelta),
      motor: rate(periodMot, periodDelta),
      coolant: rate(periodCool, periodDelta)
    };

    const histHyd = sumFluid(histLogs, 'hydraulicOil');
    const histMot = sumFluid(histLogs, 'motorOil');
    const histCool = sumFluid(histLogs, 'coolant');

    const baselineRates = {
      hydraulic: rate(histHyd, histDelta),
      motor: rate(histMot, histDelta),
      coolant: rate(histCool, histDelta)
    };

    // Baseline mensual individual (cuando no hay contador fiable o histórico de tasas)
    const histSpanMonths = histLogs.length >= 2
      ? Math.max(1, (new Date(histLogs[histLogs.length - 1].date).getTime() - new Date(histLogs[0].date).getTime()) / (86400000 * 30))
      : 1;
    const periodSpanMonths = Math.max(0.5, (endMs - startMs) / (86400000 * 30));

    const alerts: MachineFluidAnomalySummary['alerts'] = [];

    const evaluateFluid = (kind: FluidKind, fluidLabel: string, pLiters: number, hLiters: number, pRate: number | null, bRate: number | null) => {
      if (pLiters <= 0) return;

      // 1. Comparación por tasa L/100u contra el histórico individual de ESTA máquina
      if (pRate !== null && bRate !== null && bRate > 0) {
        const ratio = pRate / bRate;
        if (ratio >= 1.6 && pLiters >= 5) {
          alerts.push({
            fluid: kind,
            fluidLabel,
            severity: ratio >= 2.2 ? 'HIGH' : 'MEDIUM',
            periodLiters: Number(pLiters.toFixed(1)),
            periodRatePer100: pRate,
            baselineRatePer100: bRate,
            ratioVsBaseline: Number(ratio.toFixed(2)),
            explanation: `Tasa ${pRate} L/100${unitLabel} frente a base histórica propia de ${bRate} L/100${unitLabel} (${ratio.toFixed(1)}x). Revisar si obedece a cambio/reposición planificada o fuga.`
          });
        }
        return;
      }

      // 2. Comparación por volumen mensualizado contra el histórico propio de la máquina
      if (histLogs.length >= 2 && hLiters > 0) {
        const histPerMonth = hLiters / histSpanMonths;
        const periodPerMonth = pLiters / periodSpanMonths;
        const ratio = periodPerMonth / histPerMonth;
        if (ratio >= 1.8 && pLiters >= 10) {
          alerts.push({
            fluid: kind,
            fluidLabel,
            severity: ratio >= 2.5 ? 'HIGH' : 'MEDIUM',
            periodLiters: Number(pLiters.toFixed(1)),
            periodRatePer100: pRate,
            baselineRatePer100: bRate,
            ratioVsBaseline: Number(ratio.toFixed(2)),
            explanation: `Incremento de volumen mensualizado (${periodPerMonth.toFixed(1)} L/mes vs base propia ${histPerMonth.toFixed(1)} L/mes, ${ratio.toFixed(1)}x). No implica fuga automáticamente; requiere verificación técnica.`
          });
        }
      }
    };

    evaluateFluid('hydraulic', 'Aceite hidráulico', periodHyd, histHyd, periodRates.hydraulic, baselineRates.hydraulic);
    evaluateFluid('motor', 'Aceite motor', periodMot, histMot, periodRates.motor, baselineRates.motor);
    evaluateFluid('coolant', 'Refrigerante', periodCool, histCool, periodRates.coolant, baselineRates.coolant);

    const countPositive = (arr: OperationLog[], field: 'hydraulicOil' | 'motorOil' | 'coolant') =>
      arr.filter(l => (Number(l[field]) || 0) > 0).length;

    summaries.push({
      machine,
      unitLabel,
      counterReliable,
      reliabilityNote,
      periodTotals: {
        hydraulic: Number(periodHyd.toFixed(1)),
        motor: Number(periodMot.toFixed(1)),
        coolant: Number(periodCool.toFixed(1)),
        workedDelta: periodDelta != null ? Number(periodDelta.toFixed(1)) : null,
        logsCount: periodLogs.length
      },
      periodRatesPer100: periodRates,
      historicalBaselinePer100: baselineRates,
      historicalAvgEventLiters: {
        hydraulic: countPositive(histLogs, 'hydraulicOil') > 0 ? Number((histHyd / countPositive(histLogs, 'hydraulicOil')).toFixed(1)) : 0,
        motor: countPositive(histLogs, 'motorOil') > 0 ? Number((histMot / countPositive(histLogs, 'motorOil')).toFixed(1)) : 0,
        coolant: countPositive(histLogs, 'coolant') > 0 ? Number((histCool / countPositive(histLogs, 'coolant')).toFixed(1)) : 0
      },
      alerts,
      timeline: periodLogs.map(l => ({
        date: toISODateKey(l.date),
        hours: l.hoursAtExecution,
        hydraulic: Number(l.hydraulicOil || 0),
        motor: Number(l.motorOil || 0),
        coolant: Number(l.coolant || 0)
      }))
    });
  }

  return summaries.sort((a, b) => {
    const scoreA = a.alerts.reduce((s, al) => s + (al.severity === 'HIGH' ? 10 : 5), 0) + (a.periodTotals.hydraulic + a.periodTotals.motor + a.periodTotals.coolant) / 1000;
    const scoreB = b.alerts.reduce((s, al) => s + (al.severity === 'HIGH' ? 10 : 5), 0) + (b.periodTotals.hydraulic + b.periodTotals.motor + b.periodTotals.coolant) / 1000;
    return scoreB - scoreA;
  });
};

// ============================================================================
// 6. CALIDAD DE LOS DATOS (7 CATEGORÍAS EXACTAS)
// ============================================================================

export interface DetectedDataQualityIssue {
  issueKey: string;
  type: DataQualityIssueType;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  machineId?: string;
  machineName: string;
  recordId?: string;
  date?: string;
  title: string;
  detail: string;
  suggestedAction: string;
  resolution?: DataQualityResolution;
}

export const detectDataQualityIssues = (
  machines: Machine[],
  allLogs: OperationLog[],
  analysesByLogId: Map<string, BreakdownAnalysis>,
  resolutions: DataQualityResolution[]
): DetectedDataQualityIssue[] => {
  const resByKey = new Map(resolutions.map(r => [r.issueKey, r]));
  const machinesById = new Map(machines.map(m => [m.id, m]));
  const issues: DetectedDataQualityIssue[] = [];

  const formatMName = (m?: Machine) =>
    m ? `${m.companyCode ? `[${m.companyCode}] ` : ''}${m.name}` : 'Máquina desconocida';

  const logsByMachine = new Map<string, OperationLog[]>();
  allLogs.forEach(l => {
    const list = logsByMachine.get(l.machineId) || [];
    list.push(l);
    logsByMachine.set(l.machineId, list);
  });

  // 1-4. Análisis de contadores por máquina
  machines.forEach(m => {
    const mLogs = (logsByMachine.get(m.id) || [])
      .filter(l => l.hoursAtExecution > 0)
      .sort((a, b) => {
        const dt = new Date(a.date).getTime() - new Date(b.date).getTime();
        return dt !== 0 ? dt : a.id.localeCompare(b.id);
      });

    // 3. Máquina con contador de horas que realmente registra kilómetros
    let maxDailyRate = 0;
    for (let i = 1; i < mLogs.length; i++) {
      const days = Math.max(1, (new Date(mLogs[i].date).getTime() - new Date(mLogs[i - 1].date).getTime()) / 86400000);
      const rate = (mLogs[i].hoursAtExecution - mLogs[i - 1].hoursAtExecution) / days;
      if (rate > maxDailyRate) maxDailyRate = rate;
    }

    if (m.requiresHours && m.counterUnit !== 'KM' && (isLikelyKmMachine(m) || (m.currentHours > 50000 && maxDailyRate > 30))) {
      const key = `KM_UNIT_${m.id}`;
      issues.push({
        issueKey: key,
        type: 'UNIDAD_KM_COMO_HORAS',
        severity: 'MEDIUM',
        machineId: m.id,
        machineName: formatMName(m),
        title: 'Posible contador en kilómetros registrado como horas',
        detail: `Lectura actual: ${m.currentHours.toLocaleString('es-ES')} (unidad configurada: HORAS${maxDailyRate > 24 ? `, ritmo máx. ${maxDailyRate.toFixed(0)}/día` : ''}).`,
        suggestedAction: 'Confirmar unidad en ficha de máquina (KM o HORAS) para normalizar consumos e indicadores.',
        resolution: resByKey.get(key)
      });
    }

    for (let i = 1; i < mLogs.length; i++) {
      const prev = mLogs[i - 1];
      const curr = mLogs[i];
      const delta = curr.hoursAtExecution - prev.hoursAtExecution;
      const days = Math.max(1, (new Date(curr.date).getTime() - new Date(prev.date).getTime()) / 86400000);

      // 4. Contador reiniciado o sustituido (caída brusca > 50% y lectura baja)
      if (delta < 0 && prev.hoursAtExecution > 500 && curr.hoursAtExecution < prev.hoursAtExecution * 0.35) {
        const key = `RESET_${curr.id}`;
        issues.push({
          issueKey: key,
          type: 'CONTADOR_REINICIADO',
          severity: 'HIGH',
          machineId: m.id,
          machineName: formatMName(m),
          recordId: curr.id,
          date: toISODateKey(curr.date),
          title: 'Posible contador reiniciado o sustituido',
          detail: `Salto de ${prev.hoursAtExecution} (${toISODateKey(prev.date)}) a ${curr.hoursAtExecution} (${toISODateKey(curr.date)}).`,
          suggestedAction: 'Justificar sustitución de horómetro o corregir lectura errónea sin borrar histórico.',
          resolution: resByKey.get(key)
        });
      } else if (delta < -1) {
        // 1. Lectura de horómetro inferior a la anterior
        const key = `LOWER_${curr.id}`;
        issues.push({
          issueKey: key,
          type: 'HOROMETRO_INFERIOR',
          severity: 'HIGH',
          machineId: m.id,
          machineName: formatMName(m),
          recordId: curr.id,
          date: toISODateKey(curr.date),
          title: 'Lectura de horómetro inferior a la anterior',
          detail: `Registro de ${curr.hoursAtExecution} (${toISODateKey(curr.date)}) es menor que ${prev.hoursAtExecution} (${toISODateKey(prev.date)}). Diferencia: ${delta.toFixed(1)}.`,
          suggestedAction: 'Revisar dígito mal tecleado o justificar desfase de fecha.',
          resolution: resByKey.get(key)
        });
      } else {
        // 2. Incremento anormalmente elevado (> 24h/día en equipos por horas, o > 1200 km/día)
        const dailyLimit = m.counterUnit === 'KM' || isLikelyKmMachine(m) ? 1200 : 24;
        if (delta > 150 && delta / days > dailyLimit) {
          const key = `HIGH_JUMP_${curr.id}`;
          issues.push({
            issueKey: key,
            type: 'INCREMENTO_ANORMAL',
            severity: 'MEDIUM',
            machineId: m.id,
            machineName: formatMName(m),
            recordId: curr.id,
            date: toISODateKey(curr.date),
            title: 'Incremento anormalmente elevado del contador',
            detail: `Salto de +${delta.toFixed(1)} en ${Math.round(days)} día(s) (${(delta / days).toFixed(1)}/día), de ${prev.hoursAtExecution} a ${curr.hoursAtExecution}.`,
            suggestedAction: 'Comprobar si sobra un dígito o si corresponde a cambio de contador.',
            resolution: resByKey.get(key)
          });
        }
      }
    }

    // 7. Mantenimientos programados sin información suficiente para calcular vencimiento
    (m.maintenanceDefs || []).forEach(def => {
      const missingHoursInfo = def.maintenanceType === 'HOURS' && (!def.intervalHours || def.intervalHours <= 0);
      const missingDateInfo = def.maintenanceType === 'DATE' && !def.nextDate && (!def.intervalMonths || def.intervalMonths <= 0);
      if (missingHoursInfo || missingDateInfo) {
        const key = `MAINT_DEF_${def.id || `${m.id}_${def.name}`}`;
        issues.push({
          issueKey: key,
          type: 'MANTENIMIENTO_SIN_DATOS_VENCIMIENTO',
          severity: 'MEDIUM',
          machineId: m.id,
          machineName: formatMName(m),
          recordId: def.id,
          title: `Mantenimiento «${def.name}» sin datos de vencimiento`,
          detail: missingHoursInfo
            ? 'Programado por horas pero sin intervalo de horas configurado.'
            : 'Programado por calendario pero sin próxima fecha ni intervalo en meses.',
          suggestedAction: 'Completar el intervalo o próxima fecha desde Editar Maquinaria.',
          resolution: resByKey.get(key)
        });
      }
    });
  });

  // 5. Registros duplicados exactos
  const seenSignatures = new Map<string, OperationLog[]>();
  allLogs.forEach(log => {
    const sig = [
      log.machineId,
      toISODateKey(log.date),
      log.type,
      log.hoursAtExecution,
      log.fuelLitres ?? '',
      log.motorOil ?? '',
      log.hydraulicOil ?? '',
      log.coolant ?? '',
      normalizeText(log.breakdownCause).slice(0, 40)
    ].join('|');
    const arr = seenSignatures.get(sig) || [];
    arr.push(log);
    seenSignatures.set(sig, arr);
  });

  seenSignatures.forEach((group) => {
    if (group.length > 1) {
      const first = group[0];
      const key = `DUP_${first.machineId}_${toISODateKey(first.date)}_${first.type}_${group.length}_${first.id.slice(0, 6)}`;
      issues.push({
        issueKey: key,
        type: 'REGISTRO_DUPLICADO',
        severity: 'MEDIUM',
        machineId: first.machineId,
        machineName: formatMName(machinesById.get(first.machineId)),
        recordId: first.id,
        date: toISODateKey(first.date),
        title: `Posible registro duplicado (${group.length} coincidencias)`,
        detail: `Tipo ${first.type} el ${toISODateKey(first.date)} con contador ${first.hoursAtExecution}${first.fuelLitres ? ` y ${first.fuelLitres} L` : ''}.`,
        suggestedAction: 'Verificar si fueron dos operaciones legítimas el mismo día o justificar/limpiar en Diagnóstico DB.',
        resolution: resByKey.get(key)
      });
    }
  });

  // 6. Averías sin duración de parada conocida
  allLogs
    .filter(l => l.type === 'BREAKDOWN')
    .forEach(log => {
      const analysis = analysesByLogId.get(log.id);
      const hasStoppageMinutes = (analysis?.stoppageMinutes != null) || (log.stoppageMinutes != null);
      const explicitlyNoStop = log.causedStoppage === 'NO';
      if (!hasStoppageMinutes && !explicitlyNoStop) {
        const key = `NO_STOP_${log.id}`;
        issues.push({
          issueKey: key,
          type: 'AVERIA_SIN_DURACION_PARADA',
          severity: 'LOW',
          machineId: log.machineId,
          machineName: formatMName(machinesById.get(log.machineId)),
          recordId: log.id,
          date: toISODateKey(log.date),
          title: 'Avería sin duración de parada conocida',
          detail: `${log.causedStoppage === 'YES' ? 'Provocó parada (duración pendiente).' : 'Parada desconocida / registro histórico.'} Causa: "${(log.breakdownCause || 'Sin detalle').slice(0, 90)}"`,
          suggestedAction: 'Completar minutos de parada en Fiabilidad o justificar como dato histórico no disponible (no se computa como 0).',
          resolution: resByKey.get(key)
        });
      }
    });

  return issues.sort((a, b) => {
    const rA = a.resolution ? 1 : 0;
    const rB = b.resolution ? 1 : 0;
    if (rA !== rB) return rA - rB;
    const sevOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    return sevOrder[a.severity] - sevOrder[b.severity];
  });
};

// ============================================================================
// 7. VERIFICACIÓN ANTES / DESPUÉS DE ACCIONES CORRECTIVAS (30 / 60 / 90 DÍAS)
// ============================================================================

export interface CorrectiveEvaluationResult {
  canEvaluate: boolean;
  verdict: 'PENDING_EVALUATION' | 'IMPROVING' | 'TARGET_MET' | 'NO_IMPROVEMENT';
  verdictLabel: string;
  windowDays: 30 | 60 | 90;
  beforePeriod: { start: string; end: string; value: number | null; rawCount: number; exposureHours: number | null };
  afterPeriod: { start: string; end: string; value: number | null; rawCount: number; exposureHours: number | null };
  unit: string;
  variationPct: number | null;
  reasonIfPending?: string;
  seriesPoints: { label: string; value: number; phase: 'ANTES' | 'DESPUES' }[];
}

const estimateMachineExposureHours = (machineLogs: OperationLog[], startMs: number, endMs: number): number | null => {
  const inWindow = machineLogs
    .filter(l => l.hoursAtExecution > 0 && new Date(l.date).getTime() >= startMs && new Date(l.date).getTime() <= endMs)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  if (inWindow.length < 2) return null;
  // Verificar que no haya retroceso en la ventana
  for (let i = 1; i < inWindow.length; i++) {
    if (inWindow[i].hoursAtExecution < inWindow[i - 1].hoursAtExecution) return null;
  }
  const delta = inWindow[inWindow.length - 1].hoursAtExecution - inWindow[0].hoursAtExecution;
  return delta > 0 ? Number(delta.toFixed(1)) : null;
};

export const evaluateCorrectiveAction = (
  action: CorrectiveAction,
  allLogs: OperationLog[],
  analysesByLogId: Map<string, BreakdownAnalysis>,
  downtimes: ProductionDowntimeRecord[],
  windowDays: 30 | 60 | 90 = action.evaluationWindowDays || 60
): CorrectiveEvaluationResult => {
  const empty = (reason: string, unit = 'ud'): CorrectiveEvaluationResult => ({
    canEvaluate: false,
    verdict: 'PENDING_EVALUATION',
    verdictLabel: 'Pendiente de evaluación',
    windowDays,
    beforePeriod: { start: '-', end: '-', value: null, rawCount: 0, exposureHours: null },
    afterPeriod: { start: '-', end: '-', value: null, rawCount: 0, exposureHours: null },
    unit,
    variationPct: null,
    reasonIfPending: reason,
    seriesPoints: []
  });

  if (!action.implementationDate) {
    return empty('Sin fecha real de implantación registrada todavía.');
  }

  const implDate = new Date(action.implementationDate);
  if (isNaN(implDate.getTime())) {
    return empty('Fecha real de implantación no válida.');
  }

  const now = new Date();
  const daysElapsed = Math.floor((now.getTime() - implDate.getTime()) / 86400000);
  if (daysElapsed < Math.min(14, Math.floor(windowDays / 2))) {
    return empty(`Han transcurrido solo ${Math.max(0, daysElapsed)} días desde la implantación (mínimo requerido para ventana de ${windowDays}d: ${Math.min(14, Math.floor(windowDays / 2))} días).`);
  }

  const beforeStart = new Date(implDate.getTime() - windowDays * 86400000);
  const beforeEnd = new Date(implDate.getTime() - 86400000);
  const afterStart = new Date(implDate.getTime() + 86400000);
  const afterEnd = new Date(Math.min(now.getTime(), implDate.getTime() + windowDays * 86400000));

  const bStartMs = beforeStart.getTime();
  const bEndMs = beforeEnd.getTime();
  const aStartMs = afterStart.getTime();
  const aEndMs = afterEnd.getTime();

  const targetMachineIds = new Set<string>([
    ...(action.machineId ? [action.machineId] : []),
    ...(action.machineIds || [])
  ]);

  const relevantLogs = targetMachineIds.size > 0
    ? allLogs.filter(l => targetMachineIds.has(l.machineId))
    : allLogs;

  const isMetricLowerBetter = action.metricType !== 'PREVENTIVE_ON_TIME_PCT';

  // Función auxiliar para calcular métrica en una subventana
  const computeWindowMetric = (sMs: number, eMs: number): { value: number | null; rawCount: number; exposureHours: number | null; unit: string } => {
    const winLogs = relevantLogs.filter(l => {
      const ms = new Date(l.date).getTime();
      return ms >= sMs && ms <= eMs;
    });
    const exposure = estimateMachineExposureHours(relevantLogs, sMs, eMs);

    if (action.metricType === 'REFUELING_STOPPAGE_MIN') {
      const matching = downtimes.filter(d => {
        const ms = new Date(d.date).getTime();
        return d.cause === 'REPOSTAJES' && d.validationStatus !== 'DISCARDED' && ms >= sMs && ms <= eMs;
      });
      const mins = matching.reduce((acc, d) => acc + (d.durationMinutes || 0), 0);
      return { value: mins, rawCount: matching.length, exposureHours: null, unit: 'min' };
    }

    if (action.metricType === 'NO_MATERIAL_STOPPAGE_H') {
      const matching = downtimes.filter(d => {
        const ms = new Date(d.date).getTime();
        return (d.cause === 'FALTA_MATERIAL' || d.cause === 'FALTA_MAQUINARIA_ALIMENTACION') &&
          d.validationStatus !== 'DISCARDED' && ms >= sMs && ms <= eMs;
      });
      const hours = Number((matching.reduce((acc, d) => acc + (d.durationMinutes || 0), 0) / 60).toFixed(2));
      return { value: hours, rawCount: matching.length, exposureHours: null, unit: 'h' };
    }

    if (action.metricType === 'HYDRAULIC_LITERS_PER_100H') {
      const liters = winLogs.filter(l => l.type === 'LEVELS').reduce((acc, l) => acc + (l.hydraulicOil || 0), 0);
      const val = exposure && exposure >= 20 ? Number(((liters / exposure) * 100).toFixed(2)) : null;
      return { value: val, rawCount: Number(liters.toFixed(1)), exposureHours: exposure, unit: 'L/100h' };
    }

    if (action.metricType === 'PREVENTIVE_ON_TIME_PCT') {
      const sched = winLogs.filter(l => l.type === 'SCHEDULED');
      if (sched.length === 0) return { value: null, rawCount: 0, exposureHours: null, unit: '%' };
      const omitted = sched.filter(l => normalizeText(l.description).includes('omitid')).length;
      const pct = Number((((sched.length - omitted) / sched.length) * 100).toFixed(1));
      return { value: pct, rawCount: sched.length, exposureHours: null, unit: '%' };
    }

    // Averías (generales, hidráulicas o mallas)
    const breakdowns = winLogs.filter(l => {
      if (l.type !== 'BREAKDOWN') return false;
      const analysis = analysesByLogId.get(l.id);
      if (analysis?.isContinuationOfLogId) return false;
      const fam = analysis?.confirmedFamily || analysis?.proposedFamily || classifyBreakdownAuto(l.breakdownCause, l.breakdownSolution).proposedFamily;
      if (action.metricType === 'HYDRAULIC_BREAKDOWNS_PER_100H') {
        return fam === 'Sistema hidráulico' || fam === 'Latiguillos y manguitos';
      }
      if (action.metricType === 'SCREEN_MESH_PER_100H') {
        return fam === 'Mallas y telas de cribado';
      }
      return true;
    });

    if (exposure && exposure >= 25) {
      return {
        value: Number(((breakdowns.length / exposure) * 100).toFixed(2)),
        rawCount: breakdowns.length,
        exposureHours: exposure,
        unit: 'av/100h'
      };
    }

    return {
      value: breakdowns.length,
      rawCount: breakdowns.length,
      exposureHours: exposure,
      unit: 'averías'
    };
  };

  const before = computeWindowMetric(bStartMs, bEndMs);
  const after = computeWindowMetric(aStartMs, aEndMs);

  // Construir serie temporal (3 bloques antes + 3 bloques después)
  const blockMs = (windowDays * 86400000) / 3;
  const seriesPoints: { label: string; value: number; phase: 'ANTES' | 'DESPUES' }[] = [];
  for (let i = 0; i < 3; i++) {
    const s = bStartMs + i * blockMs;
    const e = s + blockMs;
    const m = computeWindowMetric(s, e);
    seriesPoints.push({
      label: `A-${3 - i}`,
      value: m.value ?? m.rawCount,
      phase: 'ANTES'
    });
  }
  for (let i = 0; i < 3; i++) {
    const s = aStartMs + i * blockMs;
    const e = Math.min(now.getTime(), s + blockMs);
    if (s < now.getTime()) {
      const m = computeWindowMetric(s, e);
      seriesPoints.push({
        label: `D+${i + 1}`,
        value: m.value ?? m.rawCount,
        phase: 'DESPUES'
      });
    }
  }

  // Regla de calidad: si requiere normalización por horas y no hay exposición suficiente, declarar Pendiente de evaluación
  const requiresHoursExposure =
    action.metricType === 'HYDRAULIC_LITERS_PER_100H';

  if (requiresHoursExposure && (before.exposureHours == null || after.exposureHours == null || after.exposureHours < 20)) {
    return {
      canEvaluate: false,
      verdict: 'PENDING_EVALUATION',
      verdictLabel: 'Pendiente de evaluación',
      windowDays,
      beforePeriod: { start: toISODateKey(beforeStart), end: toISODateKey(beforeEnd), value: before.value, rawCount: before.rawCount, exposureHours: before.exposureHours },
      afterPeriod: { start: toISODateKey(afterStart), end: toISODateKey(afterEnd), value: after.value, rawCount: after.rawCount, exposureHours: after.exposureHours },
      unit: before.unit,
      variationPct: null,
      reasonIfPending: 'Horas de exposición insuficientes o contador no verificable en el periodo posterior para normalizar por cada 100h.',
      seriesPoints
    };
  }

  if (before.value === null || after.value === null || (before.value === 0 && after.value === 0 && before.rawCount === 0)) {
    return {
      canEvaluate: false,
      verdict: 'PENDING_EVALUATION',
      verdictLabel: 'Pendiente de evaluación',
      windowDays,
      beforePeriod: { start: toISODateKey(beforeStart), end: toISODateKey(beforeEnd), value: before.value, rawCount: before.rawCount, exposureHours: before.exposureHours },
      afterPeriod: { start: toISODateKey(afterStart), end: toISODateKey(afterEnd), value: after.value, rawCount: after.rawCount, exposureHours: after.exposureHours },
      unit: before.unit,
      variationPct: null,
      reasonIfPending: 'Datos insuficientes en los periodos anterior y posterior para emitir un veredicto fiable.',
      seriesPoints
    };
  }

  const variationPct = before.value > 0
    ? Number((((after.value - before.value) / before.value) * 100).toFixed(1))
    : null;

  let verdict: CorrectiveEvaluationResult['verdict'] = 'NO_IMPROVEMENT';
  let verdictLabel = 'Sin mejora acreditada';

  if (isMetricLowerBetter) {
    const reductionPct = variationPct !== null ? -variationPct : 0;
    if (action.targetAbsoluteValue != null && after.value <= action.targetAbsoluteValue) {
      verdict = 'TARGET_MET';
      verdictLabel = 'Objetivo cumplido (verificado)';
    } else if (action.targetReductionPct != null && reductionPct >= action.targetReductionPct) {
      verdict = 'TARGET_MET';
      verdictLabel = `Objetivo cumplido (-${reductionPct.toFixed(0)}%)`;
    } else if (after.value < before.value) {
      verdict = 'IMPROVING';
      verdictLabel = `Tendencia favorable (-${reductionPct.toFixed(0)}%)`;
    }
  } else {
    if (action.targetAbsoluteValue != null && after.value >= action.targetAbsoluteValue) {
      verdict = 'TARGET_MET';
      verdictLabel = `Objetivo cumplido (${after.value}%)`;
    } else if (after.value > before.value) {
      verdict = 'IMPROVING';
      verdictLabel = 'Tendencia favorable';
    }
  }

  return {
    canEvaluate: true,
    verdict,
    verdictLabel,
    windowDays,
    beforePeriod: { start: toISODateKey(beforeStart), end: toISODateKey(beforeEnd), value: before.value, rawCount: before.rawCount, exposureHours: before.exposureHours },
    afterPeriod: { start: toISODateKey(afterStart), end: toISODateKey(afterEnd), value: after.value, rawCount: after.rawCount, exposureHours: after.exposureHours },
    unit: after.unit,
    variationPct,
    seriesPoints
  };
};
