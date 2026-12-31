"use strict";

/**
 * Automated Data Contract Verification Suite
 * Ensures every backend output strictly conforms to docs/cctv-data-contract.md
 * so Frontend & GIS (Anggota 3) can rely on exact field types, enums, and ordering.
 */

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { createCctvProvider } = require("../src/services/cctvProvider");
const {
  buildHardwareIncident,
  buildAppIncident,
  processIncident,
} = require("../src/core/incidentProcessor");

const VALID_EVENT_SOURCES = new Set(["hardware", "mobile", "web"]);
const VALID_CCTV_STATUSES = new Set([
  "matched",
  "no_match",
  "invalid_location",
  "error",
]);
const FORBIDDEN_RTDB_KEY_CHARS = /[.$#[\]/]/;
const PII_KEYS = ["name", "username", "phone", "email", "password"];

function assertOutputMatchesContract(output) {
  assert.equal(typeof output.incident_id, "string");
  assert.ok(output.incident_id.length > 0);
  assert.equal(FORBIDDEN_RTDB_KEY_CHARS.test(output.incident_id), false);

  assert.equal(VALID_EVENT_SOURCES.has(output.event_source), true);
  assert.equal(VALID_CCTV_STATUSES.has(output.cctv_status), true);

  assert.equal(typeof output.timestamp, "number");
  assert.ok(output.timestamp >= 1e12, "timestamp must be 13-digit Unix ms");
  assert.equal(typeof output.matched_at, "number");
  assert.ok(output.matched_at >= 1e12, "matched_at must be 13-digit Unix ms");

  assert.equal(typeof output.search_radius, "number");
  assert.ok(output.search_radius >= 100 && output.search_radius <= 5000);

  assert.equal(typeof output.matched_count, "number");
  assert.equal(Array.isArray(output.matched_cctv), true);
  assert.equal(output.matched_count, output.matched_cctv.length);

  // Zero user PII allowed in root output
  for (const key of PII_KEYS) {
    assert.equal(Object.prototype.hasOwnProperty.call(output, key), false);
  }

  if (output.event_source === "hardware") {
    assert.equal(typeof output.device_id, "string");
    assert.equal(output.report_id, null);
  } else {
    assert.equal(typeof output.report_id, "string");
    assert.equal(output.incident_id, output.report_id);
  }

  if (output.cctv_status === "matched") {
    assert.ok(output.matched_count >= 1 && output.matched_count <= 5);
    assert.equal(typeof output.latitude, "number");
    assert.equal(typeof output.longitude, "number");
    assert.equal(output.error_message, null);

    let prevDist = -1;
    for (const cam of output.matched_cctv) {
      assert.equal(typeof cam.cctv_id, "string");
      assert.equal(typeof cam.name, "string");
      assert.equal(typeof cam.latitude, "number");
      assert.equal(typeof cam.longitude, "number");
      assert.equal(typeof cam.distance_m, "number");
      assert.ok(cam.distance_m >= 0 && cam.distance_m <= output.search_radius);
      assert.ok(cam.distance_m >= prevDist, "matched_cctv must be sorted ascending by distance_m");
      prevDist = cam.distance_m;
      assert.equal(typeof cam.is_dummy, "boolean");
    }
  } else if (output.cctv_status === "no_match") {
    assert.equal(output.matched_count, 0);
    assert.equal(output.error_message, null);
  } else if (output.cctv_status === "invalid_location") {
    assert.equal(output.matched_count, 0);
    assert.equal(output.latitude, null);
    assert.equal(output.longitude, null);
    assert.equal(typeof output.error_message, "string");
  } else if (output.cctv_status === "error") {
    assert.equal(output.matched_count, 0);
    assert.equal(typeof output.error_message, "string");
  }
}

describe("Data Contract Compliance (docs/cctv-data-contract.md)", () => {
  const dummyProvider = createCctvProvider();

  it("conforms strictly for all 4 statuses across hardware, mobile, and web", async () => {
    const scenarios = [
      // 1. hardware matched
      processIncident(
        buildHardwareIncident("TESTER", "PB_prototyp", {
          device: "PB_prototyp",
          latitude: -7.82501502228707,
          longitude: 110.36797887323898,
          last_update: 1798601000000,
        }),
        { cctvProvider: dummyProvider }
      ),
      // 2. mobile matched (even if input contained user PII fields, output must strip them)
      processIncident(
        buildAppIncident("-OKxContractMobile01", {
          name: "Warga Uji",
          phone: "081200000000",
          email: "warga@example.com",
          latitude: -7.82482330026254,
          longitude: 110.36790018286935,
          created_at: 1798601100000,
          assigned_device: "PB_prototyp",
          source: "mobile",
        }),
        { cctvProvider: dummyProvider }
      ),
      // 3. web no_match
      processIncident(
        buildAppIncident("-OKxContractWeb02", {
          latitude: -7.79558,
          longitude: 110.36949,
          created_at: 1798601200000,
          assigned_device: "PB001",
        }),
        { cctvProvider: dummyProvider }
      ),
      // 4. hardware invalid_location
      processIncident(
        buildHardwareIncident("TESTER", "PB001", {
          device: "PB001",
          last_update: 1798601300000,
        }),
        { cctvProvider: dummyProvider }
      ),
      // 5. backend error
      processIncident(
        buildHardwareIncident("TESTER", "PB_prototyp", {
          device: "PB_prototyp",
          latitude: -7.82501502228707,
          longitude: 110.36797887323898,
          last_update: 1798601400000,
        }),
        {
          cctvProvider: createCctvProvider({
            loader: async () => {
              throw new Error("Simulated provider error");
            },
          }),
        }
      ),
    ];

    const outputs = await Promise.all(scenarios);
    assert.deepEqual(
      outputs.map((o) => o.cctv_status),
      ["matched", "matched", "no_match", "invalid_location", "error"]
    );
    for (const out of outputs) {
      assertOutputMatchesContract(out);
    }
  });
});
