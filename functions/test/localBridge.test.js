"use strict";

/**
 * E2E Integration Test for Spark Plan Local Bridge (scripts/local-bridge.js)
 * Runs against RTDB Emulator ONLY (no Cloud Functions Emulator) to prove that
 * Spark Plan execution produces 100% identical outputs & deduplication.
 * Run via: npm run test:bridge
 */

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { seed, BASE_URL, NAMESPACE } = require("../scripts/seed-emulator");
const {
  createBridgeConfig,
  createBridgeRunner,
} = require("../scripts/local-bridge");
const { createStructuredLogger } = require("../src/core/logger");

function rtdbUrl(nodePath) {
  return `${BASE_URL}/${nodePath}.json?ns=${encodeURIComponent(NAMESPACE)}`;
}

async function rtdbGet(nodePath) {
  const res = await fetch(rtdbUrl(nodePath));
  assert.equal(res.ok, true);
  return res.json();
}

async function rtdbPut(nodePath, payload) {
  const res = await fetch(rtdbUrl(nodePath), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(res.ok, true);
  return res.json();
}

async function rtdbPatch(nodePath, payload) {
  const res = await fetch(rtdbUrl(nodePath), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(res.ok, true);
  return res.json();
}

describe("Spark Plan Local Bridge E2E (RTDB Emulator Only)", () => {
  let runner;

  before(async () => {
    await rtdbPut("incident_cctv_matches", null);
    await rtdbPut("public_panics", null);
    await seed();

    const silentSink = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
    runner = createBridgeRunner({
      config: createBridgeConfig({}),
      logger: createStructuredLogger(silentSink),
    });
    await runner.initSnapshot();
  });

  after(() => {
    if (runner) runner.stop();
  });

  it("matches PB_prototyp hardware press identically to Cloud Functions", async () => {
    const ts = 1798610000000;
    await rtdbPatch("panicChannels/TESTER/PB_prototyp", {
      active: true,
      assigned_panic_id: "",
      last_update: ts,
    });

    await runner.pollOnce();

    const id = `hw_TESTER_PB_prototyp_${ts}`;
    const result = await rtdbGet(`incident_cctv_matches/${id}`);
    assert.ok(result);
    assert.equal(result.event_source, "hardware");
    assert.equal(result.cctv_status, "matched");
    assert.equal(result.matched_count, 3);
    assert.deepEqual(
      result.matched_cctv.map((c) => c.cctv_id),
      ["CCTV001", "CCTV002", "CCTV003"]
    );

    await rtdbPatch("panicChannels/TESTER/PB_prototyp", {
      active: false,
      assigned_panic_id: "",
      last_update: ts + 15000,
    });
    await runner.pollOnce();
  });

  it("deduplicates mobile dual-write and handles web no_match + PB001 invalid_location", async () => {
    const reportId = "-OKxBridgeMob001";
    const noMatchId = "-OKxBridgeWeb002";
    const ts = 1798610100000;

    await rtdbPut(`public_panics/${reportId}`, {
      user_id: "test_non_personal",
      latitude: -7.82482330026254,
      longitude: 110.36790018286935,
      status: "active",
      assigned_device: "PB_prototyp",
      source: "mobile",
      created_at: ts,
    });
    await rtdbPatch("panicChannels/TESTER/PB_prototyp", {
      active: true,
      assigned_panic_id: reportId,
      last_update: ts + 50,
    });
    await rtdbPut(`public_panics/${noMatchId}`, {
      user_id: "test_non_personal",
      latitude: -7.79558,
      longitude: 110.36949,
      status: "active",
      assigned_device: "PB001",
      created_at: ts + 100,
    });
    await rtdbPatch("panicChannels/TESTER/PB001", {
      active: true,
      assigned_panic_id: "",
      last_update: ts + 200,
    });

    await runner.pollOnce();

    const mobRes = await rtdbGet(`incident_cctv_matches/${reportId}`);
    assert.equal(mobRes.event_source, "mobile");
    assert.equal(mobRes.cctv_status, "matched");
    assert.equal(mobRes.matched_count, 3);

    const dupHw = await rtdbGet(`incident_cctv_matches/hw_TESTER_PB_prototyp_${ts + 50}`);
    assert.equal(dupHw, null, "Must skip hardware write when assigned_panic_id is set");

    const webRes = await rtdbGet(`incident_cctv_matches/${noMatchId}`);
    assert.equal(webRes.event_source, "web");
    assert.equal(webRes.cctv_status, "no_match");

    const invRes = await rtdbGet(`incident_cctv_matches/hw_TESTER_PB001_${ts + 200}`);
    assert.equal(invRes.event_source, "hardware");
    assert.equal(invRes.cctv_status, "invalid_location");
  });
});
