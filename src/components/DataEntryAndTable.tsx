import React, { useMemo, useState } from 'react';
import {
  CloudUpload,
  Download,
  Gauge,
  Lightbulb,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  computeLedPerformance,
  computeSavoniusPhysics,
  type SavoniusSimulationInput,
  type TurbineRunRecord,
  type VehicleCountingBasis,
} from '../physics/savoniusModel';
import type { LedOverrideMode, LiveSimStats } from './HighwayVawtScene';

interface DataEntryAndTableProps {
  input: SavoniusSimulationInput;
  onChangeInput: (next: SavoniusSimulationInput) => void;
  liveStats: LiveSimStats;
  ledOverrideMode: LedOverrideMode;
  onChangeLedOverrideMode: (mode: LedOverrideMode) => void;
  runs: TurbineRunRecord[];
  isSignedIn: boolean;
  isSaving: boolean;
  onSaveRun: (input: SavoniusSimulationInput) => Promise<void>;
  onDeleteRun: (run: TurbineRunRecord) => Promise<void>;
  onSignIn: () => Promise<void>;
}

const BASIS_LABELS: Record<VehicleCountingBasis, string> = {
  daily_cumulative: 'Daily Cumulative (24h)',
  hourly: 'Hourly Flow (1h)',
  interval_15m: '15-Min Sample',
};

export const DataEntryAndTable: React.FC<DataEntryAndTableProps> = ({
  input,
  onChangeInput,
  liveStats,
  ledOverrideMode,
  onChangeLedOverrideMode,
  runs,
  isSignedIn,
  isSaving,
  onSaveRun,
  onDeleteRun,
  onSignIn,
}) => {
  const [searchFilter, setSearchFilter] = useState('');
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const physics = useMemo(
    () =>
      computeSavoniusPhysics(
        input.turbineCount,
        input.vehiclesCount,
        input.avgVehicleSpeedKmh,
        input.turbineSpacingMeters,
        input.outputPowerWatts,
        input.countingBasis
      ),
    [input]
  );

  const entryLedStatus = useMemo(
    () => computeLedPerformance(input.outputPowerWatts, ledOverrideMode),
    [input.outputPowerWatts, ledOverrideMode]
  );

  const filteredRuns = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    const sorted = [...runs].sort((a, b) => b.createdAtMs - a.createdAtMs);
    if (!q) return sorted;
    return sorted.filter(
      (r) =>
        r.corridorName.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q)
    );
  }, [runs, searchFilter]);

  const handleField = <K extends keyof SavoniusSimulationInput>(
    key: K,
    value: SavoniusSimulationInput[K]
  ) => {
    onChangeInput({ ...input, [key]: value });
  };

  const handleSyncRealisticBaseline = () => {
    const baseline = computeSavoniusPhysics(
      input.turbineCount,
      input.vehiclesCount,
      input.avgVehicleSpeedKmh,
      input.turbineSpacingMeters,
      undefined,
      input.countingBasis
    );
    handleField('outputPowerWatts', baseline.realisticRatedWatts);
  };

  const handleCaptureLive3D = () => {
    const capturedPower =
      liveStats.instantWakePowerWatts > 0
        ? liveStats.instantWakePowerWatts
        : physics.realisticRatedWatts;
    onChangeInput({
      ...input,
      outputPowerWatts: Number(capturedPower.toFixed(1)),
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveFeedback(null);
    try {
      await onSaveRun(input);
      setSaveFeedback(
        isSignedIn
          ? 'Record saved to cloud database.'
          : 'Record saved to local session. Sign in to sync permanently.'
      );
      window.setTimeout(() => setSaveFeedback(null), 4000);
    } catch (err) {
      setSaveFeedback(
        err instanceof Error ? err.message : 'Unable to store record.'
      );
    }
  };

  const handleDownloadCsv = () => {
    if (runs.length === 0) return;
    const headers = [
      'Timestamp',
      'Corridor',
      'Turbines',
      'Vehicles',
      'CountingBasis',
      'AvgSpeed_kmh',
      'Spacing_m',
      'OutputPower_W',
      'WakePotential_W',
      'UnitYield_Wh_per_Veh_Turb',
      'CaptureRatio_pct',
      'Notes',
    ];
    const rows = runs.map((r) => [
      new Date(r.createdAtMs).toISOString(),
      `"${r.corridorName.replace(/"/g, '""')}"`,
      r.turbineCount,
      r.vehiclesCount,
      r.countingBasis,
      r.avgVehicleSpeedKmh,
      r.turbineSpacingMeters,
      r.outputPowerWatts,
      r.theoreticalPowerWatts,
      r.efficiencyPerVehicleTurbine,
      r.efficiencyRatio,
      `"${r.notes.replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join(
      '\n'
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `savonius-4way-efficiency-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sliderMaxVehicles =
    input.countingBasis === 'daily_cumulative'
      ? 24000
      : input.countingBasis === 'hourly'
      ? 1200
      : 300;
  const sliderStepVehicles =
    input.countingBasis === 'daily_cumulative' ? 100 : 10;

  return (
    <div className="space-y-8">
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              4-Lane Highway Parameters & Power Entry
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Enter Savonius turbine count, cumulative or interval vehicle traffic, and output power generated to compute and store efficiency metrics.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCaptureLive3D}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Gauge className="w-3.5 h-3.5 text-cyan-600" />
              <span>Capture Live 3D Output</span>
            </button>
            <button
              type="button"
              onClick={handleSyncRealisticBaseline}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-amber-600" />
              <span>Estimate Realistic Output</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6">
          {/* Primary User Inputs (8 cols) */}
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
            {/* 1. Number of Vertical Axis Wind Turbines (Savonius) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="input-turbines"
                  className="text-sm font-medium text-slate-800"
                >
                  Savonius VAWT Count
                </label>
                <span className="text-xs font-mono text-slate-500">
                  1 – 500 units
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={1}
                  max={60}
                  value={Math.min(60, input.turbineCount)}
                  onChange={(e) =>
                    handleField('turbineCount', Number(e.target.value))
                  }
                  className="studio-slider flex-1"
                  aria-label="Savonius VAWT Count Slider"
                />
                <input
                  id="input-turbines"
                  type="number"
                  min={1}
                  max={500}
                  required
                  value={input.turbineCount}
                  onChange={(e) =>
                    handleField(
                      'turbineCount',
                      Math.max(1, Math.min(500, Number(e.target.value) || 1))
                    )
                  }
                  className="w-24 px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500"
                />
              </div>
            </div>

            {/* 2. Counting Basis + Number of Vehicles Passing Through */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="input-vehicles"
                  className="text-sm font-medium text-slate-800"
                >
                  Vehicles Passing Through
                </label>
                <select
                  aria-label="Vehicle Counting Basis"
                  value={input.countingBasis}
                  onChange={(e) =>
                    handleField(
                      'countingBasis',
                      e.target.value as VehicleCountingBasis
                    )
                  }
                  className="text-xs font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded-md px-2 py-1 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                >
                  <option value="daily_cumulative">Daily Cumulative (24h sum)</option>
                  <option value="hourly">Hourly Flow (veh/hr)</option>
                  <option value="interval_15m">15-Min Window</option>
                </select>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={sliderStepVehicles}
                  max={sliderMaxVehicles}
                  step={sliderStepVehicles}
                  value={Math.min(sliderMaxVehicles, input.vehiclesCount)}
                  onChange={(e) =>
                    handleField('vehiclesCount', Number(e.target.value))
                  }
                  className="studio-slider flex-1"
                  aria-label="Vehicles Passing Through Slider"
                />
                <input
                  id="input-vehicles"
                  type="number"
                  min={1}
                  max={250000}
                  required
                  value={input.vehiclesCount}
                  onChange={(e) =>
                    handleField(
                      'vehiclesCount',
                      Math.max(1, Math.min(250000, Number(e.target.value) || 1))
                    )
                  }
                  className="w-28 px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500"
                />
              </div>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                Equivalent flow rate: {physics.hourlyVehicleRate.toFixed(0)} veh/hr across 4-lane highway
              </p>
            </div>

            {/* 3. Output Power Generated (W) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="input-power"
                  className="text-sm font-medium text-slate-800"
                >
                  Output Power Generated (Watts)
                </label>
                <span className="text-xs font-mono text-slate-500">
                  0 – 5,000,000 W
                </span>
              </div>
              <input
                id="input-power"
                type="number"
                step="0.1"
                min={0}
                max={5000000}
                required
                value={input.outputPowerWatts}
                onChange={(e) =>
                  handleField(
                    'outputPowerWatts',
                    Math.max(0, Math.min(5000000, Number(e.target.value) || 0))
                  )
                }
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
            </div>

            {/* 4. Average Traffic Speed */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="input-speed"
                  className="text-sm font-medium text-slate-800"
                >
                  Average Vehicle Speed (km/h)
                </label>
                <span className="text-xs font-mono text-slate-500">
                  10 – 250 km/h
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={30}
                  max={160}
                  step={5}
                  value={Math.min(160, Math.max(30, input.avgVehicleSpeedKmh))}
                  onChange={(e) =>
                    handleField('avgVehicleSpeedKmh', Number(e.target.value))
                  }
                  className="studio-slider flex-1"
                  aria-label="Average Vehicle Speed Slider"
                />
                <input
                  id="input-speed"
                  type="number"
                  min={10}
                  max={250}
                  required
                  value={input.avgVehicleSpeedKmh}
                  onChange={(e) =>
                    handleField(
                      'avgVehicleSpeedKmh',
                      Math.max(10, Math.min(250, Number(e.target.value) || 10))
                    )
                  }
                  className="w-24 px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500"
                />
              </div>
            </div>

            {/* 5. Corridor Name */}
            <div className="space-y-2">
              <label
                htmlFor="input-corridor"
                className="text-sm font-medium text-slate-800 block"
              >
                4-Lane Highway Corridor / Sector
              </label>
              <input
                id="input-corridor"
                type="text"
                maxLength={80}
                required
                value={input.corridorName}
                onChange={(e) => handleField('corridorName', e.target.value)}
                placeholder="e.g. I-95 4-Lane Median Sector A"
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
            </div>

            {/* 6. Turbine Spacing (m) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="input-spacing"
                  className="text-sm font-medium text-slate-800"
                >
                  Median Spacing (meters)
                </label>
                <span className="text-xs font-mono text-slate-500">
                  2 – 100 m
                </span>
              </div>
              <input
                id="input-spacing"
                type="number"
                step="0.5"
                min={2}
                max={100}
                required
                value={input.turbineSpacingMeters}
                onChange={(e) =>
                  handleField(
                    'turbineSpacingMeters',
                    Math.max(2, Math.min(100, Number(e.target.value) || 2))
                  )
                }
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
            </div>

            {/* 7. Field Notes */}
            <div className="sm:col-span-2 space-y-2">
              <label
                htmlFor="input-notes"
                className="text-sm font-medium text-slate-800 block"
              >
                Observation Notes (Optional)
              </label>
              <input
                id="input-notes"
                type="text"
                maxLength={280}
                value={input.notes}
                onChange={(e) => handleField('notes', e.target.value)}
                placeholder="Signal cycle timing, freight share, helical blade clearance..."
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
            </div>
          </div>

          {/* Right Live Aerodynamic Readout Summary (4 cols) */}
          <div className="lg:col-span-4 bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="text-xs font-medium text-slate-500">
                Calculated Energy Efficiency
              </div>

              <div>
                <div className="text-xs text-slate-500">
                  Unit Energy Yield (Per Vehicle · Turbine)
                </div>
                <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                  {physics.efficiencyPerVehicleTurbine.toFixed(4)}
                  <span className="text-xs font-normal text-slate-500 ml-1.5">
                    Wh / (veh·turb)
                  </span>
                </div>
              </div>

              <div className="h-px bg-slate-200" />

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-xs text-slate-500">Wake Potential</div>
                  <div className="text-base font-mono font-semibold text-slate-900 tabular-nums">
                    {physics.theoreticalArrayWatts.toFixed(1)} W
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Capture Ratio</div>
                  <div
                    className={`text-base font-mono font-semibold tabular-nums ${
                      physics.efficiencyRatio >= 70
                        ? 'text-emerald-700'
                        : physics.efficiencyRatio >= 45
                        ? 'text-amber-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {physics.efficiencyRatio.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Induced Wind</div>
                  <div className="text-sm font-mono font-medium text-slate-800 tabular-nums">
                    {physics.effectiveWindSpeedMs.toFixed(2)} m/s
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Daily Energy</div>
                  <div className="text-sm font-mono font-medium text-slate-800 tabular-nums">
                    {physics.dailyEnergyKwh.toFixed(2)} kWh
                  </div>
                </div>
              </div>

              <div className="h-px bg-slate-200" />

              {/* Indirect VAWT-Powered 2-LED Luminaire System */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                    <span>Median LED Load (2 × 120 W)</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {(['auto', 'on', 'off'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onChangeLedOverrideMode(mode)}
                        className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors cursor-pointer uppercase ${
                          ledOverrideMode === mode
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="text-[11px] text-slate-500">
                  Indirect bus: Savonius VAWTs → Rectifier Cabinet → Armored Conduit → LED Poles 1 & 2
                </p>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-2">
                    <div className="text-[11px] text-slate-500">LED 1 (SB)</div>
                    <div
                      className={`font-mono font-semibold tabular-nums mt-0.5 ${
                        liveStats.ledStatus.led1On
                          ? 'text-amber-600'
                          : 'text-slate-400'
                      }`}
                    >
                      {liveStats.ledStatus.led1On
                        ? `ON (${Math.round(liveStats.ledStatus.led1Brightness * 100)}%)`
                        : 'OFF'}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-2">
                    <div className="text-[11px] text-slate-500">LED 2 (NB)</div>
                    <div
                      className={`font-mono font-semibold tabular-nums mt-0.5 ${
                        liveStats.ledStatus.led2On
                          ? 'text-amber-600'
                          : 'text-slate-400'
                      }`}
                    >
                      {liveStats.ledStatus.led2On
                        ? `ON (${Math.round(liveStats.ledStatus.led2Brightness * 100)}%)`
                        : 'OFF'}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-2">
                    <div className="text-[11px] text-slate-500">Live Perf</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      {liveStats.ledStatus.ledPerformancePct.toFixed(0)}%
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs bg-white border border-slate-200 rounded-lg px-3 py-2">
                  <span className="text-slate-600">
                    Entered Load ({input.outputPowerWatts.toFixed(0)} W)
                  </span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {entryLedStatus.activeLedCount}/2 Active · {entryLedStatus.ledPerformancePct.toFixed(1)}%
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <button
                type="submit"
                disabled={isSaving}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {isSaving
                    ? 'Storing Record...'
                    : isSignedIn
                    ? 'Store Record to Cloud'
                    : 'Store Record to Session'}
                </span>
              </button>

              {!isSignedIn && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-cyan-800 bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  <span>Sign in with Google for Cloud Sync</span>
                </button>
              )}

              {saveFeedback && (
                <p className="text-xs text-slate-600 text-center">
                  {saveFeedback}
                </p>
              )}
            </div>
          </div>
        </div>
      </form>

      {/* Stored Data Log Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Stored Efficiency Records
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {runs.length} {runs.length === 1 ? 'record' : 'records'} stored for trend evaluation
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filter corridor or notes..."
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-500 w-52"
            />
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={runs.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download CSV</span>
            </button>
          </div>
        </div>

        {filteredRuns.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            {runs.length === 0
              ? 'No stored turbine runs yet. Use the form above to record your first observation.'
              : 'No records match your corridor filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Corridor</th>
                  <th className="py-3 px-4 text-right">VAWTs</th>
                  <th className="py-3 px-4 text-right">Vehicles</th>
                  <th className="py-3 px-4">Basis</th>
                  <th className="py-3 px-4 text-right">Output Power</th>
                  <th className="py-3 px-4 text-right">Unit Yield</th>
                  <th className="py-3 px-4 text-right">Capture Ratio</th>
                  <th className="py-3 px-4">Storage</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredRuns.map((run) => (
                  <tr
                    key={run.id}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">
                        {run.corridorName}
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        {new Date(run.createdAtMs).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      {run.turbineCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      {run.vehiclesCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {BASIS_LABELS[run.countingBasis]}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {run.outputPowerWatts.toFixed(1)} W
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-cyan-700 font-medium">
                      {run.efficiencyPerVehicleTurbine.toFixed(4)} Wh/v·t
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <span
                        className={
                          run.efficiencyRatio >= 70
                            ? 'text-emerald-700 font-medium'
                            : run.efficiencyRatio >= 45
                            ? 'text-amber-700 font-medium'
                            : 'text-rose-700 font-medium'
                        }
                      >
                        {run.efficiencyRatio.toFixed(1)}%
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500">
                      {run.source === 'cloud' ? 'Cloud' : 'Session'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteRun(run)}
                        aria-label={`Delete run ${run.corridorName}`}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
