"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const {
  parseCoordinate,
  isValidCoordinates,
  isValidStreamUrl,
  normalizeProtocol,
} = require("../core/validators");

const DEFAULT_DATASET_PATH = path.resolve(
  __dirname,
  "../../data/cctv-dummy.json"
);

const REAL_LOCAL_DATASET_PATH = path.resolve(
  __dirname,
  "../../data/cctv-real.local.json"
);

const VALID_STATUSES = new Set(["online", "offline", "unknown"]);
const CCTV_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function rewriteStreamForBrowser(cctvId, protocol, streamUrl, { hlsBaseUrl, webrtcBaseUrl } = {}) {
  const slug = String(cctvId || "").toLowerCase().trim();
  const isRtmpOrRtsp =
    protocol === "RTMP" ||
    protocol === "RTMPS" ||
    protocol === "RTSP" ||
    (typeof streamUrl === "string" && /^rtmps?:|^rtsp:/i.test(streamUrl));

  let resolvedProtocol = protocol;
  let resolvedStreamUrl = streamUrl;
  let resolvedWebrtcUrl = null;

  if (isRtmpOrRtsp && slug) {
    if (typeof hlsBaseUrl === "string" && hlsBaseUrl.trim() !== "") {
      const cleanHls = hlsBaseUrl.trim().replace(/\/+$/, "");
      resolvedProtocol = "HLS";
      resolvedStreamUrl = `${cleanHls}/${slug}/index.m3u8`;
    }
    if (typeof webrtcBaseUrl === "string" && webrtcBaseUrl.trim() !== "") {
      const cleanWebrtc = webrtcBaseUrl.trim().replace(/\/+$/, "");
      resolvedWebrtcUrl = `${cleanWebrtc}/${slug}/`;
    }
  }

  return {
    protocol: resolvedProtocol,
    stream_url: resolvedStreamUrl,
    webrtc_url: resolvedWebrtcUrl,
  };
}

/**
 * Normalizes a single CCTV record according to CCTV Input Data Contract.
 * Returns null when the record fails required field validation (fail-soft).
 */
function normalizeCctvRecord(raw, proxyOptions = {}) {
  if (!raw || typeof raw !== "object") return null;

  const cctvId = typeof raw.cctv_id === "string" ? raw.cctv_id.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const latitude = parseCoordinate(raw.latitude);
  const longitude = parseCoordinate(raw.longitude);

  if (!cctvId || !CCTV_ID_PATTERN.test(cctvId)) return null;
  if (!name || name.length > 150) return null;
  if (!isValidCoordinates(latitude, longitude)) return null;
  if (typeof raw.is_dummy !== "boolean") return null;

  const rawStatus =
    typeof raw.status === "string" ? raw.status.toLowerCase().trim() : "";
  const status = VALID_STATUSES.has(rawStatus) ? rawStatus : "unknown";

  const location =
    typeof raw.location === "string" && raw.location.trim() !== ""
      ? raw.location.trim()
      : "-";

  const source =
    typeof raw.source === "string" && raw.source.trim() !== ""
      ? raw.source.toLowerCase().trim()
      : "unknown";

  const rawStreamUrl = isValidStreamUrl(raw.stream_url)
    ? raw.stream_url.trim()
    : null;

  const rawProtocol = normalizeProtocol(raw.protocol, rawStreamUrl);
  const playback = rewriteStreamForBrowser(
    cctvId,
    rawProtocol,
    rawStreamUrl,
    proxyOptions
  );

  return {
    cctv_id: cctvId,
    name,
    latitude,
    longitude,
    location,
    status,
    source,
    is_dummy: raw.is_dummy,
    protocol: playback.protocol,
    stream_url: playback.stream_url,
    webrtc_url: playback.webrtc_url,
  };
}

/**
 * Extracts and normalizes CCTV entries from either:
 * - { reference: {...}, cctv: [...] } (existing dummy dataset format; reference is ignored)
 * - [...] (plain array)
 * - { CCTV001: {...}, ... } (map keyed by cctv_id)
 */
function normalizeCctvPayload(payload, proxyOptions = {}) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Format payload katalog CCTV tidak valid.");
  }

  let rawEntries;
  if (Array.isArray(payload)) {
    rawEntries = payload;
  } else if (Array.isArray(payload.cctv)) {
    rawEntries = payload.cctv;
  } else if (payload.cctv && typeof payload.cctv === "object") {
    rawEntries = Object.values(payload.cctv);
  } else {
    throw new Error("Properti array 'cctv' tidak ditemukan pada sumber data.");
  }

  const seenIds = new Set();
  const normalized = [];

  for (const entry of rawEntries) {
    const item = normalizeCctvRecord(entry, proxyOptions);
    if (!item) continue;
    if (seenIds.has(item.cctv_id)) continue;
    seenIds.add(item.cctv_id);
    normalized.push(item);
  }

  return normalized;
}

function resolveDatasetPath({ datasetPath, mode } = {}) {
  if (typeof datasetPath === "string" && datasetPath.trim() !== "") {
    return path.resolve(datasetPath.trim());
  }
  const normalizedMode = String(mode || "dummy").toLowerCase().trim();
  if (normalizedMode === "real_local" || normalizedMode === "real") {
    return REAL_LOCAL_DATASET_PATH;
  }
  return DEFAULT_DATASET_PATH;
}

/**
 * Creates a CCTV provider adaptor.
 * Default loader reads functions/data/cctv-dummy.json without modifying it.
 * Set mode="real_local" (or env CCTV_SOURCE_MODE=real_local) to read git-ignored
 * functions/data/cctv-real.local.json, or inject a custom loader for future APIs.
 */
function createCctvProvider({
  datasetPath,
  mode,
  loader,
  hlsBaseUrl,
  webrtcBaseUrl,
} = {}) {
  const resolvedPath = resolveDatasetPath({ datasetPath, mode });
  const proxyOptions = { hlsBaseUrl, webrtcBaseUrl };
  const loadRawPayload =
    typeof loader === "function"
      ? loader
      : async () => {
          const content = await fs.readFile(resolvedPath, "utf8");
          return JSON.parse(content);
        };

  return {
    datasetPath: resolvedPath,
    async getCctvList() {
      const payload = await loadRawPayload();
      return normalizeCctvPayload(payload, proxyOptions);
    },
  };
}

module.exports = {
  DEFAULT_DATASET_PATH,
  REAL_LOCAL_DATASET_PATH,
  resolveDatasetPath,
  rewriteStreamForBrowser,
  normalizeCctvRecord,
  normalizeCctvPayload,
  createCctvProvider,
};
