"use strict";

const DEFAULT_SEARCH_RADIUS_M = 500;
const MIN_SEARCH_RADIUS_M = 100;
const MAX_SEARCH_RADIUS_M = 5000;
const DEFAULT_MAX_MATCHED_CCTV = 5;

function parseCoordinate(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function isValidCoordinates(latitude, longitude) {
  const lat = parseCoordinate(latitude);
  const lng = parseCoordinate(longitude);

  if (lat === null || lng === null) return false;
  if (lat < -90 || lat > 90) return false;
  if (lng < -180 || lng > 180) return false;
  // Reject null-island (0, 0) often emitted by uninitialized GPS readers
  if (lat === 0 && lng === 0) return false;

  return true;
}

function normalizeTimestamp(raw, fallbackMs = Date.now()) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw < 1e11 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        return num < 1e11 ? Math.round(num * 1000) : Math.round(num);
      }
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return Math.round(fallbackMs);
}

function sanitizeRtdbKey(raw) {
  const str = String(raw ?? "").trim();
  const sanitized = str.replace(/[.$#[\]/\s]+/g, "_").replace(/^_+|_+$/g, "");
  return sanitized || "unknown";
}

const ALLOWED_STREAM_PROTOCOLS = new Set([
  "http:",
  "https:",
  "rtmp:",
  "rtmps:",
  "rtsp:",
]);

function isValidHttpUrl(value) {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidStreamUrl(value) {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    const parsed = new URL(value.trim());
    return ALLOWED_STREAM_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

function normalizeProtocol(rawProtocol, streamUrl = null) {
  if (typeof rawProtocol === "string" && rawProtocol.trim() !== "") {
    return rawProtocol.trim().toUpperCase();
  }
  if (typeof streamUrl === "string" && streamUrl.trim() !== "") {
    try {
      const parsed = new URL(streamUrl.trim());
      if (parsed.pathname.toLowerCase().endsWith(".m3u8")) return "HLS";
      return parsed.protocol.replace(/:$/, "").toUpperCase();
    } catch {
      return null;
    }
  }
  return null;
}

function resolveSearchRadius(rawRadius) {
  const parsed = Number(rawRadius);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_SEARCH_RADIUS_M;
  }
  return Math.min(Math.max(parsed, MIN_SEARCH_RADIUS_M), MAX_SEARCH_RADIUS_M);
}

function resolveMaxResults(rawMax) {
  const parsed = Number(rawMax);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_MAX_MATCHED_CCTV;
  }
  return Math.floor(parsed);
}

module.exports = {
  DEFAULT_SEARCH_RADIUS_M,
  MIN_SEARCH_RADIUS_M,
  MAX_SEARCH_RADIUS_M,
  DEFAULT_MAX_MATCHED_CCTV,
  parseCoordinate,
  isValidCoordinates,
  normalizeTimestamp,
  sanitizeRtdbKey,
  isValidHttpUrl,
  isValidStreamUrl,
  normalizeProtocol,
  resolveSearchRadius,
  resolveMaxResults,
};
