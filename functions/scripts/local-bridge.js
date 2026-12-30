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

const EMULATOR_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9000";
const EMULATOR_NS = process.env.FIREBASE_EMULATOR_NS || "demo-panicbttn2-default-rtdb";
const ALLOW_LIVE = String(process.env.BRIDGE_ALLOW_LIVE_RTDB || "").toLowerCase() === "true";
const LIVE_URL = (process.env.BRIDGE_RTDB_URL || "").trim().replace(/\/+$/, "");
const POLL_INTERVAL_MS = Math.max(500, Number(process.env.BRIDGE_POLL_MS) || 1000);

function buildRtdbUrl(nodePath) {
  const clean = nodePath.replace(/^\/+/, "");
  if (ALLOW_LIVE && LIVE_URL) {
    return `${LIVE_URL}/${clean}.json`;
  }
  if (!EMULATOR_HOST.startsWith("127.0.0.1") && !EMULATOR_HOST.startsWith("localhost")) {
    throw new Error(`Refusing non-local RTDB host without BRIDGE_ALLOW_LIVE_RTDB=true: ${EMULATOR_HOST}`);
  }
  return `http://${EMULATOR_HOST}/${clean}.json?ns=${encodeURIComponent(EMULATOR_NS)}`;
}

async function rtdbGet(nodePath) {
  const res = await fetch(buildRtdbUrl(nodePath));
  if (!res.ok) throw new Error(`GET ${nodePath} failed (${res.status})`);
  return res.json();
}

async function rtdbPut(nodePath, payload) {
  const res = await fetch(buildRtdbUrl(nodePath), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`PUT ${nodePath} failed (${res.status})`);
  return res.json();
}

const cctvProvider = createCctvProvider({
  mode: process.env.CCTV_SOURCE_MODE,
  datasetPath: process.env.CCTV_DATASET_PATH,
  hlsBaseUrl: process.env.CCTV_HLS_BASE_URL,
  webrtcBaseUrl: process.env.CCTV_WEBRTC_BASE_URL,
});

const matcherConfig = {
  cctvProvider,
  searchRadius: process.env.CCTV_SEARCH_RADIUS_M,
  maxResults: process.env.CCTV_MAX_RESULTS,
};

async function startBridge() {
  const targetLabel = ALLOW_LIVE && LIVE_URL
    ? `LIVE RTDB (${LIVE_URL})`
    : `LOCAL EMULATOR (http://${EMULATOR_HOST}, ns=${EMULATOR_NS})`;

  console.log(`[CCTV Bridge] Starting Spark-compatible worker -> ${targetLabel}`);
  console.log(`[CCTV Bridge] Dataset: ${cctvProvider.datasetPath}`);

  // Snapshot existing keys at startup so historical records are NOT reprocessed
  const prevChannels = (await rtdbGet("panicChannels")) || {};
  const seenPublicPanics = new Set(Object.keys((await rtdbGet("public_panics")) || {}));

  console.log(`[CCTV Bridge] Watching panicChannels & public_panics every ${POLL_INTERVAL_MS}ms...`);

  const tick = async () => {
    try {
      // 1. Check new public_panics/{reportId}
      const panics = (await rtdbGet("public_panics")) || {};
      for (const [reportId, reportData] of Object.entries(panics)) {
        if (seenPublicPanics.has(reportId)) continue;
        seenPublicPanics.add(reportId);

        const incident = buildAppIncident(reportId, reportData);
        const result = await processIncident(incident, matcherConfig);
        await rtdbPut(`incident_cctv_matches/${result.incident_id}`, result);
        console.log(`[CCTV Bridge] App match written: ${result.incident_id} -> ${result.cctv_status} (${result.matched_count})`);
      }

      // 2. Check panicChannels/{zone}/{deviceKey} transitions
      const channels = (await rtdbGet("panicChannels")) || {};
      for (const [zone, zoneData] of Object.entries(channels)) {
        if (!zoneData || typeof zoneData !== "object") continue;
        if (!prevChannels[zone]) prevChannels[zone] = {};

        for (const [deviceKey, afterVal] of Object.entries(zoneData)) {
          const beforeVal = prevChannels[zone][deviceKey] || null;
          prevChannels[zone][deviceKey] = afterVal;

          if (!shouldProcessChannelUpdate(beforeVal, afterVal)) continue;

          const incident = buildHardwareIncident(zone, deviceKey, afterVal);
          const result = await processIncident(incident, matcherConfig);
          await rtdbPut(`incident_cctv_matches/${result.incident_id}`, result);
          console.log(`[CCTV Bridge] Hardware match written: ${result.incident_id} -> ${result.cctv_status} (${result.matched_count})`);
        }
      }
    } catch (err) {
      console.error("[CCTV Bridge] Poll error:", err.message);
    }
  };

  setInterval(tick, POLL_INTERVAL_MS);
}

if (require.main === module) {
  startBridge().catch((err) => {
    console.error("[CCTV Bridge] Fatal startup error:", err);
    process.exit(1);
  });
}

module.exports = { startBridge };
