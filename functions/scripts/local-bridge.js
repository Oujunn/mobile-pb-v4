"use strict";

/**
 * Spark Plan Local Realtime Integration Bridge
 * ----------------------------------------------------------------------------
 * Runs the EXACT SAME core Haversine + deduplication engine as Cloud Functions
 * without requiring Firebase Blaze Plan.
 *
 * SAFETY DEFAULT:
 *   Connects ONLY to local RTDB Emulator (http://127.0.0.1:9000, ns=demo-panicbttn2-default-rtdb).
 *   To connect to a live Spark Plan RTDB during supervised hardware tests, you MUST
 *   explicitly set BOTH:
 *     BRIDGE_ALLOW_LIVE_RTDB=true
 *     BRIDGE_RTDB_URL=https://<your-rtdb-url>
 */

const { createCctvProvider } = require("../src/services/cctvProvider");
const {
  shouldProcessChannelUpdate,
  buildHardwareIncident,
  buildAppIncident,
  processIncident,
} = require("../src/core/incidentProcessor");
const { createStructuredLogger } = require("../src/core/logger");

const DEFAULT_POLL_MS = 1000;
const MAX_BACKOFF_MS = 15000;

function createBridgeConfig(env = process.env) {
  const emulatorHost = env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9000";
  const emulatorNs = env.FIREBASE_EMULATOR_NS || "demo-panicbttn2-default-rtdb";
  const allowLive = String(env.BRIDGE_ALLOW_LIVE_RTDB || "").toLowerCase() === "true";
  const liveUrl = (env.BRIDGE_RTDB_URL || "").trim().replace(/\/+$/, "");
  const pollMs = Math.max(500, Number(env.BRIDGE_POLL_MS) || DEFAULT_POLL_MS);
  const sourceMode = String(env.CCTV_SOURCE_MODE || "dummy").toLowerCase().trim();

  return {
    emulatorHost,
    emulatorNs,
    allowLive,
    liveUrl,
    pollMs,
    sourceMode,
    searchRadius: env.CCTV_SEARCH_RADIUS_M,
    maxResults: env.CCTV_MAX_RESULTS,
    datasetPath: env.CCTV_DATASET_PATH,
    hlsBaseUrl: env.CCTV_HLS_BASE_URL,
    webrtcBaseUrl: env.CCTV_WEBRTC_BASE_URL,
  };
}

function buildRtdbUrl(nodePath, cfg) {
  const clean = String(nodePath || "").replace(/^\/+/, "");
  if (cfg.allowLive && cfg.liveUrl) {
    return `${cfg.liveUrl}/${clean}.json`;
  }
  if (
    !cfg.emulatorHost.startsWith("127.0.0.1") &&
    !cfg.emulatorHost.startsWith("localhost")
  ) {
    throw new Error(
      `Refusing non-local RTDB host without BRIDGE_ALLOW_LIVE_RTDB=true: ${cfg.emulatorHost}`
    );
  }
  return `http://${cfg.emulatorHost}/${clean}.json?ns=${encodeURIComponent(cfg.emulatorNs)}`;
}

function createBridgeRunner({
  config = createBridgeConfig(),
  cctvProvider,
  rtdbClient,
  logger,
} = {}) {
  const log = logger || createStructuredLogger();
  const provider =
    cctvProvider ||
    createCctvProvider({
      mode: config.sourceMode,
      datasetPath: config.datasetPath,
      hlsBaseUrl: config.hlsBaseUrl,
      webrtcBaseUrl: config.webrtcBaseUrl,
    });

  const client = rtdbClient || {
    async get(nodePath) {
      const res = await fetch(buildRtdbUrl(nodePath, config));
      if (!res.ok) throw new Error(`GET ${nodePath} failed (${res.status})`);
      return res.json();
    },
    async put(nodePath, payload) {
      const res = await fetch(buildRtdbUrl(nodePath, config), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`PUT ${nodePath} failed (${res.status})`);
      return res.json();
    },
  };

  const matcherConfig = {
    cctvProvider: provider,
    searchRadius: config.searchRadius,
    maxResults: config.maxResults,
  };

  const prevChannels = {};
  const seenPublicPanics = new Set();
  const inFlightIds = new Set();
  let consecutiveErrors = 0;
  let timer = null;
  let stopped = false;

  async function initSnapshot() {
    const initialChannels = (await client.get("panicChannels")) || {};
    for (const [zone, zoneData] of Object.entries(initialChannels)) {
      if (zoneData && typeof zoneData === "object") {
        prevChannels[zone] = { ...zoneData };
      }
    }

    const initialPanics = (await client.get("public_panics")) || {};
    for (const reportId of Object.keys(initialPanics)) {
      seenPublicPanics.add(reportId);
    }
  }

  async function processOneIncident(incident) {
    if (inFlightIds.has(incident.incident_id)) return;
    inFlightIds.add(incident.incident_id);
    const startedAt = Date.now();

    try {
      const result = await processIncident(incident, matcherConfig);
      await client.put(`incident_cctv_matches/${result.incident_id}`, result);
      log.logMatchCompleted(result, {
        sourceMode: config.sourceMode,
        latencyMs: Date.now() - startedAt,
        transport: "local_bridge",
      });
    } catch (err) {
      log.error("bridge_event_error", "Failed processing individual bridge event", {
        incident_id: incident.incident_id,
        event_source: incident.event_source,
        error_code: "BRIDGE_EVENT_FAILED",
        latency_ms: Date.now() - startedAt,
        error: err,
      });
    } finally {
      inFlightIds.delete(incident.incident_id);
    }
  }

  async function pollOnce() {
    // 1. Check new public_panics/{reportId}
    const panics = (await client.get("public_panics")) || {};
    for (const [reportId, reportData] of Object.entries(panics)) {
      if (seenPublicPanics.has(reportId)) continue;
      seenPublicPanics.add(reportId);

      const incident = buildAppIncident(reportId, reportData);
      await processOneIncident(incident);
    }

    // 2. Check panicChannels/{zone}/{deviceKey} transitions
    const channels = (await client.get("panicChannels")) || {};
    for (const [zone, zoneData] of Object.entries(channels)) {
      if (!zoneData || typeof zoneData !== "object") continue;
      if (!prevChannels[zone]) prevChannels[zone] = {};

      for (const [deviceKey, afterVal] of Object.entries(zoneData)) {
        const beforeVal = prevChannels[zone][deviceKey] || null;
        prevChannels[zone][deviceKey] = afterVal;

        if (!shouldProcessChannelUpdate(beforeVal, afterVal)) continue;

        const incident = buildHardwareIncident(zone, deviceKey, afterVal);
        await processOneIncident(incident);
      }
    }
  }

  function nextDelayMs() {
    if (consecutiveErrors === 0) return config.pollMs;
    return Math.min(config.pollMs * 2 ** consecutiveErrors, MAX_BACKOFF_MS);
  }

  async function scheduleNext() {
    if (stopped) return;
    timer = setTimeout(async () => {
      if (stopped) return;
      try {
        await pollOnce();
        if (consecutiveErrors > 0) {
          log.info("bridge_recovered", "RTDB connectivity recovered; poll cadence restored", {
            previous_error_streak: consecutiveErrors,
          });
          consecutiveErrors = 0;
        }
      } catch (err) {
        consecutiveErrors += 1;
        log.warn("bridge_poll_retry", "RTDB poll failed; backing off before retry", {
          error_code: "BRIDGE_POLL_FAILED",
          consecutive_errors: consecutiveErrors,
          next_delay_ms: nextDelayMs(),
          error: err,
        });
      }
      scheduleNext();
    }, nextDelayMs());
  }

  async function start() {
    stopped = false;
    const targetMode = config.allowLive && config.liveUrl ? "live_rtdb" : "local_emulator";
    log.info("bridge_starting", "Starting Spark-compatible CCTV integration bridge", {
      target_mode: targetMode,
      source_mode: config.sourceMode,
      poll_ms: config.pollMs,
    });

    await initSnapshot();
    log.info("bridge_ready", "Initial RTDB snapshot captured; watching for new panic events", {
      initial_panic_count: seenPublicPanics.size,
      watched_zones: Object.keys(prevChannels),
    });

    scheduleNext();
  }

  function stop() {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    log.info("bridge_stopped", "Local CCTV integration bridge stopped", {});
  }

  return {
    initSnapshot,
    pollOnce,
    nextDelayMs,
    start,
    stop,
  };
}

if (require.main === module) {
  const runner = createBridgeRunner();
  process.on("SIGINT", () => {
    runner.stop();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    runner.stop();
    process.exit(0);
  });

  runner.start().catch((err) => {
    const log = createStructuredLogger();
    log.error("bridge_fatal", "Fatal startup error in local bridge", {
      error_code: "BRIDGE_FATAL_STARTUP",
      error: err,
    });
    process.exit(1);
  });
}

module.exports = {
  createBridgeConfig,
  buildRtdbUrl,
  createBridgeRunner,
};
