import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { CloudUpload } from 'lucide-react';
import { DataEntryAndTable } from './components/DataEntryAndTable';
import { EfficiencyCharts } from './components/EfficiencyCharts';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  HighwayVawtScene,
  type LedOverrideMode,
  type LiveSimStats,
} from './components/HighwayVawtScene';
import {
  auth,
  createTurbineRun,
  deleteTurbineRun,
  signInWithGoogle,
  signOutUser,
  subscribeToUserRuns,
  testFirestoreConnection,
} from './lib/firebase';
import {
  computeLedPerformance,
  computeSavoniusPhysics,
  sanitizeTurbineRunInput,
  type SavoniusSimulationInput,
  type TurbineRunRecord,
} from './physics/savoniusModel';

const LOCAL_STORAGE_KEY = 'helixmedian_session_runs_v2';

function loadSessionRuns(): TurbineRunRecord[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function DashboardApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudRuns, setCloudRuns] = useState<TurbineRunRecord[]>([]);
  const [sessionRuns, setSessionRuns] = useState<TurbineRunRecord[]>(() =>
    loadSessionRuns()
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingSession, setIsSyncingSession] = useState(false);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);

  const [input, setInput] = useState<SavoniusSimulationInput>(() => {
    const initialPhysics = computeSavoniusPhysics(
      12,
      4800,
      90,
      10,
      undefined,
      'daily_cumulative'
    );
    return {
      corridorName: 'I-95 4-Lane Median Sector A',
      turbineCount: 12,
      vehiclesCount: 4800,
      countingBasis: 'daily_cumulative',
      outputPowerWatts: initialPhysics.realisticRatedWatts,
      avgVehicleSpeedKmh: 90,
      turbineSpacingMeters: 10,
      notes: '180-deg helical Savonius aluminum rotor array in 4-lane highway median',
    };
  });

  const [ledOverrideMode, setLedOverrideMode] = useState<LedOverrideMode>('auto');

  const [liveStats, setLiveStats] = useState<LiveSimStats>({
    activeVehiclesInCorridor: 14,
    vehiclesPassedCounter: 0,
    instantWakePowerWatts: 0,
    meanRotorRpm: 0,
    ledStatus: computeLedPerformance(0, 'auto'),
  });

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) {
      setCloudRuns([]);
      return;
    }
    const unsub = subscribeToUserRuns(
      uid,
      (runs) => {
        setCloudRuns(runs);
      },
      (err) => {
        setFirestoreError(err);
      }
    );
    return unsub;
  }, [authReady, uid]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        LOCAL_STORAGE_KEY,
        JSON.stringify(sessionRuns)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [sessionRuns]);

  if (firestoreError) {
    throw firestoreError;
  }

  const combinedRuns = useMemo(() => {
    return [...cloudRuns, ...sessionRuns];
  }, [cloudRuns, sessionRuns]);

  const summaryKpis = useMemo(() => {
    if (combinedRuns.length === 0) {
      return {
        totalRuns: 0,
        meanEfficiency: 0,
        peakPowerWatts: 0,
        meanCaptureRatio: 0,
      };
    }
    const totalEff = combinedRuns.reduce(
      (acc, r) => acc + r.efficiencyPerVehicleTurbine,
      0
    );
    const totalRatio = combinedRuns.reduce(
      (acc, r) => acc + r.efficiencyRatio,
      0
    );
    const peakPower = Math.max(
      ...combinedRuns.map((r) => r.outputPowerWatts)
    );
    return {
      totalRuns: combinedRuns.length,
      meanEfficiency: totalEff / combinedRuns.length,
      peakPowerWatts: peakPower,
      meanCaptureRatio: totalRatio / combinedRuns.length,
    };
  }, [combinedRuns]);

  const handleSaveRun = async (runInput: SavoniusSimulationInput) => {
    setIsSaving(true);
    try {
      if (user) {
        await createTurbineRun(user.uid, runInput);
      } else {
        const sanitized = sanitizeTurbineRunInput(runInput);
        const localRecord: TurbineRunRecord = {
          ...sanitized,
          id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ownerId: 'local',
          createdAtMs: Date.now(),
          source: 'local',
        };
        setSessionRuns((prev) => [...prev, localRecord]);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteRun = async (run: TurbineRunRecord) => {
    if (run.source === 'cloud' && user) {
      await deleteTurbineRun(run.id);
    } else {
      setSessionRuns((prev) => prev.filter((item) => item.id !== run.id));
    }
  };

  const handleSyncSessionRunsToCloud = async () => {
    if (!user || sessionRuns.length === 0) return;
    setIsSyncingSession(true);
    try {
      for (const r of sessionRuns) {
        await createTurbineRun(user.uid, {
          corridorName: r.corridorName,
          turbineCount: r.turbineCount,
          vehiclesCount: r.vehiclesCount,
          countingBasis: r.countingBasis,
          outputPowerWatts: r.outputPowerWatts,
          avgVehicleSpeedKmh: r.avgVehicleSpeedKmh,
          turbineSpacingMeters: r.turbineSpacingMeters,
          notes: r.notes,
        });
      }
      setSessionRuns([]);
    } finally {
      setIsSyncingSession(false);
    }
  };

  const handleAuthAction = async () => {
    if (user) {
      await signOutUser();
    } else {
      await signInWithGoogle();
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="sticky top-0 z-30 bg-white/95 border-b border-slate-200 px-6 py-3.5">
        <div className="max-w-[1360px] mx-auto flex items-center justify-between gap-8">
          <a
            href="#corridor-view"
            className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            HelixMedian
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#corridor-view"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              3D Highway
            </a>
            <a
              href="#telemetry-input"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Log & Inputs
            </a>
            <a
              href="#efficiency-trends"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Efficiency Trends
            </a>
            <a
              href="#saved-records"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Saved Records
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleAuthAction}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {user
                ? `Sign Out (${user.displayName?.split(' ')[0] ?? 'User'})`
                : 'Sign in with Google'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1360px] w-full mx-auto px-6 py-6 space-y-10">
        <section id="corridor-view" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h1
                className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-slate-900"
                style={{ textWrap: 'balance' }}
              >
                4-Lane Highway Median Savonius VAWT Simulator & Efficiency Lab
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Simulate bidirectional 4-lane highway traffic passing helical Savonius turbines mounted along the central median and analyze energy efficiency across daily cumulative or hourly traffic counts.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>180° Helical Savonius</span>
              <span aria-hidden="true">·</span>
              <span>4-Lane Divided Highway</span>
              <span aria-hidden="true">·</span>
              <span>Drag to Orbit / Scroll to Zoom</span>
            </div>
          </div>

          <HighwayVawtScene
            turbineCount={input.turbineCount}
            vehiclesCount={input.vehiclesCount}
            countingBasis={input.countingBasis}
            avgVehicleSpeedKmh={input.avgVehicleSpeedKmh}
            turbineSpacingMeters={input.turbineSpacingMeters}
            ledOverrideMode={ledOverrideMode}
            onChangeLedOverrideMode={setLedOverrideMode}
            onLiveStats={setLiveStats}
          />
        </section>

        {user && sessionRuns.length > 0 && (
          <div className="bg-cyan-50 border border-cyan-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-cyan-950">
              You have{' '}
              <span className="font-mono font-semibold">
                {sessionRuns.length}
              </span>{' '}
              unsynced session {sessionRuns.length === 1 ? 'record' : 'records'}. Sync them to your Firestore database to preserve them across devices.
            </p>
            <button
              type="button"
              onClick={handleSyncSessionRunsToCloud}
              disabled={isSyncingSession}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-cyan-700 hover:bg-cyan-800 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>
                {isSyncingSession ? 'Syncing...' : 'Sync Session Runs to Cloud'}
              </span>
            </button>
          </div>
        )}

        <section
          aria-label="Efficiency Summary Metrics"
          className="grid grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Logged Test Runs</div>
            <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1">
              {summaryKpis.totalRuns}
              <span className="text-xs font-normal text-slate-400 ml-1.5">
                records
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Mean Unit Yield</div>
            <div className="text-2xl font-mono font-bold text-cyan-700 tabular-nums mt-1">
              {summaryKpis.meanEfficiency.toFixed(4)}
              <span className="text-xs font-normal text-slate-400 ml-1.5">
                Wh/veh·turb
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Peak Array Output</div>
            <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1">
              {summaryKpis.peakPowerWatts >= 1000
                ? (summaryKpis.peakPowerWatts / 1000).toFixed(2)
                : summaryKpis.peakPowerWatts.toFixed(1)}
              <span className="text-xs font-normal text-slate-400 ml-1.5">
                {summaryKpis.peakPowerWatts >= 1000 ? 'kW' : 'W'}
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Mean Capture Ratio</div>
            <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1">
              {summaryKpis.meanCaptureRatio.toFixed(1)}
              <span className="text-xs font-normal text-slate-400 ml-1.5">
                % wake
              </span>
            </div>
          </div>
        </section>

        <section id="telemetry-input">
          <div id="saved-records">
            <DataEntryAndTable
              input={input}
              onChangeInput={setInput}
              liveStats={liveStats}
              ledOverrideMode={ledOverrideMode}
              onChangeLedOverrideMode={setLedOverrideMode}
              runs={combinedRuns}
              isSignedIn={Boolean(user)}
              isSaving={isSaving}
              onSaveRun={handleSaveRun}
              onDeleteRun={handleDeleteRun}
              onSignIn={async () => {
                await signInWithGoogle();
              }}
            />
          </div>
        </section>

        <section id="efficiency-trends" className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Energy Efficiency Trend Analysis
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Compare measured output power against the Savonius wake model and evaluate per-vehicle energy yield across traffic densities.
            </p>
          </div>
          <EfficiencyCharts runs={combinedRuns} />
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1360px] mx-auto px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>HelixMedian VAWT Lab · 4-Lane Savonius Energy Analytics</span>
          <span>Air Density 1.225 kg/m³ · Swept Area 1.70 m² · Cp 0.145 · Drivetrain 74%</span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DashboardApp />
    </ErrorBoundary>
  );
}
