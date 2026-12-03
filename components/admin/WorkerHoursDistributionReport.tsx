import React, { useState, useEffect, useMemo } from 'react';
import { getWorkers, getAllPersonalReportsByRange, getAllMachines, getCostCenters, updatePersonalReport, deletePersonalReport, toLocalDateString } from '../../services/db';
import { Worker, PersonalReport, Machine, CostCenter } from '../../types';
import { ArrowLeft, Loader2, Printer, User, Clock, FileSpreadsheet, Upload, CheckCircle2, TableProperties, Play, Download, Eye, X, ChevronDown, ChevronRight, Edit2, Save, Trash2, Calendar } from 'lucide-react';
import * as XLSX from 'xlsx';

interface Props {
    onBack: () => void;
}

interface ExcelCost {
    name: string;
    salary640: number;
    ss642: number;
}

interface ExcelTotals {
    nominaD: number; // Columna D: Total Brutos 640
    remuneracionesE: number;
    planPensionesF: number;
    ssTrabajadorJ: number;
    retencionesK: number;
    valI: number;
    valL: number;
    valN: number;
    ss642Neto: number; // I - L - N
}

interface GroupedData {
    workerId: string;
    workerName: string;
    totalWorkerHours: number;
    salary640: number;
    ss642: number;
    isAdmon?: boolean;
    centers: {
        centerId: string;
        centerName: string;
        machines: {
            machineId: string;
            machineName: string;
            hours: number;
            ratio: number;
            lineSalary: number;
            lineSS: number;
            reports: PersonalReport[];
        }[];
    }[];
}

interface SummaryUnit {
    centerCode: string;
    centerName: string;
    machineName: string;
    totalSalary: number;
    totalSS: number;
}

const normalizeName = (name: string) => {
    if (!name) return "";
    return name
        .toUpperCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\./g, '')
        .replace(/\s+/g, ' ')
        .trim();
};

export const WorkerHoursDistributionReport: React.FC<Props> = ({ onBack }) => {
    const [loading, setLoading] = useState(false);
    const [selectedMonth, setSelectedMonth] = useState<string>(new Date().toISOString().substring(0, 7));
    const [workers, setWorkers] = useState<Worker[]>([]);
    const [allMachines, setAllMachines] = useState<Machine[]>([]);
    const [allCenters, setAllCenters] = useState<CostCenter[]>([]);
    const [reports, setReports] = useState<PersonalReport[]>([]);
    const [excelCosts, setExcelCosts] = useState<Record<string, ExcelCost>>({});
    const [excelTotals, setExcelTotals] = useState<ExcelTotals | null>(null);
    const [fileName, setFileName] = useState<string | null>(null);
    
    const [isExecuted, setIsExecuted] = useState(false);
    const [showTables, setShowTables] = useState(false);
    const [expandedRowKey, setExpandedRowKey] = useState<string | null>(null);
    const [editingPersonal, setEditingPersonal] = useState<PersonalReport | null>(null);
    const [savingEdit, setSavingEdit] = useState(false);

    useEffect(() => {
        loadData();
    }, [selectedMonth]);

    const loadData = async () => {
        setLoading(true);
        try {
            const [year, month] = selectedMonth.split('-').map(Number);
            const startDate = new Date(year, month - 1, 1);
            const endDate = new Date(year, month, 0);

            const [workersData, reportsData, machinesData, centersData] = await Promise.all([
                getWorkers(false),
                getAllPersonalReportsByRange(startDate, endDate),
                getAllMachines(false),
                getCostCenters()
            ]);

            setWorkers(workersData);
            setReports(reportsData);
            setAllMachines(machinesData);
            setAllCenters(centersData);
        } catch (e) {
            console.error("Error cargando datos:", e);
        } finally {
            setLoading(false);
        }
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setFileName(file.name);
        const reader = new FileReader();
        reader.onload = (evt) => {
            try {
                const bstr = evt.target?.result;
                const wb = XLSX.read(bstr, { type: 'binary' });
                const ws = wb.Sheets[wb.SheetNames[0]];
                const data = XLSX.utils.sheet_to_json(ws, { header: 1 }) as any[][];

                const costsMap: Record<string, ExcelCost> = {};
                let totals: ExcelTotals | null = null;

                data.forEach((row, idx) => {
                    if (idx < 1) return; 
                    const rawName = row[2]?.toString().trim() || "";
                    const upperName = rawName.toUpperCase();

                    // Detectar fila de totales para el archivo TXT y ajuste de tablas
                    if (upperName.includes("TOTAL") || upperName.includes("SUMA")) {
                        const i = parseFloat(row[8]) || 0;
                        const l = parseFloat(row[11]) || 0;
                        const n = parseFloat(row[13]) || 0;
                        totals = {
                            nominaD: parseFloat(row[3]) || 0,
                            remuneracionesE: parseFloat(row[4]) || 0,
                            planPensionesF: parseFloat(row[5]) || 0,
                            ssTrabajadorJ: parseFloat(row[9]) || 0,
                            retencionesK: parseFloat(row[10]) || 0,
                            valI: i,
                            valL: l,
                            valN: n,
                            ss642Neto: i - l - n
                        };
                        return;
                    }

                    if (!rawName || upperName === "TRABAJADOR") return;

                    const salary640 = parseFloat(row[3]) || 0;
                    const valI = parseFloat(row[8]) || 0;
                    const valL = parseFloat(row[11]) || 0;
                    const valN = parseFloat(row[13]) || 0;
                    const ss642 = valI - valL - valN;

                    if (salary640 === 0 && valI === 0) return;

                    costsMap[normalizeName(rawName)] = { name: rawName, salary640, ss642 };
                });

                setExcelCosts(costsMap);
                setExcelTotals(totals);
                setIsExecuted(false);
            } catch (err) {
                alert("Error al leer el Excel.");
            }
        };
        reader.readAsBinaryString(file);
    };

    const distribution = useMemo(() => {
        const grouped: Record<string, GroupedData> = {};
        const matchedExcelKeys = new Set<string>();

        reports.forEach(r => {
            const dbWorker = workers.find(w => w.id === r.workerId);
            const workerName = dbWorker?.name || "Desconocido";
            const normKey = normalizeName(workerName);

            if (!grouped[r.workerId]) {
                const excelData = excelCosts[normKey];
                if (excelData) matchedExcelKeys.add(normKey);

                grouped[r.workerId] = {
                    workerId: r.workerId,
                    workerName,
                    totalWorkerHours: 0,
                    salary640: excelData?.salary640 || 0,
                    ss642: excelData?.ss642 || 0,
                    centers: []
                };
            }

            const workerGroup = grouped[r.workerId];
            workerGroup.totalWorkerHours += r.hours;

            // RESOLUCIÓN DE NOMBRES PARA CENTRO
            const centerId = r.costCenterId || 'none';
            const dbCenter = allCenters.find(c => c.id === centerId);
            const centerName = dbCenter?.name || r.costCenterName || 'Sin Centro';
            
            let centerGroup = workerGroup.centers.find(c => c.centerId === centerId);

            if (!centerGroup) {
                centerGroup = { centerId, centerName, machines: [] };
                workerGroup.centers.push(centerGroup);
            }

            // RESOLUCIÓN DE NOMBRES PARA MÁQUINA
            const machineId = r.machineId || 'none';
            const dbMachine = allMachines.find(m => m.id === machineId);
            const machineName = dbMachine 
                ? (dbMachine.companyCode ? `[${dbMachine.companyCode}] ${dbMachine.name}` : dbMachine.name) 
                : (r.machineName || 'General');

            let machineEntry = centerGroup.machines.find(m => m.machineId === machineId);

            if (!machineEntry) {
                machineEntry = { machineId, machineName, hours: 0, ratio: 0, lineSalary: 0, lineSS: 0, reports: [] };
                centerGroup.machines.push(machineEntry);
            }
            machineEntry.hours += r.hours;
            machineEntry.reports.push(r);
        });

        Object.entries(excelCosts).forEach(([normKey, data]) => {
            if (!matchedExcelKeys.has(normKey)) {
                const dbWorker = workers.find(w => normalizeName(w.name) === normKey);
                if (dbWorker && grouped[dbWorker.id]) {
                    grouped[dbWorker.id].salary640 = data.salary640;
                    grouped[dbWorker.id].ss642 = data.ss642;
                    matchedExcelKeys.add(normKey);
                    return;
                }
                const id = dbWorker ? dbWorker.id : `admon-${normKey}`;
                grouped[id] = {
                    workerId: id, workerName: data.name, totalWorkerHours: 0,
                    salary640: data.salary640, ss642: data.ss642, isAdmon: true,
                    centers: [{
                        centerId: 'admon_center', centerName: 'ADMON',
                        machines: [{ machineId: 'office', machineName: 'ADMON', hours: 0, ratio: 1, lineSalary: data.salary640, lineSS: data.ss642, reports: [] }]
                    }]
                };
            }
        });

        const finalData = Object.values(grouped).sort((a, b) => a.workerName.localeCompare(b.workerName));
        finalData.forEach(worker => {
            worker.centers.forEach(center => {
                center.machines.forEach(machine => {
                    machine.reports.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
                    if (worker.totalWorkerHours > 0) {
                        machine.ratio = Number((machine.hours / worker.totalWorkerHours).toFixed(4));
                        machine.lineSalary = Number((worker.salary640 * machine.ratio).toFixed(2));
                        machine.lineSS = Number((worker.ss642 * machine.ratio).toFixed(2));
                    }
                });
            });
        });
        return finalData;
    }, [reports, workers, excelCosts, allMachines, allCenters]);

    const isMobileCenter = (centerId?: string) => {
        if (!centerId) return false;
        const c = allCenters.find(center => center.id === centerId);
        if (!c) return false;
        const name = (c.name || '').toLowerCase();
        const code = (c.companyCode || '').toLowerCase();
        return name.includes('móvil') || name.includes('movil') || code === 'pm' || code === 'mov' || code === 'mm';
    };

    const isMobileMachine = (m: Machine) => {
        if (isMobileCenter(m.costCenterId)) return true;
        if (m.transportExpenses) return true;
        const mName = (m.name || '').toLowerCase();
        return mName.includes('móvil') || mName.includes('movil');
    };

    const handleSavePersonalEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingPersonal) return;
        setSavingEdit(true);
        try {
            await updatePersonalReport(editingPersonal.id, {
                ...editingPersonal,
                date: new Date(editingPersonal.date)
            });
            setEditingPersonal(null);
            await loadData();
        } catch (err) {
            alert("Error al guardar cambios del operario.");
        } finally {
            setSavingEdit(false);
        }
    };

    const handleDeletePersonal = async (id: string) => {
        if (!confirm("¿Desea borrar permanentemente este parte de trabajo personal?")) return;
        setSavingEdit(true);
        try {
            await deletePersonalReport(id);
            setEditingPersonal(null);
            await loadData();
        } catch (err) {
            alert("Error al eliminar el parte.");
        } finally {
            setSavingEdit(false);
        }
    };

    const summaryByUnit = useMemo(() => {
        const unitsMap: Record<string, SummaryUnit> = {};
        
        distribution.forEach(worker => {
            worker.centers.forEach(center => {
                center.machines.forEach(machine => {
                    const dbMachine = allMachines.find(m => m.id === machine.machineId);
                    const isActuallyAdmon = dbMachine?.adminExpenses || worker.isAdmon;
                    const isActuallyTransport = dbMachine?.transportExpenses;
                    
                    const centerKey = isActuallyAdmon ? 'ADMON' : isActuallyTransport ? 'TTE' : (center.centerId || 'N/A');
                    const machineKey = isActuallyAdmon ? 'ADMON' : (machine.machineId || 'N/A');
                    const aggKey = `${centerKey}-${machineKey}`;

                    if (!unitsMap[aggKey]) {
                        let mCode = "GENERAL";
                        let cCode = "N/A";
                        let cName = "N/A";

                        if (isActuallyAdmon) {
                            mCode = "ADMON";
                            cCode = "ADMON";
                            cName = "ADMINISTRACIÓN";
                        } else if (isActuallyTransport) {
                            mCode = dbMachine ? (dbMachine.companyCode || dbMachine.name) : "TTE";
                            cCode = "TTE";
                            cName = "TRANSPORTE";
                        } else {
                            if (dbMachine) mCode = dbMachine.companyCode || dbMachine.name;
                            const dbCenter = allCenters.find(c => c.id === center.centerId);
                            cCode = dbCenter ? (dbCenter.companyCode || dbCenter.name.substring(0, 10).toUpperCase()) : "N/A";
                            cName = dbCenter ? dbCenter.name : "N/A";
                        }

                        unitsMap[aggKey] = { centerCode: cCode, centerName: cName, machineName: mCode, totalSalary: 0, totalSS: 0 };
                    }
                    unitsMap[aggKey].totalSalary += machine.lineSalary;
                    unitsMap[aggKey].totalSS += machine.lineSS;
                });
            });
        });

        const unitsList = Object.values(unitsMap).sort((a, b) => a.centerCode.localeCompare(b.centerCode) || a.machineName.localeCompare(b.machineName));

        // --- AJUSTE DE PRECISIÓN CONTRA TOTALES DEL EXCEL ---
        if (excelTotals && unitsList.length > 0) {
            const sumCalculatedSalary = unitsList.reduce((acc, u) => acc + u.totalSalary, 0);
            const deltaSalary = Number((excelTotals.nominaD - sumCalculatedSalary).toFixed(2));
            
            if (deltaSalary !== 0) {
                const topSalaryUnit = [...unitsList].sort((a, b) => b.totalSalary - a.totalSalary)[0];
                if (topSalaryUnit) {
                    topSalaryUnit.totalSalary = Number((topSalaryUnit.totalSalary + deltaSalary).toFixed(2));
                }
            }

            const sumCalculatedSS = unitsList.reduce((acc, u) => acc + u.totalSS, 0);
            const deltaSS = Number((excelTotals.ss642Neto - sumCalculatedSS).toFixed(2));
            
            if (deltaSS !== 0) {
                const topSSUnit = [...unitsList].sort((a, b) => b.totalSS - a.totalSS)[0];
                if (topSSUnit) {
                    topSSUnit.totalSS = Number((topSSUnit.totalSS + deltaSS).toFixed(2));
                }
            }
        }

        return unitsList;
    }, [distribution, allMachines, allCenters, excelTotals]);

    const handleExecute = () => {
        if (!excelTotals) {
            alert("No se ha podido detectar la fila de totales en el Excel. Revise que la última fila contenga la palabra TOTAL.");
            return;
        }
        
        setIsExecuted(true);
        generateTxtFiles();
    };

    const downloadFile = (filename: string, content: string) => {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
    };

    const generateTxtFiles = () => {
        if (!selectedMonth || !excelTotals) return;

        const [year, month] = selectedMonth.split('-').map(Number);
        const lastDay = new Date(year, month, 0);
        const dateStr = `${year}${String(month).padStart(2, '0')}${String(lastDay.getDate()).padStart(2, '0')}`;
        const monthNames = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];
        const monthYearStr = `${monthNames[month - 1]} ${year}`;

        let entriesContent = "RecordKey\tJdtNum\tAutoVAT\tDueDate\tMemo\tReferenceDate\tTaxDate\r\n";
        entriesContent += "RecordKey\tJdtNum\tAutoVAT\tDueDate\tMemo\tReferenceDate\tTaxDate\r\n";
        entriesContent += `1\t\ttNO\t${dateStr}\tNOMINAS ${monthYearStr}\t${dateStr}\t${dateStr}`;

        let linesContent = "RecordKey\tLineNum\tAccountCode\tNombre\tDebit\tCredit\tLineMemo\tTaxGroup\tRef1\tRef2\tCostingCode\r\n";
        linesContent += "RecordKey\tLineNum\tAccountCode\tNombre\tDebit\tCredit\tLineMemo\tTaxGroup\tRef1\tRef2\tCostingCode\r\n";

        summaryByUnit.forEach(unit => {
            let costingCode = "";
            if (unit.centerCode === "ADMON") costingCode = "ADMON";
            else if (unit.centerCode === "TTE") costingCode = `TTE-${unit.machineName}`;
            else costingCode = `${unit.centerCode}-${unit.machineName}`;
            
            linesContent += `1\t\t640000\t\t${unit.totalSalary.toFixed(2)}\t0.00\tNOMINA ${monthYearStr}\t\t\t\t${costingCode}\r\n`;
        });

        linesContent += `1\t\t475101\t\t0.00\t${excelTotals.retencionesK.toFixed(2)}\tRETENCIONES ${monthYearStr}\t\t\t\t\r\n`;
        linesContent += `1\t\t476000\t\t0.00\t${excelTotals.ssTrabajadorJ.toFixed(2)}\tSEG. SOCIAL. TRABAJADOR ${monthYearStr}\t\t\t\t\r\n`;
        linesContent += `1\t\t465000\t\t0.00\t${excelTotals.remuneracionesE.toFixed(2)}\tREMUNERACIONES ${monthYearStr}\t\t\t\t\r\n`;

        summaryByUnit.forEach(unit => {
            let costingCode = "";
            if (unit.centerCode === "ADMON") costingCode = "ADMON";
            else if (unit.centerCode === "TTE") costingCode = `TTE-${unit.machineName}`;
            else costingCode = `${unit.centerCode}-${unit.machineName}`;
            
            linesContent += `1\t\t642000\t\t${unit.totalSS.toFixed(2)}\t0.00\tSEG. SOCIAL ${monthYearStr}\t\t\t\t${costingCode}\r\n`;
        });

        linesContent += `1\t\t476000\t\t0.00\t${excelTotals.ss642Neto.toFixed(2)}\tSEG. SOC. ${monthYearStr}\t\t\t\t\r\n`;
        linesContent += `1\t\t466000\t\t0.00\t${excelTotals.planPensionesF.toFixed(2)}\tPLAN PENSIONES ${monthYearStr}\t\t\t\t\r\n`;

        downloadFile("JOURNALENTRIES.TXT", entriesContent);
        downloadFile("JOURNALENTRIES_LINES.TXT", linesContent);
    };

    return (
        <div className="space-y-10 pb-20 animate-in fade-in duration-500">
            <style dangerouslySetInnerHTML={{ __html: `
                @media print {
                    @page { size: A3 landscape; margin: 1cm; }
                    body { background: white !important; }
                    header, .no-print { display: none !important; }
                    main { padding: 0 !important; margin: 0 !important; max-width: none !important; }
                    .print-container { box-shadow: none !important; border: none !important; padding: 0 !important; width: 100% !important; }
                    .printable-table { width: 100% !important; border-collapse: collapse !important; font-size: 7.5pt !important; }
                    .printable-table th, .printable-table td { border: 0.1pt solid #ccc !important; padding: 3px 2px !important; }
                    .worker-row { background-color: #f8fafc !important; -webkit-print-color-adjust: exact; }
                }
            `}} />

            <div className="flex flex-col gap-4 border-b pb-4 bg-white p-4 rounded-xl shadow-sm no-print">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <button type="button" onClick={onBack} className="text-slate-500 hover:text-slate-700"><ArrowLeft size={24} /></button>
                        <div>
                            <h3 className="text-xl font-black text-slate-800 uppercase leading-none">Horas y Costes Personal</h3>
                            <p className="text-[10px] font-bold text-blue-600 uppercase mt-1">Generación de Asientos Contables TXT</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <input type="month" value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)} className="p-2 border rounded-xl font-bold bg-slate-50" />
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="bg-slate-50 p-4 rounded-2xl border-2 border-dashed border-slate-200 flex items-center gap-4">
                        <FileSpreadsheet className="text-indigo-600" size={24}/>
                        <div className="flex-1 min-w-0">
                            <h4 className="text-sm font-black text-slate-700 uppercase truncate">1. Subir Excel de Costes</h4>
                            <p className="text-[9px] text-slate-500 font-medium">Archivo necesario para extraer totales de pasivos.</p>
                        </div>
                        <label className="cursor-pointer bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-xs font-black uppercase flex items-center gap-2 shadow-md shrink-0">
                            <Upload size={14}/> {fileName ? 'Cambiar' : 'Subir'}
                            <input type="file" className="hidden" accept=".xlsx, .xls" onChange={handleFileUpload} />
                        </label>
                    </div>

                    <div className={`p-4 rounded-2xl border-2 flex items-center gap-4 transition-all ${fileName ? 'bg-blue-600 border-blue-400 text-white shadow-lg' : 'bg-slate-100 border-slate-200 text-slate-400 opacity-50'}`}>
                        <Play className={fileName ? 'text-blue-200' : ''} size={24}/>
                        <div className="flex-1">
                            <h4 className="text-sm font-black uppercase leading-none">2. Ejecutar y Generar</h4>
                            <p className={`text-[9px] font-medium mt-1 ${fileName ? 'text-blue-100' : 'text-slate-400'}`}>Calcula repartos y descarga archivos TXT.</p>
                        </div>
                        <button 
                            disabled={!fileName}
                            onClick={handleExecute}
                            className={`px-4 py-2 rounded-xl text-xs font-black uppercase flex items-center gap-2 transition-all ${fileName ? 'bg-white text-blue-600 hover:bg-blue-50 active:scale-95 shadow-md' : 'bg-slate-300 text-slate-500 cursor-not-allowed'}`}
                        >
                            Ejecutar Proceso
                        </button>
                    </div>
                </div>

                {isExecuted && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t">
                        <button onClick={() => setShowTables(!showTables)} className="flex-1 py-3 px-4 bg-slate-100 text-slate-700 rounded-xl font-black uppercase text-xs flex items-center justify-center gap-2 border hover:bg-slate-200">
                            {showTables ? <X size={16}/> : <Eye size={16}/>}
                            {showTables ? 'Ocultar Tablas' : 'Ver Tablas / Imprimir'}
                        </button>
                        <button onClick={generateTxtFiles} className="flex-1 py-3 px-4 bg-green-100 text-green-700 border border-green-200 rounded-xl font-black uppercase text-xs flex items-center justify-center gap-2 hover:bg-green-200">
                            <Download size={16}/> Re-descargar TXTs
                        </button>
                    </div>
                )}
            </div>

            {(showTables && !loading) ? (
                <>
                    <div className="bg-white p-6 rounded-2xl shadow-md border border-slate-100 mx-auto print-container overflow-x-auto relative">
                        <button onClick={() => window.print()} className="absolute top-6 right-6 p-2 bg-slate-900 text-white rounded-lg shadow-lg no-print hover:bg-black transition-all flex items-center gap-2 text-xs font-black uppercase">
                            <Printer size={16}/> Imprimir A3
                        </button>
                        
                        <div className="mb-6 flex items-center gap-2 border-b pb-4">
                            <User className="text-blue-600" size={24} />
                            <h4 className="font-black text-slate-800 uppercase tracking-tight">I. Detalle de Reparto por Trabajador</h4>
                        </div>
                        <table className="w-full border-collapse printable-table min-w-[1000px]">
                            <thead>
                                <tr className="bg-slate-900 text-white text-[10px] font-black uppercase">
                                    <th className="p-3 border border-slate-700 text-left">Trabajador / Unidad</th>
                                    <th className="p-3 border border-slate-700 text-center">Horas</th>
                                    <th className="p-3 border border-slate-700 text-center">Ratio</th>
                                    <th className="p-3 border border-slate-700 text-center bg-slate-800">Nóminas 640 (€)</th>
                                    <th className="p-3 border border-slate-700 text-center bg-slate-800">S. Sociales 642 (€)</th>
                                </tr>
                            </thead>
                            <tbody>
                                {distribution.map(worker => (
                                    <React.Fragment key={worker.workerId}>
                                        <tr className="worker-row bg-slate-50">
                                            <td className="p-3 border border-slate-200 font-black text-slate-900 truncate">{worker.workerName}</td>
                                            <td className="p-3 border border-slate-200 text-center font-black text-blue-700">{worker.totalWorkerHours}h</td>
                                            <td className="p-3 border border-slate-200 text-center font-black text-slate-400">1,0000</td>
                                            <td className="p-3 border border-slate-200 text-center font-black text-slate-800">{worker.salary640.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €</td>
                                            <td className="p-3 border border-slate-200 text-center font-black text-slate-800">{worker.ss642.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €</td>
                                        </tr>
                                        {worker.centers.map(center => center.machines.map(machine => {
                                            const rowKey = `${worker.workerId}::${center.centerId}::${machine.machineId}`;
                                            const hasReports = machine.reports.length > 0;
                                            const isExpanded = expandedRowKey === rowKey;

                                            return (
                                                <React.Fragment key={`${center.centerId}-${machine.machineId}`}>
                                                    <tr
                                                        onClick={() => hasReports && setExpandedRowKey(isExpanded ? null : rowKey)}
                                                        className={`${hasReports ? 'cursor-pointer hover:bg-blue-50/70 transition-colors' : 'hover:bg-slate-50/50'} ${isExpanded ? 'bg-blue-50/60' : ''}`}
                                                        title={hasReports ? 'Pinche para ver o modificar los partes diarios de esta línea' : undefined}
                                                    >
                                                        <td className="p-2 pl-8 border border-slate-100 text-slate-600 text-[10px]">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <div>
                                                                    <div className="font-bold flex items-center gap-1.5">
                                                                        {hasReports && (
                                                                            <span className="no-print text-blue-600 inline-flex items-center">
                                                                                {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                                                            </span>
                                                                        )}
                                                                        <span>{machine.machineName}</span>
                                                                    </div>
                                                                    <div className="text-[8px] text-slate-400 uppercase font-black pl-0.5">{center.centerName}</div>
                                                                </div>
                                                                {hasReports && (
                                                                    <span className="no-print text-[9px] font-black bg-blue-100/80 text-blue-700 px-2 py-0.5 rounded-full shrink-0">
                                                                        {machine.reports.length} {machine.reports.length === 1 ? 'día' : 'días'}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="p-2 border border-slate-100 text-center text-[10px]">{machine.hours}h</td>
                                                        <td className="p-2 border border-slate-100 text-center text-[10px]">{machine.ratio.toFixed(4)}</td>
                                                        <td className="p-2 border border-slate-100 text-center text-[10px] font-black text-green-700">{machine.lineSalary.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €</td>
                                                        <td className="p-2 border border-slate-100 text-center text-[10px] font-black text-indigo-700">{machine.lineSS.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €</td>
                                                    </tr>
                                                    {isExpanded && hasReports && (
                                                        <tr className="no-print bg-slate-50/95">
                                                            <td colSpan={5} className="p-3 pl-10 border border-blue-100">
                                                                <div className="bg-white border border-blue-200 rounded-xl p-3 space-y-2 shadow-sm">
                                                                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                                                        <span className="text-[10px] font-black text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                                                                            <Calendar size={13} className="text-blue-600" />
                                                                            Partes diarios registrados ({machine.reports.length})
                                                                        </span>
                                                                        <span className="text-[10px] font-bold text-slate-400">
                                                                            Pulse modificar para corregir fecha, centro, máquina o horas
                                                                        </span>
                                                                    </div>
                                                                    <div className="divide-y divide-slate-100">
                                                                        {machine.reports.map(rep => {
                                                                            const repDate = new Date(rep.date);
                                                                            return (
                                                                                <div key={rep.id} className="py-2 flex items-center justify-between gap-3 hover:bg-slate-50/80 px-2 rounded-lg transition-colors">
                                                                                    <div className="flex items-center gap-3 flex-wrap">
                                                                                        <span className="text-xs font-black text-slate-800 font-mono bg-slate-100 px-2 py-1 rounded-md">
                                                                                            {repDate.toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}
                                                                                        </span>
                                                                                        <span className="text-xs font-black text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">
                                                                                            {rep.hours}h
                                                                                        </span>
                                                                                        <span className="text-[11px] text-slate-600 font-bold">
                                                                                            {center.centerName} • {machine.machineName}
                                                                                        </span>
                                                                                    </div>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            setEditingPersonal(rep);
                                                                                        }}
                                                                                        className="px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-lg text-[10px] font-black uppercase flex items-center gap-1.5 shadow-sm transition-all shrink-0"
                                                                                    >
                                                                                        <Edit2 size={12} /> Modificar
                                                                                    </button>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        }))}
                                    </React.Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className="bg-white p-6 rounded-2xl shadow-md border border-slate-100 mx-auto print-container overflow-x-auto">
                        <div className="mb-6 flex items-center gap-2 border-b pb-4">
                            <TableProperties className="text-indigo-600" size={24} />
                            <h4 className="font-black text-slate-800 uppercase tracking-tight">II. Resumen de Costes por Centro y Máquina</h4>
                        </div>
                        <table className="w-full border-collapse printable-table min-w-[800px]">
                            <thead>
                                <tr className="bg-indigo-900 text-white text-[10px] font-black uppercase">
                                    <th className="p-3 border border-indigo-800 text-left">Centro de Coste (Cod)</th>
                                    <th className="p-3 border border-indigo-800 text-left">Máquina (Cod)</th>
                                    <th className="p-3 border border-indigo-800 text-center w-40 bg-indigo-950">Suma Nóminas 640 (€)</th>
                                    <th className="p-3 border border-indigo-800 text-center w-40 bg-indigo-950">Suma S. Sociales 642 (€)</th>
                                </tr>
                            </thead>
                            <tbody>
                                {summaryByUnit.map((unit, idx) => (
                                    <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                                        <td className="p-3 border border-slate-200 font-bold text-slate-700 text-xs">{unit.centerCode}</td>
                                        <td className="p-3 border border-slate-200 font-black text-slate-900 text-xs">{unit.machineName}</td>
                                        <td className="p-3 border border-slate-200 text-center font-mono font-black text-green-700 text-xs">{unit.totalSalary.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €</td>
                                        <td className="p-3 border border-slate-200 text-center font-mono font-black text-indigo-700 text-xs">{unit.totalSS.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €</td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot className="bg-slate-900 text-white font-black uppercase text-[11px]">
                                <tr>
                                    <td className="p-3 border border-slate-800 text-right pr-6" colSpan={2}>TOTALES VERIFICADOS (AJUSTADOS AL EXCEL)</td>
                                    <td className="p-3 border border-slate-800 text-center">{excelTotals?.nominaD.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €</td>
                                    <td className="p-3 border border-slate-800 text-center">{excelTotals?.ss642Neto.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €</td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </>
            ) : isExecuted && (
                <div className="py-20 flex flex-col items-center justify-center text-slate-400 animate-in zoom-in-95 duration-500">
                    <CheckCircle2 size={64} className="text-green-500 mb-4" />
                    <h4 className="text-xl font-black text-slate-800 uppercase tracking-tighter">Proceso Finalizado</h4>
                    <p className="text-sm font-medium text-center max-w-sm mt-2">Los archivos de diario se han descargado y los totales han sido ajustados según el Excel.</p>
                </div>
            )}
            
            {loading && (
                <div className="py-40 flex flex-col items-center justify-center text-slate-400">
                    <Loader2 className="animate-spin mb-4 text-blue-500" size={48} />
                    <p className="font-black uppercase text-xs tracking-widest">Calculando y ajustando repartos...</p>
                </div>
            )}

            {/* MODAL DE EDICIÓN PERSONAL (MISMO QUE AUDITORÍA DE PARTES) */}
            {editingPersonal && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-in fade-in duration-200 no-print">
                    <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border border-slate-100">
                        <div className="bg-green-600 text-white p-5 flex justify-between items-center">
                            <h4 className="font-bold flex items-center gap-2"><Clock size={20}/> Corregir Parte de Trabajo</h4>
                            <button type="button" onClick={() => setEditingPersonal(null)} className="p-1 hover:bg-green-500 rounded-lg transition-colors"><X size={24}/></button>
                        </div>
                        <form onSubmit={handleSavePersonalEdit} className="p-6 space-y-4">
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 uppercase mb-1">Fecha</label>
                                <input 
                                    type="date" 
                                    value={toLocalDateString(editingPersonal.date)}
                                    onChange={e => e.target.value && setEditingPersonal({...editingPersonal, date: new Date(`${e.target.value}T12:00:00`)})}
                                    className="w-full p-3 border rounded-xl font-bold bg-slate-50"
                                />
                            </div>

                            <div>
                                <label className="block text-[10px] font-black text-slate-400 uppercase mb-1">Centro de Trabajo</label>
                                <select 
                                    value={editingPersonal.costCenterId || ''}
                                    onChange={e => {
                                        const newCenterId = e.target.value;
                                        const currentMac = allMachines.find(m => m.id === editingPersonal.machineId);
                                        const isValid = currentMac && (
                                            currentMac.costCenterId === newCenterId || isMobileMachine(currentMac)
                                        );
                                        setEditingPersonal({
                                            ...editingPersonal, 
                                            costCenterId: newCenterId,
                                            machineId: isValid ? editingPersonal.machineId : ''
                                        });
                                    }}
                                    className="w-full p-3 border rounded-xl font-bold bg-slate-50"
                                >
                                    <option value="">-- Seleccionar Centro --</option>
                                    {allCenters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black text-slate-400 uppercase mb-1">Máquina / Tajo</label>
                                <select 
                                    value={editingPersonal.machineId || ''}
                                    onChange={e => setEditingPersonal({...editingPersonal, machineId: e.target.value})}
                                    className="w-full p-3 border rounded-xl font-bold bg-slate-50"
                                >
                                    <option value="">-- General / Sin asignar --</option>
                                    {allMachines
                                        .filter(m => m.activo !== false || m.id === editingPersonal.machineId)
                                        .filter(m => {
                                            if (!editingPersonal.costCenterId) return true;
                                            return m.costCenterId === editingPersonal.costCenterId || isMobileMachine(m);
                                        })
                                        .map(m => (
                                            <option key={m.id} value={m.id}>
                                                {m.companyCode ? `[${m.companyCode}] ` : ''}{m.name}
                                            </option>
                                        ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black text-slate-400 uppercase mb-1">Horas Trabajadas</label>
                                <input 
                                    type="number" step="0.5" 
                                    value={editingPersonal.hours}
                                    onChange={e => setEditingPersonal({...editingPersonal, hours: Number(e.target.value)})}
                                    className="w-full p-4 border rounded-2xl font-black text-2xl text-center bg-slate-50 focus:bg-white focus:ring-2 focus:ring-green-500 transition-all outline-none"
                                />
                            </div>

                            <div className="flex gap-2 pt-2">
                                <button type="button" onClick={() => handleDeletePersonal(editingPersonal.id)} disabled={savingEdit} className="flex-1 py-4 bg-red-50 text-red-600 rounded-2xl font-black uppercase text-xs tracking-widest flex items-center justify-center gap-2 hover:bg-red-100 transition-all">
                                    <Trash2 size={16}/> Borrar
                                </button>
                                <button type="submit" disabled={savingEdit} className="flex-[2] py-4 bg-green-600 text-white rounded-2xl font-black uppercase tracking-widest shadow-xl flex items-center justify-center gap-2 hover:bg-green-700 transition-all">
                                    {savingEdit ? <Loader2 className="animate-spin" size={20}/> : <Save size={16}/>} Guardar
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};
