
import React, { useState, useEffect } from 'react';
import { Machine, OperationLog, ServiceProvider, StoppageStatus } from '../../types';
import { getServiceProviders } from '../../services/db';
import { Save, Loader2, Clock } from 'lucide-react';

interface Props {
  machine: Machine;
  onSubmit: (data: Partial<OperationLog>) => void;
  onCancel: () => void;
}

const QUICK_MINUTES = [15, 30, 60, 120];

export const BreakdownForm: React.FC<Props> = ({ machine, onSubmit, onCancel }) => {
  const [hours, setHours] = useState<number | ''>(machine.currentHours || '');
  const [cause, setCause] = useState('');
  const [solution, setSolution] = useState('');
  const [providerId, setProviderId] = useState('');
  const [providers, setProviders] = useState<ServiceProvider[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  // Parada de producción (simple, sin exigir causa raíz ni costes al operario)
  const [causedStoppage, setCausedStoppage] = useState<StoppageStatus>('UNKNOWN');
  const [stoppageMinutes, setStoppageMinutes] = useState<string>('');
  const [stoppagePending, setStoppagePending] = useState<boolean>(false);

  useEffect(() => {
    getServiceProviders().then(setProviders);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true); // Bloqueo inmediato

    let parsedMinutes: number | null = null;
    if (causedStoppage === 'YES' && !stoppagePending && stoppageMinutes.trim() !== '') {
      const n = Number(stoppageMinutes);
      if (!isNaN(n) && n > 0) {
        parsedMinutes = Math.round(n);
      }
    }

    const isPending = causedStoppage === 'YES' && (stoppagePending || parsedMinutes === null);

    onSubmit({
      hoursAtExecution: Number(hours),
      breakdownCause: cause,
      breakdownSolution: solution,
      repairerId: providerId,
      maintenanceType: undefined,
      causedStoppage,
      stoppageMinutes: parsedMinutes,
      stoppagePending: isPending
    });
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl shadow-md space-y-4">
      <h3 className="text-xl font-bold text-slate-800 border-b pb-2 mb-4 bg-red-50 p-2 rounded-t text-red-700">Registro de Avería</h3>

      {machine.requiresHours && (
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">
            {machine.counterUnit === 'KM' ? 'Kilómetros Actuales *' : 'Horas/Kilómetros Actuales *'}
          </label>
          <input
            type="number"
            required
            min={machine.currentHours}
            value={hours}
            onChange={e => setHours(Number(e.target.value))}
            className="w-full p-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-red-500 font-mono"
          />
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">Causa de la avería *</label>
        <textarea
          required
          rows={3}
          value={cause}
          onChange={e => setCause(e.target.value)}
          className="w-full p-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-red-500"
        ></textarea>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">Solución aplicada *</label>
        <textarea
          required
          rows={3}
          value={solution}
          onChange={e => setSolution(e.target.value)}
          className="w-full p-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-red-500"
        ></textarea>
      </div>

      {/* Apartado sencillo de parada de producción */}
      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
        <label className="block text-sm font-semibold text-slate-800 flex items-center gap-2">
          <Clock size={16} className="text-red-600 shrink-0" />
          ¿Ha provocado una parada de producción?
        </label>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { val: 'YES', label: 'Sí' },
              { val: 'NO', label: 'No' },
              { val: 'UNKNOWN', label: 'Desconocido' }
            ] as { val: StoppageStatus; label: string }[]
          ).map(opt => (
            <button
              key={opt.val}
              type="button"
              onClick={() => {
                setCausedStoppage(opt.val);
                if (opt.val !== 'YES') {
                  setStoppageMinutes('');
                  setStoppagePending(false);
                }
              }}
              className={`py-2.5 px-3 rounded-lg text-sm font-semibold border transition-colors whitespace-nowrap ${
                causedStoppage === opt.val
                  ? opt.val === 'YES'
                    ? 'bg-red-600 text-white border-red-600 shadow-sm'
                    : 'bg-slate-800 text-white border-slate-800 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {causedStoppage === 'YES' && (
          <div className="pt-2 space-y-3 border-t border-slate-200">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Duración aproximada de la parada (minutos)
              </label>
              <div className="flex gap-1.5 mb-2">
                {QUICK_MINUTES.map(m => (
                  <button
                    key={m}
                    type="button"
                    disabled={stoppagePending}
                    onClick={() => {
                      setStoppagePending(false);
                      setStoppageMinutes(String(m));
                    }}
                    className={`flex-1 py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors disabled:opacity-40 ${
                      !stoppagePending && stoppageMinutes === String(m)
                        ? 'bg-red-50 border-red-400 text-red-700'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {m} min
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={1}
                step={1}
                disabled={stoppagePending}
                placeholder="Ej. 45"
                value={stoppageMinutes}
                onChange={e => setStoppageMinutes(e.target.value)}
                className="w-full p-2.5 border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-red-500 font-mono text-sm disabled:bg-slate-100 disabled:text-slate-400"
              />
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer select-none text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={stoppagePending}
                onChange={e => {
                  setStoppagePending(e.target.checked);
                  if (e.target.checked) setStoppageMinutes('');
                }}
                className="w-4 h-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
              />
              Dejar duración pendiente (todavía no se conoce)
            </label>
          </div>
        )}
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">Quién repara? *</label>
        <select
          required
          value={providerId}
          onChange={e => setProviderId(e.target.value)}
          className="w-full p-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-red-500"
        >
          <option value="">-- Seleccionar Empresa --</option>
          {providers.map(p => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>

      <div className="flex gap-3 mt-6">
        <button type="button" disabled={isSaving} onClick={onCancel} className="flex-1 py-3 border border-slate-300 rounded-lg text-slate-600 font-medium">Cancelar</button>
        <button type="submit" disabled={isSaving} className="flex-1 py-3 bg-red-600 rounded-lg text-white font-bold flex justify-center items-center gap-2 hover:bg-red-700 disabled:opacity-50">
          {isSaving ? <Loader2 className="animate-spin w-5 h-5" /> : <Save className="w-5 h-5" />}
          {isSaving ? 'Registrando...' : 'Registrar Avería'}
        </button>
      </div>
    </form>
  );
};
