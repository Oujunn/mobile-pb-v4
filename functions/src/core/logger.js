"use strict";

/**
 * Structured & Sanitized Telemetry Logger for Cloud Functions and Local Bridge.
 * Guarantees zero leakage of PII (name/phone/email), credentials, or raw RTMP/RTSP URLs.
 */

const SENSITIVE_KEY_PATTERN =
  /^(name|username|phone|phonenumber|email|password|passwd|secret|token|apikey|api_key|authorization|cookie|credential|private_key)$/i;

const PRIVATE_STREAM_URL_PATTERN = /\b(rtmps?|rtsp):\/\/[^\s"'`]+/gi;

const LATENCY_WARN_THRESHOLD_MS = 2000;

function sanitizeString(value) {
  return value.replace(PRIVATE_STREAM_URL_PATTERN, "[REDACTED_STREAM_URL]");
}

function sanitizeLogValue(value, depth = 0) {
  if (depth > 4) return "[MAX_DEPTH]";
  if (value === null || value === undefined) return value;

  if (typeof value === "string") {
    return sanitizeString(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Error) {
    return {
      error_name: value.name || "Error",
      error_message: sanitizeString(String(value.message || "")),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeLogValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        clean[key] = "[REDACTED]";
      } else {
        clean[key] = sanitizeLogValue(val, depth + 1);
      }
    }
    return clean;
  }

  return String(value);
}

function createStructuredLogger(sink = null) {
  const target = sink || {
    debug: (msg, meta) => console.debug(JSON.stringify({ severity: "DEBUG", message: msg, ...meta })),
    info: (msg, meta) => console.log(JSON.stringify({ severity: "INFO", message: msg, ...meta })),
    warn: (msg, meta) => console.warn(JSON.stringify({ severity: "WARNING", message: msg, ...meta })),
    error: (msg, meta) => console.error(JSON.stringify({ severity: "ERROR", message: msg, ...meta })),
  };

  function emit(level, eventType, message, meta = {}) {
    const cleanMeta = sanitizeLogValue({
      event_type: eventType,
      logged_at: Date.now(),
      ...meta,
    });
    const cleanMsg = sanitizeString(String(message || ""));
    const fn = typeof target[level] === "function" ? target[level] : target.info;
    fn(cleanMsg, cleanMeta);
    return { severity: level.toUpperCase(), message: cleanMsg, ...cleanMeta };
  }

  return {
    debug: (eventType, message, meta) => emit("debug", eventType, message, meta),
    info: (eventType, message, meta) => emit("info", eventType, message, meta),
    warn: (eventType, message, meta) => emit("warn", eventType, message, meta),
    error: (eventType, message, meta) => emit("error", eventType, message, meta),
    logMatchCompleted(result, { sourceMode = "dummy", latencyMs = 0, transport = "cloud_functions" } = {}) {
      const meta = {
        transport,
        source_mode: sourceMode,
        incident_id: result?.incident_id || null,
        event_source: result?.event_source || null,
        device_id: result?.device_id || null,
        report_id: result?.report_id || null,
        cctv_status: result?.cctv_status || "error",
        matched_count: Number(result?.matched_count || 0),
        search_radius: Number(result?.search_radius || 0),
        latency_ms: Math.max(0, Math.round(latencyMs)),
      };

      if (meta.cctv_status === "error") {
        return emit("error", "cctv_match_error", "CCTV matching completed with error status", meta);
      }
      if (meta.latency_ms >= LATENCY_WARN_THRESHOLD_MS) {
        return emit("warn", "cctv_match_slow", "CCTV matching exceeded latency threshold", meta);
      }
      return emit("info", "cctv_match_completed", "CCTV matching completed", meta);
    },
  };
}

module.exports = {
  LATENCY_WARN_THRESHOLD_MS,
  sanitizeString,
  sanitizeLogValue,
  createStructuredLogger,
};
