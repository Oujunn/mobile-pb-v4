"use strict";

const admin = require("firebase-admin");
const logger = require("firebase-functions/logger");
const {
  onValueCreated,
  onValueUpdated,
} = require("firebase-functions/v2/database");

const { createCctvProvider } = require("./services/cctvProvider");
const {
  shouldProcessChannelUpdate,
  buildHardwareIncident,
  buildAppIncident,
  processIncident,
} = require("./core/incidentProcessor");

if (!admin.apps.length) {
  admin.initializeApp();
}

const cctvProvider = createCctvProvider({
  mode: process.env.CCTV_SOURCE_MODE,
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

/**
 * Trigger 1: Panic Button via Aplikasi Mobile / Web (public_panics/{reportId})
 */
exports.onPublicPanicCreated = onValueCreated(
  "/public_panics/{reportId}",
  async (event) => {
    const reportId = event.params.reportId;
    const reportData = event.data.val();

    const incident = buildAppIncident(reportId, reportData);
    const result = await processIncident(incident, getMatcherConfig());

    // Write back to the exact RTDB instance that emitted the trigger
    await event.data.ref.root
      .child(`incident_cctv_matches/${result.incident_id}`)
      .set(result);

    logger.info("Processed app panic CCTV match", {
      incident_id: result.incident_id,
      event_source: result.event_source,
      cctv_status: result.cctv_status,
      matched_count: result.matched_count,
    });
  }
);

/**
 * Trigger 2: Panic Button Fisik ESP8266 (panicChannels/{zone}/{deviceKey})
 * Skips updates that carry a non-empty assigned_panic_id to avoid duplicating app events.
 */
exports.onPanicChannelUpdated = onValueUpdated(
  "/panicChannels/{zone}/{deviceKey}",
  async (event) => {
    const { zone, deviceKey } = event.params;
    const beforeVal = event.data.before.val();
    const afterVal = event.data.after.val();

    if (!shouldProcessChannelUpdate(beforeVal, afterVal)) {
      logger.debug("Skipped panicChannels update (inactive or app-assigned)", {
        zone,
        deviceKey,
        activeBefore: beforeVal?.active,
        activeAfter: afterVal?.active,
        hasAssignedPanicId: Boolean(
          typeof afterVal?.assigned_panic_id === "string" &&
            afterVal.assigned_panic_id.trim() !== ""
        ),
      });
      return;
    }

    const incident = buildHardwareIncident(zone, deviceKey, afterVal);
    const result = await processIncident(incident, getMatcherConfig());

    // Write back to the exact RTDB instance that emitted the trigger
    await event.data.after.ref.root
      .child(`incident_cctv_matches/${result.incident_id}`)
      .set(result);

    logger.info("Processed hardware panic CCTV match", {
      incident_id: result.incident_id,
      device_id: result.device_id,
      cctv_status: result.cctv_status,
      matched_count: result.matched_count,
    });
  }
);
