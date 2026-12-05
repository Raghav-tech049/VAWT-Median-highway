import React, { useMemo, useState } from 'react';
import type { TurbineRunRecord } from '../physics/savoniusModel';

interface EfficiencyChartsProps {
  runs: TurbineRunRecord[];
}

export const EfficiencyCharts: React.FC<EfficiencyChartsProps> = ({ runs }) => {
  const [hoveredRunIdx, setHoveredRunIdx] = useState<number | null>(null);
  const [hoveredScatterIdx, setHoveredScatterIdx] = useState<number | null>(
    null
  );

  const orderedRuns = useMemo(
    () => [...runs].sort((a, b) => a.createdAtMs - b.createdAtMs),
    [runs]
  );

  const scatterRuns = useMemo(
    () => [...runs].sort((a, b) => a.vehiclesCount - b.vehiclesCount),
    [runs]
  );

  const chartW = 620;
  const chartH = 260;
  const pad = { top: 24, right: 24, bottom: 40, left: 58 };
  const plotW = chartW - pad.left - pad.right;
  const plotH = chartH - pad.top - pad.bottom;

  if (runs.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h3 className="text-base font-semibold text-slate-900">
          No Energy Efficiency Records Yet
        </h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto mt-1.5">
          Adjust the Savonius turbine count, cumulative vehicle volume, and output power in the console above, then click Store Record to plot efficiency trends.
        </p>
      </div>
    );
  }

  const maxPower = Math.max(
    100,
    ...orderedRuns.flatMap((r) => [r.outputPowerWatts, r.theoreticalPowerWatts])
  );
  const yPowerMax = Math.ceil(maxPower * 1.15);

  const getPowerX = (idx: number) => {
    if (orderedRuns.length === 1) return pad.left + plotW / 2;
    return pad.left + (idx / (orderedRuns.length - 1)) * plotW;
  };
  const getPowerY = (watts: number) =>
    pad.top + plotH - (watts / yPowerMax) * plotH;

  const measuredPath = orderedRuns
    .map(
      (r, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${getPowerX(idx).toFixed(1)} ${getPowerY(
          r.outputPowerWatts
        ).toFixed(1)}`
    )
    .join(' ');

  const theoreticalPath = orderedRuns
    .map(
      (r, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${getPowerX(idx).toFixed(1)} ${getPowerY(
          r.theoreticalPowerWatts
        ).toFixed(1)}`
    )
    .join(' ');

  const areaPath =
    orderedRuns.length > 1
      ? `${measuredPath} L ${getPowerX(orderedRuns.length - 1).toFixed(1)} ${(
          pad.top + plotH
        ).toFixed(1)} L ${getPowerX(0).toFixed(1)} ${(pad.top + plotH).toFixed(
          1
        )} Z`
      : '';

  const minVeh = Math.min(...scatterRuns.map((r) => r.vehiclesCount));
  const maxVeh = Math.max(
    minVeh + 10,
    ...scatterRuns.map((r) => r.vehiclesCount)
  );
  const maxEff = Math.max(
    0.5,
    ...scatterRuns.map((r) => r.efficiencyPerVehicleTurbine)
  );
  const yEffMax = maxEff * 1.18;

  const getScatterX = (veh: number) =>
    pad.left + ((veh - minVeh) / (maxVeh - minVeh)) * plotW;
  const getScatterY = (eff: number) =>
    pad.top + plotH - (eff / yEffMax) * plotH;

  const scatterTrendPath = scatterRuns
    .map(
      (r, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${getScatterX(r.vehiclesCount).toFixed(
          1
        )} ${getScatterY(r.efficiencyPerVehicleTurbine).toFixed(1)}`
    )
    .join(' ');

  const activeHoverRun =
    hoveredRunIdx !== null ? orderedRuns[hoveredRunIdx] : null;
  const activeScatterRun =
    hoveredScatterIdx !== null ? scatterRuns[hoveredScatterIdx] : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Chart 1: Measured vs Theoretical Power Output Trend */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Output Power & Wake Potential Trend
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Measured electrical output compared against Savonius aerodynamic wake potential
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-cyan-600 inline-block" />
              <span>Measured (W)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-t-2 border-dashed border-amber-500 inline-block" />
              <span>Wake Potential (W)</span>
            </span>
          </div>
        </div>

        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="w-full h-auto cursor-crosshair select-none"
            role="img"
            aria-label="Power output trend across recorded runs"
          >
            <defs>
              <linearGradient id="powerAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0891b2" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#0891b2" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = pad.top + plotH * (1 - t);
              const val = Math.round(yPowerMax * t);
              return (
                <g key={t}>
                  <line
                    x1={pad.left}
                    y1={y}
                    x2={pad.left + plotW}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeWidth="1"
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-500 font-mono text-[10px] tabular-nums"
                  >
                    {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
                  </text>
                </g>
              );
            })}

            <text
              x={pad.left + plotW / 2}
              y={chartH - 8}
              textAnchor="middle"
              className="fill-slate-500 text-[11px]"
            >
              Logged Run Sequence ({orderedRuns.length} records)
            </text>

            {areaPath && <path d={areaPath} fill="url(#powerAreaGrad)" />}

            {orderedRuns.length > 1 && (
              <path
                d={theoreticalPath}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
            )}

            {orderedRuns.length > 1 && (
              <path
                d={measuredPath}
                fill="none"
                stroke="#0891b2"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
            )}

            {hoveredRunIdx !== null && (
              <line
                x1={getPowerX(hoveredRunIdx)}
                y1={pad.top}
                x2={getPowerX(hoveredRunIdx)}
                y2={pad.top + plotH}
                stroke="#64748b"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

            {orderedRuns.map((r, idx) => {
              const cx = getPowerX(idx);
              const cyM = getPowerY(r.outputPowerWatts);
              const cyT = getPowerY(r.theoreticalPowerWatts);
              const isHov = hoveredRunIdx === idx;
              return (
                <g key={r.id}>
                  <circle
                    cx={cx}
                    cy={cyT}
                    r={isHov ? 4.5 : 3}
                    fill="#ffffff"
                    stroke="#f59e0b"
                    strokeWidth="2"
                  />
                  <circle
                    cx={cx}
                    cy={cyM}
                    r={isHov ? 5.5 : 3.5}
                    fill="#0891b2"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                  <rect
                    x={cx - 14}
                    y={pad.top}
                    width={28}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHoveredRunIdx(idx)}
                    onMouseLeave={() => setHoveredRunIdx(null)}
                  />
                </g>
              );
            })}
          </svg>

          <div className="mt-2 min-h-[38px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            {activeHoverRun ? (
              <>
                <span className="font-semibold text-slate-900">
                  {activeHoverRun.corridorName}
                </span>
                <span className="text-cyan-700">
                  Measured: {activeHoverRun.outputPowerWatts.toFixed(1)} W
                </span>
                <span className="text-amber-700">
                  Potential: {activeHoverRun.theoreticalPowerWatts.toFixed(1)} W
                </span>
                <span className="text-slate-700">
                  Capture: {activeHoverRun.efficiencyRatio.toFixed(1)}%
                </span>
              </>
            ) : (
              <span className="text-slate-500">
                Hover over any run node to inspect exact power and capture ratio coordinates.
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Chart 2: Vehicle Volume vs Unit Energy Efficiency (Wh / vehicle·turbine) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Traffic Volume vs. Unit Energy Yield
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Watt-hours captured per passing vehicle per turbine across traffic densities
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="font-mono">Wh / (veh · turb)</span>
          </div>
        </div>

        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="w-full h-auto cursor-crosshair select-none"
            role="img"
            aria-label="Traffic volume versus turbine unit energy efficiency scatter plot"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = pad.top + plotH * (1 - t);
              const val = yEffMax * t;
              return (
                <g key={t}>
                  <line
                    x1={pad.left}
                    y1={y}
                    x2={pad.left + plotW}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeWidth="1"
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-500 font-mono text-[10px] tabular-nums"
                  >
                    {val.toFixed(2)}
                  </text>
                </g>
              );
            })}

            {[0, 0.5, 1].map((t) => {
              const x = pad.left + plotW * t;
              const vehVal = Math.round(minVeh + (maxVeh - minVeh) * t);
              return (
                <text
                  key={t}
                  x={x}
                  y={pad.top + plotH + 16}
                  textAnchor="middle"
                  className="fill-slate-500 font-mono text-[10px] tabular-nums"
                >
                  {vehVal.toLocaleString()} veh
                </text>
              );
            })}

            <text
              x={pad.left + plotW / 2}
              y={chartH - 6}
              textAnchor="middle"
              className="fill-slate-500 text-[11px]"
            >
              Passing Vehicles Count
            </text>

            {scatterRuns.length > 1 && (
              <path
                d={scatterTrendPath}
                fill="none"
                stroke="#0f766e"
                strokeWidth="2"
                strokeOpacity="0.65"
              />
            )}

            {activeScatterRun && (
              <line
                x1={getScatterX(activeScatterRun.vehiclesCount)}
                y1={pad.top}
                x2={getScatterX(activeScatterRun.vehiclesCount)}
                y2={pad.top + plotH}
                stroke="#64748b"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

            {scatterRuns.map((r, idx) => {
              const cx = getScatterX(r.vehiclesCount);
              const cy = getScatterY(r.efficiencyPerVehicleTurbine);
              const radius = Math.min(9, 4 + Math.sqrt(r.turbineCount) * 0.7);
              const isHov = hoveredScatterIdx === idx;
              return (
                <g key={r.id}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isHov ? radius + 2 : radius}
                    fill="#0d9488"
                    fillOpacity={isHov ? 0.95 : 0.75}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    onMouseEnter={() => setHoveredScatterIdx(idx)}
                    onMouseLeave={() => setHoveredScatterIdx(null)}
                  />
                </g>
              );
            })}
          </svg>

          <div className="mt-2 min-h-[38px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            {activeScatterRun ? (
              <>
                <span className="font-semibold text-slate-900">
                  {activeScatterRun.turbineCount} VAWTs ·{' '}
                  {activeScatterRun.vehiclesCount.toLocaleString()} Veh
                </span>
                <span className="text-teal-700">
                  Yield: {activeScatterRun.efficiencyPerVehicleTurbine.toFixed(3)}{' '}
                  Wh/veh·turb
                </span>
                <span className="text-slate-700">
                  Speed: {activeScatterRun.avgVehicleSpeedKmh} km/h
                </span>
              </>
            ) : (
              <span className="text-slate-500">
                Node radius scales with Savonius turbine count. Hover nodes to inspect unit energy yield.
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
