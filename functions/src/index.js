"use strict";

const admin = require("firebase-admin");
const firebaseLogger = require("firebase-functions/logger");
const {
  onValueCreated,
  onValueUpdated,
} = require("firebase-functions/v2/database");

const { createCctvProvider } = require("./services/cctvProvider");
const {
  CCTV_STATUS,
  shouldProcessChannelUpdate,
  buildHardwareIncident,
  buildAppIncident,
  processIncident,
} = require("./core/incidentProcessor");
const { createStructuredLogger } = require("./core/logger");
const { resolveSearchRadius, sanitizeRtdbKey } = require("./core/validators");

if (!admin.apps.length) {
  admin.initializeApp();
}

const IS_EMULATOR = process.env.FUNCTIONS_EMULATOR === "true";
const FUNCTION_REGION =
  process.env.CCTV_FUNCTION_REGION || (IS_EMULATOR ? undefined : "asia-southeast1");
const SOURCE_MODE = String(process.env.CCTV_SOURCE_MODE || "dummy").toLowerCase().trim();

function buildTriggerOptions(refPath) {
  return FUNCTION_REGION
    ? { ref: refPath, region: FUNCTION_REGION }
    : { ref: refPath };
}

const log = createStructuredLogger(firebaseLogger);

const cctvProvider = createCctvProvider({
  mode: SOURCE_MODE,
  datasetPath: process.env.CCTV_DATASET_PATH,
  hlsBaseUrl: process.env.CCTV_HLS_BASE_URL,
  webrtcBaseUrl: process.env.CCTV_WEBRTC_BASE_URL,
});

function getMatcherConfig() {
  return {
    cctvProvider,
    searchRadius: process.env.CCTV_SEARCH_RADIUS_M,
    maxResults: process.env.CCTV_MAX_RESULTS,
  };
}

async function safeWriteMatchResult(rootRef, result, contextMeta = {}) {
  try {
    await rootRef
      .child(`incident_cctv_matches/${result.incident_id}`)
      .set(result);
    return true;
  } catch (writeErr) {
    log.error("rtdb_write_failed", "Failed writing incident_cctv_matches payload", {
      ...contextMeta,
      incident_id: result.incident_id,
      error_code: "RTDB_WRITE_FAILED",
      error: writeErr,
    });
    return false;
  }
}

function buildFallbackErrorPayload({ incidentId, eventSource, deviceId = null, reportId = null }) {
  const now = Date.now();
  return {
    incident_id: sanitizeRtdbKey(incidentId),
    event_source: eventSource,
    device_id: deviceId,
    report_id: reportId,
    latitude: null,
    longitude: null,
    timestamp: now,
    matched_at: now,
    search_radius: resolveSearchRadius(process.env.CCTV_SEARCH_RADIUS_M),
    cctv_status: CCTV_STATUS.ERROR,
    matched_count: 0,
    matched_cctv: [],
    error_message: "Terjadi kesalahan internal saat memproses pencarian CCTV.",
  };
}

/**
 * Trigger 1: Panic Button via Aplikasi Mobile / Web (public_panics/{reportId})
 */
exports.onPublicPanicCreated = onValueCreated(
  buildTriggerOptions("/public_panics/{reportId}"),
  async (event) => {
    const startedAt = Date.now();
    const reportId = event.params?.reportId;
    const rootRef = event.data?.ref?.root;

    try {
      const reportData = event.data?.val();
      const incident = buildAppIncident(reportId, reportData);
      const result = await processIncident(incident, getMatcherConfig());

      await safeWriteMatchResult(rootRef, result, {
        trigger: "onPublicPanicCreated",
      });

      log.logMatchCompleted(result, {
        sourceMode: SOURCE_MODE,
        latencyMs: Date.now() - startedAt,
        transport: "cloud_functions",
      });
    } catch (err) {
      log.error("trigger_unhandled_error", "Unhandled error in onPublicPanicCreated", {
        trigger: "onPublicPanicCreated",
        report_id: reportId || null,
        error_code: "UNHANDLED_APP_TRIGGER_ERROR",
        latency_ms: Date.now() - startedAt,
        error: err,
      });

      if (rootRef && reportId) {
        const fallback = buildFallbackErrorPayload({
          incidentId: reportId,
          eventSource: "web",
          reportId: sanitizeRtdbKey(reportId),
        });
        await safeWriteMatchResult(rootRef, fallback, {
          trigger: "onPublicPanicCreated_fallback",
        });
      }
    }
  }
);

/**
 * Trigger 2: Panic Button Fisik ESP8266 (panicChannels/{zone}/{deviceKey})
 * Skips updates that carry a non-empty assigned_panic_id to avoid duplicating app events.
 */
exports.onPanicChannelUpdated = onValueUpdated(
  buildTriggerOptions("/panicChannels/{zone}/{deviceKey}"),
  async (event) => {
    const startedAt = Date.now();
    const zone = event.params?.zone;
    const deviceKey = event.params?.deviceKey;
    const rootRef = event.data?.after?.ref?.root;

    try {
      const beforeVal = event.data?.before?.val();
      const afterVal = event.data?.after?.val();

      if (!shouldProcessChannelUpdate(beforeVal, afterVal)) {
        log.debug("channel_update_skipped", "Skipped panicChannels update (inactive or app-assigned)", {
          zone,
          device_id: deviceKey,
          active_before: Boolean(beforeVal?.active),
          active_after: Boolean(afterVal?.active),
          has_assigned_panic_id: Boolean(
            typeof afterVal?.assigned_panic_id === "string" &&
              afterVal.assigned_panic_id.trim() !== ""
          ),
        });
        return;
      }

      const incident = buildHardwareIncident(zone, deviceKey, afterVal);
      const result = await processIncident(incident, getMatcherConfig());

      await safeWriteMatchResult(rootRef, result, {
        trigger: "onPanicChannelUpdated",
      });

      log.logMatchCompleted(result, {
        sourceMode: SOURCE_MODE,
        latencyMs: Date.now() - startedAt,
        transport: "cloud_functions",
      });
    } catch (err) {
      log.error("trigger_unhandled_error", "Unhandled error in onPanicChannelUpdated", {
        trigger: "onPanicChannelUpdated",
        zone,
        device_id: deviceKey,
        error_code: "UNHANDLED_HW_TRIGGER_ERROR",
        latency_ms: Date.now() - startedAt,
        error: err,
      });

      if (rootRef && zone && deviceKey) {
        const fallback = buildFallbackErrorPayload({
          incidentId: `hw_${sanitizeRtdbKey(zone)}_${sanitizeRtdbKey(deviceKey)}_${startedAt}`,
          eventSource: "hardware",
          deviceId: String(deviceKey),
        });
        await safeWriteMatchResult(rootRef, fallback, {
          trigger: "onPanicChannelUpdated_fallback",
        });
      }
    }
  }
);
