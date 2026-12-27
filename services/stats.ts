import { getCPReportsByRange, getCRReportsByRange, getCPWeeklyPlan, getCPWeeklyPlansByRange, getMachineLogs, getAllOperationLogsByRange, getAllMachines } from './db';
import { CPDailyReport, CRDailyReport, CPWeeklyPlan, OperationLog, Machine } from '../types';

export interface ProductionStat {
    period: string;
    dateLabel: string;
    totalActualHours: number;
    totalPlannedHours: number;
    efficiency: number;
}

export interface FuelConsumptionStat {
    totalLiters: number;
    workedHours: number;
    consumptionPerHour: number;
    logsCount: number;
}

export interface ProductionComparison {
    current: ProductionStat;
    previous: ProductionStat;
    trend: 'up' | 'down' | 'equal';
    diff: number;
}

export interface PerformanceDashboardData {
    daily: ProductionComparison;
    weekly: ProductionComparison;
    monthly: ProductionComparison;
    yearly: ProductionComparison;
}

// --- HELPERS DE FECHA ---

const startOfDay = (d: Date): Date => {
    const newDate = new Date(d);
    newDate.setHours(0, 0, 0, 0);
    return newDate;
};

const toISODate = (d: Date): string => {
    return d.getFullYear() + '-' + 
           String(d.getMonth() + 1).padStart(2, '0') + '-' + 
           String(d.getDate()).padStart(2, '0');
};

const getMondayOfDate = (d: Date): Date => {
    const temp = new Date(d);
    temp.setHours(0, 0, 0, 0);
    const day = temp.getDay();
    const diff = temp.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(temp.setDate(diff));
};

const getPlannedHoursFromPlan = (date: Date, plan: CPWeeklyPlan | null): number => {
    if (!plan) return 8; // Fallback 8h
    const day = date.getDay();
    switch (day) {
        case 1: return plan.hoursMon;
        case 2: return plan.hoursTue;
        case 3: return plan.hoursWed;
        case 4: return plan.hoursThu;
        case 5: return plan.hoursFri;
        default: return 0;
    }
};

// --- MOTOR DE CÁLCULO ---

const calculatePeriodStats = async (start: Date, end: Date, label: string): Promise<ProductionStat> => {
    const s = startOfDay(start);
    const e = startOfDay(end);
    
    // 1. Obtener partes reales
    const reports = await getCPReportsByRange(s, e);
    const totalActual = reports.reduce((acc, r) => acc + (r.millsEnd - r.millsStart), 0);

    // 2. Calcular horas planificadas día a día
    let totalPlanned = 0;
    const planCache = new Map<string, CPWeeklyPlan | null>();
    
    const iter = new Date(s);
    while (iter <= e) {
        const monday = getMondayOfDate(iter);
        const mondayKey = toISODate(monday);
        
        if (!planCache.has(mondayKey)) {
            const plan = await getCPWeeklyPlan(mondayKey);
            planCache.set(mondayKey, plan);
        }
        
        totalPlanned += getPlannedHoursFromPlan(iter, planCache.get(mondayKey) || null);
        iter.setDate(iter.getDate() + 1);
    }

    const efficiency = totalPlanned > 0 ? (totalActual / totalPlanned) * 100 : 0;

    return {
        period: label,
        dateLabel: s.getTime() === e.getTime() 
            ? s.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
            : `${s.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} al ${e.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}`,
        totalActualHours: Number(totalActual.toFixed(2)),
        totalPlannedHours: Number(totalPlanned.toFixed(2)),
        efficiency: Number(efficiency.toFixed(1))
    };
};

const comparePeriods = (curr: ProductionStat, prev: ProductionStat): ProductionComparison => {
    const diff = curr.efficiency - prev.efficiency;
    return {
        current: curr,
        previous: prev,
        trend: diff > 0.5 ? 'up' : diff < -0.5 ? 'down' : 'equal',
        diff: Number(diff.toFixed(1))
    };
};

export const getPerformanceDashboardStats = async (baseDate: Date = new Date()): Promise<PerformanceDashboardData> => {
    const today = startOfDay(baseDate);

    // --- DEFINICIÓN DE RANGOS ---

    // DIARIO: Hoy vs Ayer
    const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);

    // SEMANAL: Esta Sem. (Lun->Hoy) vs Sem. Ant. (Lun->Dom anterior)
    const currentMonday = getMondayOfDate(today);
    const prevMonday = new Date(currentMonday); prevMonday.setDate(currentMonday.getDate() - 7);
    const prevSunday = new Date(currentMonday); prevSunday.setDate(currentMonday.getDate() - 1);

    // MENSUAL: Mes actual (MTD) vs MES ANTERIOR COMPLETO
    const currentMonthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const prevMonthStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const prevMonthEnd = new Date(today.getFullYear(), today.getMonth(), 0);

    // ANUAL: Año actual (YTD) vs AÑO ANTERIOR COMPLETO
    const currentYearStart = new Date(today.getFullYear(), 0, 1);
    const prevYearStart = new Date(today.getFullYear() - 1, 0, 1);
    const prevYearEnd = new Date(today.getFullYear() - 1, 11, 31);

    // --- EJECUCIÓN ---
    const [
        dCurr, dPrev, 
        wCurr, wPrev, 
        mCurr, mPrev, 
        yCurr, yPrev
    ] = await Promise.all([
        calculatePeriodStats(today, today, "Hoy"),
        calculatePeriodStats(yesterday, yesterday, "Ayer"),
        calculatePeriodStats(currentMonday, today, "Esta Sem."),
        calculatePeriodStats(prevMonday, prevSunday, "Sem. Ant."),
        calculatePeriodStats(currentMonthStart, today, "Este Mes"),
        calculatePeriodStats(prevMonthStart, prevMonthEnd, "Mes Ant."),
        calculatePeriodStats(currentYearStart, today, "Este Año"),
        calculatePeriodStats(prevYearStart, prevYearEnd, "Año Ant.")
    ]);

    return {
        daily: comparePeriods(dCurr, dPrev),
        weekly: comparePeriods(wCurr, wPrev),
        monthly: comparePeriods(mCurr, mPrev),
        yearly: comparePeriods(yCurr, yPrev)
    };
};

// --- ANALÍTICA EXTENDIDA DE RENDIMIENTO DE PLANTAS (PURA + CANTO RODADO + YoY + EVOLUCIÓN MENSUAL) ---

export interface MonthlyProductionPoint {
    monthKey: string; // YYYY-MM
    label: string;
    plannedHours: number;
    actualHours: number;
    diffHours: number;
    efficiency: number;
    crusherHours: number;
    crWashingHours: number;
    crCrushingHours: number;
    prevYearEfficiency: number | null;
}

export interface CRPlantSummary {
    totalReports: number;
    washingHours: number;
    crushingHours: number;
    daysWithWashing: number;
    daysWithoutWashing: number; // falta de necesidad productiva vs parada técnica
    daysWithCrushing: number;
    daysSilosLlenos: number;
    daysTechnicalIssueMentioned: number;
}

export interface ExtendedProductionAnalytics {
    samePeriodLastYear: {
        monthly: ProductionComparison;
        yearlyYTD: ProductionComparison;
    };
    monthlyEvolution: MonthlyProductionPoint[];
    cpReportsRange: CPDailyReport[];
    crReportsRange: CRDailyReport[];
    crSummary: CRPlantSummary;
    cpCrusherTotalHours: number;
    cpMillsTotalHours: number;
    cpPlannedTotalHours: number;
    cpGapHours: number;
}

const calcPlannedFromMap = (start: Date, end: Date, plansByMonday: Map<string, CPWeeklyPlan>): number => {
    let total = 0;
    const iter = startOfDay(start);
    const e = startOfDay(end);
    while (iter <= e) {
        const mondayKey = toISODate(getMondayOfDate(iter));
        total += getPlannedHoursFromPlan(iter, plansByMonday.get(mondayKey) || null);
        iter.setDate(iter.getDate() + 1);
    }
    return Number(total.toFixed(2));
};

export const getExtendedProductionAnalytics = async (baseDate: Date = new Date()): Promise<ExtendedProductionAnalytics> => {
    const today = startOfDay(baseDate);
    const year = today.getFullYear();
    const month = today.getMonth();

    // Rango de 12 meses actuales + 12 meses previos para YoY
    const rangeStart = new Date(year - 1, 0, 1);
    const rangeEnd = today;

    const firstMonday = toISODate(getMondayOfDate(rangeStart));
    const lastMonday = toISODate(getMondayOfDate(rangeEnd));

    const [cpAll, crAll, plansAll] = await Promise.all([
        getCPReportsByRange(rangeStart, rangeEnd),
        getCRReportsByRange(rangeStart, rangeEnd),
        getCPWeeklyPlansByRange(firstMonday, lastMonday)
    ]);

    const plansMap = new Map<string, CPWeeklyPlan>();
    plansAll.forEach(p => plansMap.set(p.mondayDate, p));

    const sumMills = (list: CPDailyReport[], s: Date, e: Date) => {
        const sMs = startOfDay(s).getTime();
        const eMs = startOfDay(e).getTime();
        return Number(
            list
                .filter(r => {
                    const t = startOfDay(r.date).getTime();
                    return t >= sMs && t <= eMs;
                })
                .reduce((acc, r) => acc + Math.max(0, r.millsEnd - r.millsStart), 0)
                .toFixed(2)
        );
    };

    const sumCrusher = (list: CPDailyReport[], s: Date, e: Date) => {
        const sMs = startOfDay(s).getTime();
        const eMs = startOfDay(e).getTime();
        return Number(
            list
                .filter(r => {
                    const t = startOfDay(r.date).getTime();
                    return t >= sMs && t <= eMs;
                })
                .reduce((acc, r) => acc + Math.max(0, r.crusherEnd - r.crusherStart), 0)
                .toFixed(2)
        );
    };

    const buildStat = (s: Date, e: Date, label: string): ProductionStat => {
        const actual = sumMills(cpAll, s, e);
        const planned = calcPlannedFromMap(s, e, plansMap);
        const eff = planned > 0 ? Number(((actual / planned) * 100).toFixed(1)) : 0;
        return {
            period: label,
            dateLabel: `${s.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit' })} al ${e.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit' })}`,
            totalActualHours: actual,
            totalPlannedHours: planned,
            efficiency: eff
        };
    };

    // Comparación mismo periodo del año anterior (Mes actual MTD vs mismo mes año anterior; Año YTD vs mismo YTD año anterior)
    const currMonthStart = new Date(year, month, 1);
    const lastYearMonthStart = new Date(year - 1, month, 1);
    const lastYearMonthEnd = new Date(year - 1, month, Math.min(today.getDate(), new Date(year - 1, month + 1, 0).getDate()));

    const currYearStart = new Date(year, 0, 1);
    const lastYearYtdStart = new Date(year - 1, 0, 1);
    const lastYearYtdEnd = new Date(year - 1, month, Math.min(today.getDate(), new Date(year - 1, month + 1, 0).getDate()));

    const monthlyYoY = comparePeriods(
        buildStat(currMonthStart, today, 'Mes actual'),
        buildStat(lastYearMonthStart, lastYearMonthEnd, 'Mismo mes año ant.')
    );

    const yearlyYoY = comparePeriods(
        buildStat(currYearStart, today, `YTD ${year}`),
        buildStat(lastYearYtdStart, lastYearYtdEnd, `YTD ${year - 1}`)
    );

    // Evolución mensual (últimos 12 meses hasta baseDate)
    const monthlyEvolution: MonthlyProductionPoint[] = [];
    for (let i = 11; i >= 0; i--) {
        const mStart = new Date(year, month - i, 1);
        const mEndRaw = new Date(year, month - i + 1, 0);
        const mEnd = mEndRaw > today ? today : mEndRaw;
        const mKey = `${mStart.getFullYear()}-${String(mStart.getMonth() + 1).padStart(2, '0')}`;
        const label = mStart.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' });

        const planned = calcPlannedFromMap(mStart, mEnd, plansMap);
        const actual = sumMills(cpAll, mStart, mEnd);
        const crusher = sumCrusher(cpAll, mStart, mEnd);
        const eff = planned > 0 ? Number(((actual / planned) * 100).toFixed(1)) : 0;

        // Mismo mes del año anterior
        const prevStart = new Date(mStart.getFullYear() - 1, mStart.getMonth(), 1);
        const prevEnd = new Date(mStart.getFullYear() - 1, mStart.getMonth() + 1, 0);
        const prevPlanned = calcPlannedFromMap(prevStart, prevEnd, plansMap);
        const prevActual = sumMills(cpAll, prevStart, prevEnd);
        const prevEff = prevPlanned > 0 && prevActual > 0 ? Number(((prevActual / prevPlanned) * 100).toFixed(1)) : null;

        // Canto Rodado en este mes
        const sMs = startOfDay(mStart).getTime();
        const eMs = startOfDay(mEnd).getTime();
        const crMonth = crAll.filter(r => {
            const t = startOfDay(r.date).getTime();
            return t >= sMs && t <= eMs;
        });
        const crWash = Number(crMonth.reduce((acc, r) => acc + Math.max(0, r.washingEnd - r.washingStart), 0).toFixed(2));
        const crTrit = Number(crMonth.reduce((acc, r) => acc + Math.max(0, r.trituracion_fin - r.trituracion_inicio), 0).toFixed(2));

        monthlyEvolution.push({
            monthKey: mKey,
            label,
            plannedHours: planned,
            actualHours: actual,
            diffHours: Number((actual - planned).toFixed(2)),
            efficiency: eff,
            crusherHours: crusher,
            crWashingHours: crWash,
            crCrushingHours: crTrit,
            prevYearEfficiency: prevEff
        });
    }

    // Resumen del año en curso para Pura y Canto Rodado
    const yStartMs = currYearStart.getTime();
    const cpYear = cpAll.filter(r => startOfDay(r.date).getTime() >= yStartMs);
    const crYear = crAll.filter(r => startOfDay(r.date).getTime() >= yStartMs);

    const cpCrusherTotalHours = Number(cpYear.reduce((acc, r) => acc + Math.max(0, r.crusherEnd - r.crusherStart), 0).toFixed(2));
    const cpMillsTotalHours = Number(cpYear.reduce((acc, r) => acc + Math.max(0, r.millsEnd - r.millsStart), 0).toFixed(2));
    const cpPlannedTotalHours = calcPlannedFromMap(currYearStart, today, plansMap);

    let crWashTotal = 0;
    let crTritTotal = 0;
    let daysWithWashing = 0;
    let daysWithoutWashing = 0;
    let daysWithCrushing = 0;
    let daysSilosLlenos = 0;
    let daysTechnicalIssueMentioned = 0;

    crYear.forEach(r => {
        const w = Math.max(0, r.washingEnd - r.washingStart);
        const t = Math.max(0, r.trituracion_fin - r.trituracion_inicio);
        crWashTotal += w;
        crTritTotal += t;
        if (w > 0.05) daysWithWashing++;
        else daysWithoutWashing++;
        if (t > 0.05) daysWithCrushing++;

        const txt = `${r.comments || ''} ${r.aiAnalysis || ''}`.toLowerCase();
        if (/silo.*lleno|silos\s*llenos|tolva\s*llena/.test(txt)) daysSilosLlenos++;
        if (/aver[ií]a|rotura|correa|reductor|malla|fallo|el[eé]ctric/.test(txt)) daysTechnicalIssueMentioned++;
    });

    return {
        samePeriodLastYear: {
            monthly: monthlyYoY,
            yearlyYTD: yearlyYoY
        },
        monthlyEvolution,
        cpReportsRange: cpYear,
        crReportsRange: crYear,
        crSummary: {
            totalReports: crYear.length,
            washingHours: Number(crWashTotal.toFixed(2)),
            crushingHours: Number(crTritTotal.toFixed(2)),
            daysWithWashing,
            daysWithoutWashing,
            daysWithCrushing,
            daysSilosLlenos,
            daysTechnicalIssueMentioned
        },
        cpCrusherTotalHours,
        cpMillsTotalHours,
        cpPlannedTotalHours,
        cpGapHours: Number((cpMillsTotalHours - cpPlannedTotalHours).toFixed(2))
    };
};

// --- CONSUMO DE GASOIL Y FLUIDOS ---

export const formatDecimal = (num: number, decimals: number = 3): string => {
    if (num === null || num === undefined) return '0,000';
    return num.toFixed(decimals).replace('.', ',');
};

export const calculateFuelConsumptionFromLogs = (logs: OperationLog[]): FuelConsumptionStat => {
    if (logs.length < 2) return { totalLiters: 0, workedHours: 0, consumptionPerHour: 0, logsCount: logs.length };
    const sorted = [...logs].sort((a, b) => {
        const timeDiff = new Date(a.date).getTime() - new Date(b.date).getTime();
        return timeDiff !== 0 ? timeDiff : a.hoursAtExecution - b.hoursAtExecution;
    });
    const workedHours = sorted[sorted.length - 1].hoursAtExecution - sorted[0].hoursAtExecution;
    const totalLiters = sorted.slice(1).reduce((sum, log) => sum + (log.fuelLitres || 0), 0);
    return { totalLiters, workedHours, consumptionPerHour: workedHours > 0 ? totalLiters / workedHours : 0, logsCount: logs.length };
};

export const getMachineFuelStats = async (machineId: string) => {
    const allLogs = await getMachineLogs(machineId, undefined, undefined, ['REFUELING']);
    const now = new Date();
    const oneMonthAgo = new Date(); oneMonthAgo.setMonth(now.getMonth() - 1);
    const monthlyLogs = allLogs.filter(l => new Date(l.date) >= oneMonthAgo);
    const monthly = calculateFuelConsumptionFromLogs(monthlyLogs);
    const yearly = calculateFuelConsumptionFromLogs(allLogs);
    const deviation = yearly.consumptionPerHour > 0 ? ((monthly.consumptionPerHour - yearly.consumptionPerHour) / yearly.consumptionPerHour) * 100 : 0;
    return { fuelDeviation: deviation, monthly: { ...monthly, consumedLiters: monthly.totalLiters, workedHours: monthly.workedHours }, yearly, logs: allLogs };
};

export const getFleetFuelStatsForMonth = async (targetMonthStr: string): Promise<{ machine: Machine; stats: any }[]> => {
    const [year, month] = targetMonthStr.split('-').map(Number);
    const monthStart = new Date(year, month - 1, 1);
    const monthEnd = new Date(year, month, 0);
    const historyStart = new Date(2020, 0, 1);

    const [allMachines, historyLogs, monthRangeLogs] = await Promise.all([
        getAllMachines(false),
        getAllOperationLogsByRange(historyStart, monthEnd, ['REFUELING']),
        getAllOperationLogsByRange(monthStart, monthEnd, ['REFUELING'])
    ]);

    const historyByMachine = new Map<string, OperationLog[]>();
    historyLogs.forEach(log => {
        const list = historyByMachine.get(log.machineId) || [];
        list.push(log);
        historyByMachine.set(log.machineId, list);
    });

    const monthlyByMachine = new Map<string, OperationLog[]>();
    monthRangeLogs.forEach(log => {
        const list = monthlyByMachine.get(log.machineId) || [];
        list.push(log);
        monthlyByMachine.set(log.machineId, list);
    });

    const sortedMachines = [...allMachines].sort((a, b) =>
        (a.companyCode || a.name).localeCompare(b.companyCode || b.name)
    );

    const consolidated: { machine: Machine; stats: any }[] = [];

    for (const machine of sortedMachines) {
        const machineHistory = historyByMachine.get(machine.id) || [];
        const monthlyLogs = monthlyByMachine.get(machine.id) || [];
        if (machineHistory.length === 0 && monthlyLogs.length === 0) continue;

        // Incluir unidades con código interno o con actividad en el mes analizado
        if (!machine.companyCode && monthlyLogs.length === 0) continue;

        let logsForMonthlyCalc = monthlyLogs;
        if (monthlyLogs.length > 0) {
            const monthlyIds = new Set(monthlyLogs.map(l => l.id));
            const priorLogs = machineHistory
                .filter(l => !monthlyIds.has(l.id))
                .sort((a, b) => {
                    const timeDiff = new Date(a.date).getTime() - new Date(b.date).getTime();
                    return timeDiff !== 0 ? timeDiff : a.hoursAtExecution - b.hoursAtExecution;
                });
            if (priorLogs.length > 0) {
                logsForMonthlyCalc = [priorLogs[priorLogs.length - 1], ...monthlyLogs];
            }
        }

        const monthly = calculateFuelConsumptionFromLogs(logsForMonthlyCalc);
        const yearly = calculateFuelConsumptionFromLogs(machineHistory);
        const deviation =
            yearly.consumptionPerHour > 0
                ? ((monthly.consumptionPerHour - yearly.consumptionPerHour) / yearly.consumptionPerHour) * 100
                : 0;

        consolidated.push({
            machine,
            stats: {
                fuelDeviation: deviation,
                monthly: {
                    ...monthly,
                    consumedLiters: monthly.totalLiters,
                    workedHours: monthly.workedHours
                },
                yearly,
                logs: monthlyLogs
            }
        });
    }

    return consolidated;
};

export const getMachineFluidStats = async (machineId: string) => {
    const logs = await getMachineLogs(machineId, undefined, undefined, ['LEVELS']);
    const sorted = [...logs].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const evolution: any[] = [];
    let mTotal = 0, hTotal = 0, cTotal = 0, tHours = 0;
    
    for (let i = 1; i < sorted.length; i++) {
        const diff = sorted[i].hoursAtExecution - sorted[i - 1].hoursAtExecution;
        if (diff > 0) {
            const motorAmt = sorted[i].motorOil || 0;
            const hydAmt = sorted[i].hydraulicOil || 0;
            const coolAmt = sorted[i].coolant || 0;

            const mR = motorAmt / diff * 100;
            const hR = hydAmt / diff * 100;
            const cR = coolAmt / diff * 100;
            
            mTotal += motorAmt; hTotal += hydAmt; cTotal += coolAmt; tHours += diff;
            
            evolution.unshift({ 
                date: new Date(sorted[i].date).toLocaleDateString(), 
                hours: sorted[i].hoursAtExecution, 
                motorRate: mR, 
                hydRate: hR, 
                coolRate: cR,
                motorAmount: motorAmt,
                hydAmount: hydAmt,
                coolAmount: coolAmt
            });
        }
    }
    const bM = tHours > 0 ? (mTotal / tHours * 100) : 0;
    const bH = tHours > 0 ? (hTotal / tHours * 100) : 0;
    const bC = tHours > 0 ? (cTotal / tHours * 100) : 0;
    
    const recent = evolution[0] || { motorRate: 0, hydRate: 0, coolRate: 0, motorAmount: 0, hydAmount: 0, coolAmount: 0 };
    
    return {
        motor: { 
            recentRate: recent.motorRate, 
            baselineRate: bM, 
            deviation: bM > 0 ? ((recent.motorRate - bM) / bM * 100) : 0, 
            recentAmount: recent.motorAmount,
            logsCount: logs.length 
        },
        hydraulic: { 
            recentRate: recent.hydRate, 
            baselineRate: bH, 
            deviation: bH > 0 ? ((recent.hydRate - bH) / bH * 100) : 0, 
            recentAmount: recent.hydAmount,
            logsCount: logs.length 
        },
        coolant: { 
            recentRate: recent.coolRate, 
            baselineRate: bC, 
            deviation: bC > 0 ? ((recent.coolRate - bC) / bC * 100) : 0, 
            recentAmount: recent.coolAmount,
            logsCount: logs.length 
        },
        evolution
    };
};

export const getFleetFluidStats = async (selectedMonthOrMonths: string | string[]) => {
    let start: Date, end: Date;
    
    if (Array.isArray(selectedMonthOrMonths)) {
        if (selectedMonthOrMonths.length === 0) return [];
        const sorted = [...selectedMonthOrMonths].sort();
        const [yS, mS] = sorted[0].split('-').map(Number);
        const [yE, mE] = sorted[sorted.length - 1].split('-').map(Number);
        start = new Date(yS, mS - 1, 1);
        end = new Date(yE, mE, 0);
    } else {
        const [year, month] = selectedMonthOrMonths.split('-').map(Number);
        start = new Date(year, month - 1, 1);
        end = new Date(year, month, 0);
    }

    const [allM, allLogs] = await Promise.all([
        getAllMachines(false),
        getAllOperationLogsByRange(start, end, ['LEVELS'])
    ]);

    return allM.map(machine => {
        const mLogs = allLogs
            .filter(l => l.machineId === machine.id)
            .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        
        const fluidRecords: any = { motor: [], hydraulic: [], coolant: [] };
        
        for (let i = 0; i < mLogs.length; i++) {
            const current = mLogs[i];
            const prev = i > 0 ? mLogs[i-1] : null;
            const diff = prev ? (current.hoursAtExecution - prev.hoursAtExecution) : 0;

            if (current.motorOil && current.motorOil > 0) {
                fluidRecords.motor.push({
                    date: new Date(current.date).toLocaleDateString(),
                    hours: current.hoursAtExecution,
                    amount: current.motorOil,
                    rate: diff > 0 ? (current.motorOil / diff * 100) : null
                });
            }
            if (current.hydraulicOil && current.hydraulicOil > 0) {
                fluidRecords.hydraulic.push({
                    date: new Date(current.date).toLocaleDateString(),
                    hours: current.hoursAtExecution,
                    amount: current.hydraulicOil,
                    rate: diff > 0 ? (current.hydraulicOil / diff * 100) : null
                });
            }
            if (current.coolant && current.coolant > 0) {
                fluidRecords.coolant.push({
                    date: new Date(current.date).toLocaleDateString(),
                    hours: current.hoursAtExecution,
                    amount: current.coolant,
                    rate: diff > 0 ? (current.coolant / diff * 100) : null
                });
            }
        }

        const calcAvg = (recs: any[]) => {
            const rates = recs.filter(r => r.rate !== null).map(r => r.rate as number);
            return rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : null;
        };

        return { 
            machine, 
            fluidRecords,
            averages: {
                motor: calcAvg(fluidRecords.motor),
                hydraulic: calcAvg(fluidRecords.hydraulic),
                coolant: calcAvg(fluidRecords.coolant)
            }
        };
    }).filter(d => d.fluidRecords.motor.length > 0 || d.fluidRecords.hydraulic.length > 0 || d.fluidRecords.coolant.length > 0);
};
