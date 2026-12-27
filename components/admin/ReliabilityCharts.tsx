import React from 'react';
import { ParetoItem } from '../../services/reliabilityEngine';

interface ParetoChartProps {
  title: string;
  subtitle?: string;
  items: ParetoItem[];
  maxBars?: number;
  barColor?: string;
  onSelectBar?: (item: ParetoItem) => void;
}

export const ParetoChart: React.FC<ParetoChartProps> = ({
  title,
  subtitle,
  items,
  maxBars = 10,
  barColor = '#dc2626',
  onSelectBar
}) => {
  const display = items.slice(0, maxBars);
  if (display.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h4 className="text-sm font-bold text-slate-800">{title}</h4>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        <p className="text-xs text-slate-400 py-10 text-center">Sin datos en el periodo seleccionado.</p>
      </div>
    );
  }

  const maxCount = Math.max(...display.map(d => d.count), 1);
  const width = 640;
  const height = 250;
  const padLeft = 36;
  const padRight = 40;
  const padTop = 20;
  const padBottom = 64;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const step = chartW / display.length;
  const barW = Math.min(40, step * 0.62);

  const linePoints = display
    .map((d, i) => {
      const cx = padLeft + i * step + step / 2;
      const cy = padTop + chartH - (d.cumulativePct / 100) * chartH;
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(' ');

  const y80 = padTop + chartH - 0.8 * chartH;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-900">{title}</h4>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-4 text-[11px] text-slate-500 font-medium">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-2 rounded-sm" style={{ backgroundColor: barColor }} />
            Incidencias
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 h-0.5 bg-slate-800" />
            % Acumulado
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 border-t border-dashed border-amber-600" />
            80%
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[460px] h-auto select-none">
          {/* Grid horizontales */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
            const y = padTop + chartH - frac * chartH;
            return (
              <g key={idx}>
                <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#e2e8f0" strokeWidth="1" />
                <text x={padLeft - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b" className="font-mono">
                  {Math.round(maxCount * frac)}
                </text>
                <text x={width - padRight + 6} y={y + 3} textAnchor="start" fontSize="9" fill="#64748b" className="font-mono">
                  {Math.round(frac * 100)}%
                </text>
              </g>
            );
          })}

          {/* Línea referencia 80% Pareto */}
          <line
            x1={padLeft}
            y1={y80}
            x2={width - padRight}
            y2={y80}
            stroke="#d97706"
            strokeWidth="1.2"
            strokeDasharray="4 3"
          />

          {/* Barras */}
          {display.map((d, i) => {
            const bx = padLeft + i * step + (step - barW) / 2;
            const bh = (d.count / maxCount) * chartH;
            const by = padTop + chartH - bh;
            const cx = padLeft + i * step + step / 2;
            const shortLabel = d.label.length > 14 ? `${d.label.slice(0, 13)}…` : d.label;

            return (
              <g
                key={d.key}
                onClick={() => onSelectBar?.(d)}
                className={onSelectBar ? 'cursor-pointer group' : ''}
              >
                <title>{`${d.label}: ${d.count} (${d.percentage}% · Acum. ${d.cumulativePct}%)`}</title>
                <rect
                  x={bx}
                  y={by}
                  width={barW}
                  height={Math.max(2, bh)}
                  rx="3"
                  fill={barColor}
                  fillOpacity={d.cumulativePct <= 82 ? 0.9 : 0.45}
                  className="transition-opacity group-hover:opacity-100"
                />
                <text x={cx} y={by - 4} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#0f172a" className="font-mono">
                  {d.count}
                </text>
                <text
                  x={cx}
                  y={padTop + chartH + 12}
                  textAnchor="end"
                  fontSize="9"
                  fill="#475569"
                  transform={`rotate(-30 ${cx} ${padTop + chartH + 12})`}
                >
                  {shortLabel}
                </text>
              </g>
            );
          })}

          {/* Curva acumulada */}
          <polyline fill="none" stroke="#0f172a" strokeWidth="2" points={linePoints} />
          {display.map((d, i) => {
            const cx = padLeft + i * step + step / 2;
            const cy = padTop + chartH - (d.cumulativePct / 100) * chartH;
            return (
              <g key={`pt-${d.key}`}>
                <circle cx={cx} cy={cy} r="3.2" fill="#ffffff" stroke="#0f172a" strokeWidth="2" />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

interface EvolutionBarChartProps {
  points: { label: string; primary: number; secondary?: number; highlight?: 'ANTES' | 'DESPUES' }[];
  primaryLabel: string;
  secondaryLabel?: string;
  unit: string;
}

export const SimpleEvolutionChart: React.FC<EvolutionBarChartProps> = ({
  points,
  primaryLabel,
  secondaryLabel,
  unit
}) => {
  if (points.length === 0) {
    return <p className="text-xs text-slate-400 text-center py-6">Sin serie disponible.</p>;
  }

  const maxVal = Math.max(...points.flatMap(p => [p.primary, p.secondary || 0]), 1);
  const width = 560;
  const height = 175;
  const padLeft = 36;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 34;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const step = chartW / points.length;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end gap-4 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-2 rounded-sm bg-slate-800" />
          {primaryLabel} ({unit})
        </span>
        {secondaryLabel && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-2 rounded-sm bg-slate-300" />
            {secondaryLabel} ({unit})
          </span>
        )}
      </div>
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[380px] h-auto select-none">
          {[0, 0.5, 1].map((frac, i) => {
            const y = padTop + chartH - frac * chartH;
            return (
              <g key={i}>
                <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#e2e8f0" strokeWidth="1" />
                <text x={padLeft - 5} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b" className="font-mono">
                  {(maxVal * frac).toFixed(maxVal < 10 ? 1 : 0)}
                </text>
              </g>
            );
          })}

          {points.map((p, idx) => {
            const cx = padLeft + idx * step + step / 2;
            const bw = secondaryLabel ? Math.min(18, step * 0.34) : Math.min(28, step * 0.55);
            const h1 = (p.primary / maxVal) * chartH;
            const y1 = padTop + chartH - h1;
            const color =
              p.highlight === 'ANTES'
                ? '#64748b'
                : p.highlight === 'DESPUES'
                ? '#16a34a'
                : '#1e293b';

            return (
              <g key={`${p.label}-${idx}`}>
                {secondaryLabel && p.secondary !== undefined ? (
                  <>
                    <rect
                      x={cx - bw - 1}
                      y={padTop + chartH - (p.secondary / maxVal) * chartH}
                      width={bw}
                      height={Math.max(2, (p.secondary / maxVal) * chartH)}
                      rx="2"
                      fill="#cbd5e1"
                    />
                    <rect
                      x={cx + 1}
                      y={y1}
                      width={bw}
                      height={Math.max(2, h1)}
                      rx="2"
                      fill={color}
                    />
                  </>
                ) : (
                  <rect
                    x={cx - bw / 2}
                    y={y1}
                    width={bw}
                    height={Math.max(2, h1)}
                    rx="2"
                    fill={color}
                  />
                )}
                <text x={cx} y={y1 - 3} textAnchor="middle" fontSize="8.5" fill="#0f172a" className="font-mono font-bold">
                  {p.primary > 0 ? p.primary.toFixed(maxVal < 10 ? 1 : 0) : '0'}
                </text>
                <text x={cx} y={padTop + chartH + 14} textAnchor="middle" fontSize="9" fill="#475569">
                  {p.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
