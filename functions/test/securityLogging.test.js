"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  LATENCY_WARN_THRESHOLD_MS,
  sanitizeLogValue,
  createStructuredLogger,
} = require("../src/core/logger");
const {
  createBridgeConfig,
  buildRtdbUrl,
  createBridgeRunner,
} = require("../scripts/local-bridge");
const { createCctvProvider } = require("../src/services/cctvProvider");

describe("Security & Sanitized Structured Logger", () => {
  it("redacts PII fields, credentials, and raw RTMP/RTSP URLs from logs", () => {
    const cleaned = sanitizeLogValue({
      incident_id: "hw_TESTER_PB_prototyp_1798600000000",
      name: "Budi Santoso",
      phone: "081234567890",
      email: "budi@example.com",
      password: "SecretPassword123",
      apiKey: "AIzaSyFakeKey123",
      note: "Failed reading rtmp://10.0.0.5:1935/live/cam1.stream",
      nested: {
        token: "jwt-secret",
        err: new Error("rtsp://10.0.0.6:554/stream timeout"),
      },
    });

    assert.equal(cleaned.incident_id, "hw_TESTER_PB_prototyp_1798600000000");
    assert.equal(cleaned.name, "[REDACTED]");
    assert.equal(cleaned.phone, "[REDACTED]");
    assert.equal(cleaned.email, "[REDACTED]");
    assert.equal(cleaned.password, "[REDACTED]");
    assert.equal(cleaned.apiKey, "[REDACTED]");
    assert.equal(cleaned.note, "Failed reading [REDACTED_STREAM_URL]");
    assert.equal(cleaned.nested.token, "[REDACTED]");
    assert.equal(
      cleaned.nested.err.error_message,
      "[REDACTED_STREAM_URL] timeout"
    );
  });

  it("emits INFO, WARNING (slow latency), and ERROR based on match outcome", () => {
    const captured = [];
    const sink = {
      debug: (msg, meta) => captured.push({ level: "debug", msg, meta }),
      info: (msg, meta) => captured.push({ level: "info", msg, meta }),
      warn: (msg, meta) => captured.push({ level: "warn", msg, meta }),
      error: (msg, meta) => captured.push({ level: "error", msg, meta }),
    };
    const log = createStructuredLogger(sink);

    log.logMatchCompleted(
      { incident_id: "id1", event_source: "hardware", cctv_status: "matched", matched_count: 3, search_radius: 500 },
      { sourceMode: "dummy", latencyMs: 120 }
    );
    log.logMatchCompleted(
      { incident_id: "id2", event_source: "mobile", cctv_status: "matched", matched_count: 1, search_radius: 500 },
      { sourceMode: "dummy", latencyMs: LATENCY_WARN_THRESHOLD_MS + 100 }
    );
    log.logMatchCompleted(
      { incident_id: "id3", event_source: "web", cctv_status: "error", matched_count: 0, search_radius: 500 },
      { sourceMode: "dummy", latencyMs: 50 }
    );

    assert.equal(captured[0].level, "info");
    assert.equal(captured[0].meta.event_type, "cctv_match_completed");
    assert.equal(captured[1].level, "warn");
    assert.equal(captured[1].meta.event_type, "cctv_match_slow");
    assert.equal(captured[2].level, "error");
    assert.equal(captured[2].meta.event_type, "cctv_match_error");
  });
});

describe("Proposed Firebase Security Rules (database.rules.proposed.json)", () => {
  it("contains valid JSON, preserves existing nodes, and enforces incident_cctv_matches schema", () => {
    const rulesPath = path.resolve(__dirname, "../../database.rules.proposed.json");
    const parsed = JSON.parse(fs.readFileSync(rulesPath, "utf8"));

    assert.ok(parsed.rules.panicChannels);
    assert.ok(parsed.rules.public_panics);
    assert.ok(parsed.rules.users);

    const matchesRule = parsed.rules.incident_cctv_matches;
    assert.equal(matchesRule[".read"], true);
    assert.equal(matchesRule[".write"], false);
    assert.deepEqual(matchesRule[".indexOn"], [
      "timestamp",
      "device_id",
      "event_source",
      "cctv_status",
    ]);
    assert.ok(
      matchesRule.$incident_id[".validate"].includes("matched") &&
        matchesRule.$incident_id[".validate"].includes("invalid_location")
    );
    assert.ok(matchesRule.$incident_id.matched_cctv.$idx[".validate"]);
  });
});

describe("Spark Plan Local Bridge Safety & Resilience", () => {
  it("refuses non-local RTDB host unless BRIDGE_ALLOW_LIVE_RTDB=true", () => {
    const unsafeCfg = createBridgeConfig({
      FIREBASE_DATABASE_EMULATOR_HOST: "evil-remote.example.com:9000",
      BRIDGE_ALLOW_LIVE_RTDB: "false",
    });
    assert.throws(() => buildRtdbUrl("panicChannels", unsafeCfg), /Refusing non-local/);

    const safeEmuCfg = createBridgeConfig({});
    assert.equal(
      buildRtdbUrl("incident_cctv_matches/id1", safeEmuCfg),
      "http://127.0.0.1:9000/incident_cctv_matches/id1.json?ns=demo-panicbttn2-default-rtdb"
    );
  });

  it("ignores historical panics, deduplicates assigned_panic_id, and isolates per-event write failures", async () => {
    const state = {
      public_panics: {
        "-OLD_HIST_001": { latitude: -7.8248, longitude: 110.3679, created_at: 1700000000000 },
      },
      panicChannels: {
        TESTER: {
          PB_prototyp: {
            active: false,
            assigned_panic_id: "",
            device: "PB_prototyp",
            latitude: -7.82501502228707,
            longitude: 110.36797887323898,
            last_update: 1798600000000,
          },
        },
      },
    };

    const written = {};
    let failFirstPut = true;
    const rtdbClient = {
      async get(nodePath) {
        return JSON.parse(JSON.stringify(state[nodePath] || null));
      },
      async put(nodePath, payload) {
        if (failFirstPut) {
          failFirstPut = false;
          throw new Error("Simulated transient RTDB write error");
        }
        written[nodePath] = payload;
        return payload;
      },
    };

    const logs = [];
    const silentLogger = createStructuredLogger({
      debug: () => {},
      info: (m, meta) => logs.push({ level: "info", m, meta }),
      warn: (m, meta) => logs.push({ level: "warn", m, meta }),
      error: (m, meta) => logs.push({ level: "error", m, meta }),
    });

    const runner = createBridgeRunner({
      config: createBridgeConfig({}),
      cctvProvider: createCctvProvider(),
      rtdbClient,
      logger: silentLogger,
    });

    await runner.initSnapshot();

    // Add 2 new reports (first write will fail, second MUST still succeed!) + app-assigned channel update (must be skipped!)
    state.public_panics["-NEW_FAIL_001"] = {
      latitude: -7.82482330026254,
      longitude: 110.36790018286935,
      created_at: 1798602000000,
      source: "mobile",
    };
    state.public_panics["-NEW_OK_002"] = {
      latitude: -7.82482330026254,
      longitude: 110.36790018286935,
      created_at: 1798602001000,
      source: "web",
    };
    state.panicChannels.TESTER.PB_prototyp = {
      ...state.panicChannels.TESTER.PB_prototyp,
      active: true,
      assigned_panic_id: "-NEW_OK_002",
      last_update: 1798602001050,
    };

    await runner.pollOnce();

    assert.equal(written["incident_cctv_matches/-OLD_HIST_001"], undefined);
    assert.equal(written["incident_cctv_matches/-NEW_FAIL_001"], undefined);
    assert.equal(written["incident_cctv_matches/-NEW_OK_002"].cctv_status, "matched");
    assert.equal(written["incident_cctv_matches/-NEW_OK_002"].matched_count, 3);
    assert.equal(
      written["incident_cctv_matches/hw_TESTER_PB_prototyp_1798602001050"],
      undefined,
      "App-assigned channel activation must be skipped"
    );
    assert.equal(
      logs.some((l) => l.level === "error" && l.meta.error_code === "BRIDGE_EVENT_FAILED"),
      true
    );
  });
});
