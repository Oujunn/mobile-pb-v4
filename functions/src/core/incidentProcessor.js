"use strict";

const {
  parseCoordinate,
  isValidCoordinates,
  normalizeTimestamp,
  sanitizeRtdbKey,
  resolveSearchRadius,
  resolveMaxResults,
} = require("./validators");
const { findNearestCctvs } = require("./haversine");

const CCTV_STATUS = Object.freeze({
  MATCHED: "matched",
  NO_MATCH: "no_match",
  INVALID_LOCATION: "invalid_location",
  ERROR: "error",
});

const EMPTY_DEVICE_SENTINELS = new Set([
  "",
  "-",
  "null",
  "none",
  "undefined",
]);

function normalizeOptionalDeviceId(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (EMPTY_DEVICE_SENTINELS.has(trimmed.toLowerCase())) {
    return null;
  }
  return trimmed;
}

/**
 * Deduplication guard for panicChannels/{zone}/{deviceKey} updates.
 * Processes ONLY false/unset -> true transitions where assigned_panic_id is empty
 * (pure physical hardware press; app-triggered panics already fired on public_panics).
 */
function shouldProcessChannelUpdate(beforeVal, afterVal) {
  if (!afterVal || typeof afterVal !== "object") return false;

  const wasActive = Boolean(beforeVal && beforeVal.active === true);
  const isActive = afterVal.active === true;

  if (wasActive || !isActive) return false;

  const assignedPanicId =
    typeof afterVal.assigned_panic_id === "string"
      ? afterVal.assigned_panic_id.trim()
      : "";

  if (assignedPanicId !== "") {
    return false;
  }

  return true;
}

/**
 * Builds normalized Incident from panicChannels/{zone}/{deviceKey}.
 * Strictly uses registered device latitude/longitude (not temporary panic_latitude/longitude).
 */
function buildHardwareIncident(zone, deviceKey, deviceData, now = Date.now()) {
  const data = deviceData && typeof deviceData === "object" ? deviceData : {};
  const timestamp = normalizeTimestamp(data.last_update, now);
  const resolvedZone =
    typeof zone === "string" && zone.trim() !== ""
      ? zone.trim()
      : typeof data.zona === "string" && data.zona.trim() !== ""
        ? data.zona.trim()
        : "UNKNOWN";
  const resolvedDeviceId =
    (typeof data.device === "string" && data.device.trim() !== ""
      ? data.device.trim()
      : String(deviceKey || "UNKNOWN"));

  const incidentId = `hw_${sanitizeRtdbKey(resolvedZone)}_${sanitizeRtdbKey(
    deviceKey || resolvedDeviceId
  )}_${timestamp}`;

  return {
    incident_id: incidentId,
    event_source: "hardware",
    device_id: resolvedDeviceId,
    report_id: null,
    zone: resolvedZone,
    latitude: parseCoordinate(data.latitude),
    longitude: parseCoordinate(data.longitude),
    timestamp,
  };
}

/**
 * Builds normalized Incident from public_panics/{reportId}.
 */
function buildAppIncident(reportId, reportData, now = Date.now()) {
  const data = reportData && typeof reportData === "object" ? reportData : {};
  const safeReportId = sanitizeRtdbKey(reportId);
  const rawSource =
    typeof data.source === "string" ? data.source.toLowerCase().trim() : "";
  const eventSource = rawSource === "mobile" ? "mobile" : "web";

  const deviceId =
    normalizeOptionalDeviceId(data.assigned_device) ||
    normalizeOptionalDeviceId(data.device_id);
  const zone = normalizeOptionalDeviceId(data.assigned_zone);
  const timestamp = normalizeTimestamp(
    data.created_at ?? data.updated_at,
    now
  );

  return {
    incident_id: safeReportId,
    event_source: eventSource,
    device_id: deviceId,
    report_id: safeReportId,
    zone,
    latitude: parseCoordinate(data.latitude),
    longitude: parseCoordinate(data.longitude),
    timestamp,
  };
}

/**
 * Executes CCTV matching pipeline for a normalized Incident and produces the exact
 * Backend Output Data Contract payload for incident_cctv_matches/{incident_id}.
 */
async function processIncident(
  incident,
  { cctvProvider, searchRadius, maxResults, now = Date.now } = {}
) {
  const getNow = typeof now === "function" ? now : () => Number(now);
  const radiusM = resolveSearchRadius(searchRadius);
  const limit = resolveMaxResults(maxResults);

  const basePayload = {
    incident_id: incident.incident_id,
    event_source: incident.event_source,
    device_id: incident.device_id ?? null,
    report_id: incident.report_id ?? null,
    latitude: incident.latitude ?? null,
    longitude: incident.longitude ?? null,
    timestamp: incident.timestamp,
    matched_at: getNow(),
    search_radius: radiusM,
  };

  if (!isValidCoordinates(incident.latitude, incident.longitude)) {
    return {
      ...basePayload,
      latitude: null,
      longitude: null,
      cctv_status: CCTV_STATUS.INVALID_LOCATION,
      matched_count: 0,
      matched_cctv: [],
      error_message:
        "Koordinat latitude/longitude kejadian tidak tersedia atau tidak valid.",
    };
  }

  let cctvList;
  try {
    if (!cctvProvider || typeof cctvProvider.getCctvList !== "function") {
      throw new Error("CCTV provider tidak tersedia.");
    }
    cctvList = await cctvProvider.getCctvList();
  } catch {
    return {
      ...basePayload,
      matched_at: getNow(),
      cctv_status: CCTV_STATUS.ERROR,
      matched_count: 0,
      matched_cctv: [],
      error_message: "Gagal mengambil metadata CCTV dari sumber data.",
    };
  }

  const matchedCctv = findNearestCctvs({
    latitude: incident.latitude,
    longitude: incident.longitude,
    cctvList,
    searchRadius: radiusM,
    maxResults: limit,
  });

  return {
    ...basePayload,
    matched_at: getNow(),
    cctv_status:
      matchedCctv.length > 0 ? CCTV_STATUS.MATCHED : CCTV_STATUS.NO_MATCH,
    matched_count: matchedCctv.length,
    matched_cctv: matchedCctv,
    error_message: null,
  };
}

module.exports = {
  CCTV_STATUS,
  shouldProcessChannelUpdate,
  buildHardwareIncident,
  buildAppIncident,
  processIncident,
};
