export type VehicleCountingBasis = 'daily_cumulative' | 'hourly' | 'interval_15m';

export interface SavoniusSimulationInput {
  corridorName: string;
  turbineCount: number;
  vehiclesCount: number;
  countingBasis: VehicleCountingBasis;
  outputPowerWatts: number;
  avgVehicleSpeedKmh: number;
  turbineSpacingMeters: number;
  notes: string;
}

export interface TurbineRunRecord extends SavoniusSimulationInput {
  id: string;
  ownerId: string;
  theoreticalPowerWatts: number;
  efficiencyPerVehicleTurbine: number; // Wh per vehicle per turbine
  efficiencyRatio: number; // % of theoretical Savonius capacity
  createdAtMs: number;
  source: 'cloud' | 'local';
}

export interface SavoniusPhysicsOutput {
  hourlyVehicleRate: number;
  effectiveWindSpeedMs: number;
  theoreticalSingleTurbineWatts: number;
  theoreticalArrayWatts: number;
  realisticRatedWatts: number;
  wakeInterferenceFactor: number;
  efficiencyPerVehicleTurbine: number; // Wh per vehicle per turbine
  efficiencyRatio: number;
  dailyEnergyKwh: number;
  annualCo2OffsetKg: number;
}

const AIR_DENSITY = 1.225; // kg/m^3 at sea level, 15C
const ROTOR_DIAMETER_M = 0.92; // Savonius rotor diameter
const ROTOR_HEIGHT_M = 1.85; // Savonius rotor height
const SWEPT_AREA_M2 = ROTOR_DIAMETER_M * ROTOR_HEIGHT_M; // ~1.702 m^2
const SAVONIUS_CP = 0.145; // Realistic helical 2-scoop Savonius Cp in turbulent median wakes
const DRIVETRAIN_EFFICIENCY = 0.74; // Generator, rectifier, bearing & wake-angle losses

export function getWindowHours(basis: VehicleCountingBasis): number {
  switch (basis) {
    case 'daily_cumulative':
      return 24;
    case 'hourly':
      return 1;
    case 'interval_15m':
      return 0.25;
  }
}

export function getHourlyVehicleRate(
  vehiclesCount: number,
  basis: VehicleCountingBasis
): number {
  const hours = getWindowHours(basis);
  return vehiclesCount / hours;
}

/**
 * Computes realistic aerodynamic wake power and efficiency metrics for
 * 4-way highway median Savonius VAWT arrays.
 */
export function computeSavoniusPhysics(
  turbineCount: number,
  vehiclesCount: number,
  avgVehicleSpeedKmh: number,
  turbineSpacingMeters: number,
  measuredPowerWatts?: number,
  countingBasis: VehicleCountingBasis = 'daily_cumulative'
): SavoniusPhysicsOutput {
  const safeTurbines = Math.max(1, Math.min(500, Math.round(turbineCount)));
  const safeVehicles = Math.max(1, Math.min(250000, Math.round(vehiclesCount)));
  const safeSpeedKmh = Math.max(10, Math.min(250, avgVehicleSpeedKmh));
  const safeSpacingM = Math.max(2, Math.min(100, turbineSpacingMeters));

  const windowHours = getWindowHours(countingBasis);
  const hourlyVehicleRate = safeVehicles / windowHours;
  const vehicleSpeedMs = safeSpeedKmh / 3.6;

  // Traffic flow saturation across the 4-way highway corridor (vehicles/hour)
  const trafficFlowFactor = 1 - Math.exp(-hourlyVehicleRate / 180);

  // Induced slipstream velocity at median edge (~1.8m-2.5m from inner fast lanes)
  const wakeVelocityMs = vehicleSpeedMs * (0.21 + 0.15 * trafficFlowFactor);
  const ambientRoadDraftMs = 1.2;
  const effectiveWindSpeedMs = Math.sqrt(
    ambientRoadDraftMs * ambientRoadDraftMs + wakeVelocityMs * wakeVelocityMs
  );

  // Wake interference penalty when turbines are packed closer than 8m center-to-center
  const wakeInterferenceFactor =
    safeSpacingM >= 8
      ? 1.0
      : Math.max(0.6, 0.6 + 0.4 * ((safeSpacingM - 2) / 6));

  // Aerodynamic shaft power: P = 0.5 * rho * A * Cp * v^3
  const aerodynamicSingleWatts =
    0.5 *
    AIR_DENSITY *
    SWEPT_AREA_M2 *
    SAVONIUS_CP *
    Math.pow(effectiveWindSpeedMs, 3) *
    wakeInterferenceFactor;

  const theoreticalArrayWatts = Number(
    (aerodynamicSingleWatts * safeTurbines).toFixed(2)
  );

  // Realistic electrical output after generator/rectifier/turbulence losses
  const realisticRatedWatts = Number(
    (theoreticalArrayWatts * DRIVETRAIN_EFFICIENCY).toFixed(2)
  );

  const activePower =
    measuredPowerWatts !== undefined && Number.isFinite(measuredPowerWatts)
      ? Math.max(0, Math.min(5000000, measuredPowerWatts))
      : realisticRatedWatts;

  // Dimensionally exact energy captured per vehicle per turbine: Wh / (vehicle * turbine)
  const totalWindowEnergyWh = activePower * windowHours;
  const efficiencyPerVehicleTurbine = Number(
    (totalWindowEnergyWh / (safeVehicles * safeTurbines)).toFixed(4)
  );

  // Performance Index: ratio of measured electrical power to ideal aerodynamic wake potential (%)
  const efficiencyRatio =
    theoreticalArrayWatts > 0
      ? Number(
          Math.min(200, (activePower / theoreticalArrayWatts) * 100).toFixed(1)
        )
      : 0;

  const dailyEnergyKwh = Number(((activePower / 1000) * 24).toFixed(2));
  const annualCo2OffsetKg = Number((dailyEnergyKwh * 365 * 0.417).toFixed(1));

  return {
    hourlyVehicleRate: Number(hourlyVehicleRate.toFixed(1)),
    effectiveWindSpeedMs: Number(effectiveWindSpeedMs.toFixed(2)),
    theoreticalSingleTurbineWatts: Number(aerodynamicSingleWatts.toFixed(2)),
    theoreticalArrayWatts,
    realisticRatedWatts,
    wakeInterferenceFactor: Number(wakeInterferenceFactor.toFixed(3)),
    efficiencyPerVehicleTurbine,
    efficiencyRatio,
    dailyEnergyKwh,
    annualCo2OffsetKg,
  };
}

/**
 * Sanitizes and clamps payload values to match firebase-blueprint.json schema boundaries.
 */
export function sanitizeTurbineRunInput(
  input: SavoniusSimulationInput
): SavoniusSimulationInput & {
  theoreticalPowerWatts: number;
  efficiencyPerVehicleTurbine: number;
  efficiencyRatio: number;
} {
  const corridorName =
    input.corridorName.trim().slice(0, 80) || '4-Way Median Sector';
  const turbineCount = Math.max(
    1,
    Math.min(500, Math.round(input.turbineCount || 1))
  );
  const vehiclesCount = Math.max(
    1,
    Math.min(250000, Math.round(input.vehiclesCount || 1))
  );
  const countingBasis: VehicleCountingBasis =
    input.countingBasis === 'hourly' || input.countingBasis === 'interval_15m'
      ? input.countingBasis
      : 'daily_cumulative';
  const avgVehicleSpeedKmh = Number(
    Math.max(10, Math.min(250, input.avgVehicleSpeedKmh || 90)).toFixed(1)
  );
  const turbineSpacingMeters = Number(
    Math.max(2, Math.min(100, input.turbineSpacingMeters || 8)).toFixed(1)
  );
  const outputPowerWatts = Number(
    Math.max(0, Math.min(5000000, input.outputPowerWatts || 0)).toFixed(2)
  );
  const notes = input.notes.trim().slice(0, 280);

  const physics = computeSavoniusPhysics(
    turbineCount,
    vehiclesCount,
    avgVehicleSpeedKmh,
    turbineSpacingMeters,
    outputPowerWatts,
    countingBasis
  );

  return {
    corridorName,
    turbineCount,
    vehiclesCount,
    countingBasis,
    outputPowerWatts,
    avgVehicleSpeedKmh,
    turbineSpacingMeters,
    notes,
    theoreticalPowerWatts: physics.theoreticalArrayWatts,
    efficiencyPerVehicleTurbine: physics.efficiencyPerVehicleTurbine,
    efficiencyRatio: physics.efficiencyRatio,
  };
}

export interface LedSystemStatus {
  ratedPerLedWatts: number;
  totalRatedWatts: number;
  led1On: boolean;
  led2On: boolean;
  activeLedCount: number;
  led1Brightness: number; // 0..1
  led2Brightness: number; // 0..1
  ledPerformancePct: number; // 0..100
  statusLabel: 'Offline (Low Wake)' | 'Partial (1 LED Active)' | 'Optimal (2 LEDs Powered)';
}

/**
 * Evaluates indirect VAWT-to-LED electrical delivery through the median
 * rectifier/charge-controller bus for 2 highway LED luminaires (120W each).
 */
export function computeLedPerformance(
  vawtOutputWatts: number,
  overrideMode: 'auto' | 'on' | 'off' = 'auto'
): LedSystemStatus {
  const ratedPerLedWatts = 120;
  const totalRatedWatts = ratedPerLedWatts * 2; // 240W total load
  const cutInWatts = 40; // Minimum rectifier/driver cut-in threshold
  const secondLedThreshold = 140; // Threshold to energize second luminaire

  if (overrideMode === 'off') {
    return {
      ratedPerLedWatts,
      totalRatedWatts,
      led1On: false,
      led2On: false,
      activeLedCount: 0,
      led1Brightness: 0,
      led2Brightness: 0,
      ledPerformancePct: 0,
      statusLabel: 'Offline (Low Wake)',
    };
  }

  if (overrideMode === 'on') {
    return {
      ratedPerLedWatts,
      totalRatedWatts,
      led1On: true,
      led2On: true,
      activeLedCount: 2,
      led1Brightness: 1,
      led2Brightness: 1,
      ledPerformancePct: 100,
      statusLabel: 'Optimal (2 LEDs Powered)',
    };
  }

  const safeWatts = Math.max(0, vawtOutputWatts);
  const led1On = safeWatts >= cutInWatts;
  const led2On = safeWatts >= secondLedThreshold;
  const activeLedCount = (led1On ? 1 : 0) + (led2On ? 1 : 0);

  const led1Brightness = led1On
    ? Math.min(1, Math.max(0.35, safeWatts / ratedPerLedWatts))
    : 0;
  const led2Brightness = led2On
    ? Math.min(1, Math.max(0.35, (safeWatts - ratedPerLedWatts) / ratedPerLedWatts))
    : 0;

  const ledPerformancePct = led1On
    ? Number(Math.min(100, (safeWatts / totalRatedWatts) * 100).toFixed(1))
    : 0;

  const statusLabel =
    activeLedCount === 2
      ? 'Optimal (2 LEDs Powered)'
      : activeLedCount === 1
      ? 'Partial (1 LED Active)'
      : 'Offline (Low Wake)';

  return {
    ratedPerLedWatts,
    totalRatedWatts,
    led1On,
    led2On,
    activeLedCount,
    led1Brightness,
    led2Brightness,
    ledPerformancePct,
    statusLabel,
  };
}
