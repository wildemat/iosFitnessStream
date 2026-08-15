#!/usr/bin/env node
/**
 * FitnessStream metric emitter
 *
 * Simulates an iOS workout session by POSTing random metrics to the local
 * receiver every second.  Elapsed time, energy, distance, and steps
 * accumulate realistically; GPS coordinates do a gentle random walk.
 *
 * With --hyrox it instead simulates a Hyrox race: 16 stations in order, one
 * every STATION_SECONDS, banking a split with a slightly-off-goal actual as
 * each one finishes.
 *
 * Usage:
 *   node emitter.js                # posts to http://localhost:8080/
 *   node emitter.js --hyrox        # Hyrox race simulation
 *   PORT=3000 node emitter.js
 */

const http = require('http');

const PORT = process.env.PORT || 8080;
const INTERVAL_MS = 1_000;
const HYROX = process.argv.includes('--hyrox');

const WORKOUT_TYPES = ['Running', 'Cycling', 'Walking', 'Hiking'];
const workoutType = HYROX
  ? 'Hyrox'
  : WORKOUT_TYPES[Math.floor(Math.random() * WORKOUT_TYPES.length)];

/** Seconds spent in each station before the race advances. */
const STATION_SECONDS = 15;

/** Mirrors overlays/src/components/CurrentStationOverlay/stationCards.ts */
const HYROX_STATIONS = [
  { api: 'run_1',              name: 'Run 1',              custom: 'Run 1',   goal: 330 },
  { api: 'ski_erg',            name: 'SkiErg',             custom: 'Ski',     goal: 270 },
  { api: 'run_2',              name: 'Run 2',              custom: 'Run 2',   goal: 330 },
  { api: 'sled_push',          name: 'Sled Push',          custom: 'Push',    goal: 180 },
  { api: 'run_3',              name: 'Run 3',              custom: 'Run 3',   goal: 330 },
  { api: 'sled_pull',          name: 'Sled Pull',          custom: 'Pull',    goal: 240 },
  { api: 'run_4',              name: 'Run 4',              custom: 'Run 4',   goal: 330 },
  { api: 'burpee_broad_jumps', name: 'Burpee Broad Jumps', custom: 'Burpees', goal: 300 },
  { api: 'run_5',              name: 'Run 5',              custom: 'Run 5',   goal: 330 },
  { api: 'rowing',             name: 'Rowing',             custom: 'Row',     goal: 240 },
  { api: 'run_6',              name: 'Run 6',              custom: 'Run 6',   goal: 330 },
  { api: 'farmers_carry',      name: 'Farmers Carry',      custom: 'Carry',   goal: 120 },
  { api: 'run_7',              name: 'Run 7',              custom: 'Run 7',   goal: 330 },
  { api: 'sandbag_lunges',     name: 'Sandbag Lunges',     custom: 'Lunges',  goal: 240 },
  { api: 'run_8',              name: 'Run 8',              custom: 'Run 8',   goal: 330 },
  { api: 'wall_balls',         name: 'Wall Balls',         custom: 'Wallies', goal: 330 },
];

// Hyrox race state
let totalTime = 0;
let stationTime = 0;
let stationIndex = 0;
let stationTicks = 0;
let targetActual = null;
const stationSplits = {};

// Accumulated state
let elapsedSeconds = 0;
let activeEnergyKcal = 0;
let distanceMeters = 0;
let stepCount = 0;
let latitude = 37.7749;
let longitude = -122.4194;
let elevationMeters = 48;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

/**
 * Advances the Hyrox race by one tick.
 *
 * Each station is compressed into STATION_SECONDS of wall clock but reports a
 * plausible race duration: at the start of a station we pick a target a little
 * either side of its goal, then run the station clock towards it.  Finished
 * stations are banked into station_splits and the race loops so the demo can
 * be left running.
 */
function tickHyrox() {
  const station = HYROX_STATIONS[stationIndex];
  if (targetActual === null) {
    targetActual = station.goal * rand(0.88, 1.15);
  }

  const step = targetActual / STATION_SECONDS;
  stationTime += step;
  totalTime += step;
  stationTicks += 1;

  if (stationTicks >= STATION_SECONDS) {
    stationSplits[station.api] = {
      name: station.name,
      custom_name: station.custom,
      goal: station.goal,
      actual: round1(stationTime),
    };
    stationIndex += 1;
    stationTime = 0;
    stationTicks = 0;
    targetActual = null;

    if (stationIndex >= HYROX_STATIONS.length) {
      console.log(`Race complete in ${round1(totalTime)}s — restarting`);
      stationIndex = 0;
      totalTime = 0;
      for (const key of Object.keys(stationSplits)) delete stationSplits[key];
    }
  }
}

function hyroxFields() {
  const station = HYROX_STATIONS[stationIndex];
  const fields = {
    total_time: round1(totalTime),
    station_time: round1(stationTime),
    station_goal_time: station.goal,
    station_name: station.api,
    station_custom_name: station.custom,
    station_index: stationIndex,
    station_splits: stationSplits,
  };
  // Run segments report current-segment pace (min/km) once a few seconds in,
  // mirroring the app's distance-gated behaviour.
  if (station.api.startsWith('run_') && stationTime >= 5) {
    fields.station_pace_min_per_km = round1(station.goal / 60 + rand(-0.4, 0.6));
  }
  return fields;
}

function buildPayload() {
  elapsedSeconds += INTERVAL_MS / 1000;

  const heartRate = Math.round(rand(100, 180));
  const heartRateZone = heartRate < 110 ? 1
    : heartRate < 130 ? 2
    : heartRate < 150 ? 3
    : heartRate < 170 ? 4
    : 5;

  activeEnergyKcal += rand(0.1, 0.4);
  distanceMeters += rand(1, 5);
  stepCount += Math.round(rand(1, 4));

  latitude += rand(-0.00002, 0.00002);
  longitude += rand(-0.00002, 0.00002);
  elevationMeters += rand(-0.3, 0.3);

  const paceMinPerKm = rand(4.0, 8.0);

  if (HYROX) tickHyrox();

  return {
    workout_type: workoutType,
    elapsed_seconds: elapsedSeconds,
    heart_rate: heartRate,
    heart_rate_zone: heartRateZone,
    active_energy_kcal: Math.round(activeEnergyKcal * 100) / 100,
    distance_meters: Math.round(distanceMeters * 100) / 100,
    pace_min_per_km: Math.round(paceMinPerKm * 100) / 100,
    step_count: stepCount,
    latitude: Math.round(latitude * 1e6) / 1e6,
    longitude: Math.round(longitude * 1e6) / 1e6,
    elevation_meters: Math.round(elevationMeters * 100) / 100,
    timestamp: new Date().toISOString(),
    ...(HYROX ? hyroxFields() : {}),
  };
}

function send(payload) {
  const data = JSON.stringify(payload);
  const req = http.request(
    {
      hostname: 'localhost',
      port: PORT,
      path: '/',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
      },
    },
    (res) => {
      res.resume(); // drain
    },
  );
  req.on('error', (err) => {
    process.stderr.write(`[emitter] POST failed: ${err.message}\n`);
  });
  req.end(data);
}

console.log(`Emitting ${workoutType} metrics to http://localhost:${PORT}/ every ${INTERVAL_MS}ms`);
if (HYROX) {
  console.log(
    `Hyrox mode: ${HYROX_STATIONS.length} stations, ${STATION_SECONDS}s each ` +
      `(~${(HYROX_STATIONS.length * STATION_SECONDS) / 60} min per race)`,
  );
}

const timer = setInterval(() => send(buildPayload()), INTERVAL_MS);

process.on('SIGINT', () => { clearInterval(timer); process.exit(0); });
process.on('SIGTERM', () => { clearInterval(timer); process.exit(0); });
