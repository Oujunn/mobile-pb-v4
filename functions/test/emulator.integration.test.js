"use strict";

/**
 * End-to-End Integration Tests against Firebase Local Emulator Suite (RTDB + Functions).
 * Run via: npm run test:emulator
 */

const { describe, it, before } = require("node:test");
const assert = require("node:assert/strict");
const { seed, BASE_URL, NAMESPACE } = require("../scripts/seed-emulator");

function rtdbUrl(nodePath) {
  return `${BASE_URL}/${nodePath}.json?ns=${encodeURIComponent(NAMESPACE)}`;
}

async function rtdbGet(nodePath) {
  const res = await fetch(rtdbUrl(nodePath));
  assert.equal(res.ok, true, `GET ${nodePath} failed with ${res.status}`);
  return res.json();
}

async function rtdbPut(nodePath, payload) {
  const res = await fetch(rtdbUrl(nodePath), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(res.ok, true, `PUT ${nodePath} failed with ${res.status}`);
  return res.json();
}

async function rtdbPatch(nodePath, payload) {
  const res = await fetch(rtdbUrl(nodePath), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(res.ok, true, `PATCH ${nodePath} failed with ${res.status}`);
  return res.json();
}

async function waitForMatch(incidentId, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await rtdbGet(`incident_cctv_matches/${incidentId}`);
    if (val !== null) return val;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timeout waiting for incident_cctv_matches/${incidentId}`);
}

describe("Firebase Local Emulator E2E — CCTV Matching Triggers", () => {
  before(async () => {
    // Reset test nodes in local emulator before suite
    await rtdbPut("incident_cctv_matches", null);
    await rtdbPut("public_panics", null);
    await seed();
  });

  it("Scenario 1: Hardware PB_prototyp press triggers 'matched' with 3 online CCTVs (CCTV004 excluded)", async () => {
    const ts = 1798601000000;
    await rtdbPatch("panicChannels/TESTER/PB_prototyp", {
      active: true,
      assigned_panic_id: "",
      last_update: ts,
    });

    const incidentId = `hw_TESTER_PB_prototyp_${ts}`;
    const result = await waitForMatch(incidentId);

    assert.equal(result.incident_id, incidentId);
    assert.equal(result.event_source, "hardware");
    assert.equal(result.device_id, "PB_prototyp");
    assert.equal(result.cctv_status, "matched");
    assert.equal(result.search_radius, 500);
    assert.equal(result.matched_count, 3);
    assert.equal(Array.isArray(result.matched_cctv), true);
    assert.deepEqual(
      result.matched_cctv.map((c) => c.cctv_id),
      ["CCTV001", "CCTV002", "CCTV003"]
    );
    assert.equal(result.matched_cctv[0].distance_m, 140.74);

    // Reset PB_prototyp back to standby
    await rtdbPatch("panicChannels/TESTER/PB_prototyp", {
      active: false,
      assigned_panic_id: "",
      last_update: ts + 15000,
    });
  });

  it("Scenario 2: Mobile dual-write (public_panics + panicChannels with assigned_panic_id) creates ONLY 1 match", async () => {
    const reportId = "-OKxEmuMobile001";
    const ts = 1798601100000;

    // 1. Mobile writes to public_panics/{reportId}
    await rtdbPut(`public_panics/${reportId}`, {
      user_id: "test_user_non_personal",
      latitude: -7.82482330026254,
      longitude: 110.36790018286935,
      address: "Area Pengujian Kantor",
      status: "active",
      assigned_device: "PB_prototyp",
      assigned_zone: "TESTER",
      source: "mobile",
      created_at: ts,
      updated_at: ts,
    });

    // 2. Mobile activates panicChannels with assigned_panic_id = reportId
    await rtdbPatch("panicChannels/TESTER/PB_prototyp", {
      active: true,
      assigned_panic_id: reportId,
      panic_latitude: -7.82482330026254,
      panic_longitude: 110.36790018286935,
      last_update: ts + 50,
    });

    const result = await waitForMatch(reportId);
    assert.equal(result.event_source, "mobile");
    assert.equal(result.report_id, reportId);
    assert.equal(result.cctv_status, "matched");
    assert.equal(result.matched_count, 3);
    assert.equal(result.matched_cctv[0].distance_m, 128.06);

    // Give Functions Emulator time to ensure no duplicate hardware record was created
    await new Promise((r) => setTimeout(r, 1500));
    const duplicateHw = await rtdbGet(`incident_cctv_matches/hw_TESTER_PB_prototyp_${ts + 50}`);
    assert.equal(duplicateHw, null, "Hardware trigger must skip when assigned_panic_id is set");
  });

  it("Scenario 3: Web panic far from CCTV coverage produces 'no_match'", async () => {
    const reportId = "-OKxEmuWebNoMatch001";
    const ts = 1798601200000;

    await rtdbPut(`public_panics/${reportId}`, {
      user_id: "test_user_non_personal",
      latitude: -7.79558,
      longitude: 110.36949,
      address: "Lokasi Luar Radius",
      status: "active",
      assigned_device: "PB001",
      assigned_zone: "TESTER",
      created_at: ts,
      updated_at: ts,
    });

    const result = await waitForMatch(reportId);
    assert.equal(result.event_source, "web");
    assert.equal(result.cctv_status, "no_match");
    assert.equal(result.matched_count, 0);
  });

  it("Scenario 4: Hardware PB001 without registered coordinates produces 'invalid_location'", async () => {
    const ts = 1798601300000;
    await rtdbPatch("panicChannels/TESTER/PB001", {
      active: true,
      assigned_panic_id: "",
      last_update: ts,
    });

    const incidentId = `hw_TESTER_PB001_${ts}`;
    const result = await waitForMatch(incidentId);

    assert.equal(result.incident_id, incidentId);
    assert.equal(result.event_source, "hardware");
    assert.equal(result.device_id, "PB001");
    assert.equal(result.cctv_status, "invalid_location");
    assert.equal(result.matched_count, 0);
    assert.ok(result.error_message);
  });
});
