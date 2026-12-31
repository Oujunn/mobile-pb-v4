"use strict";

/**
 * End-to-End Latency Benchmark on Firebase Local Emulator Suite (RTDB + Functions).
 * Measures round-trip trigger-to-output latency across 10 mixed incidents (min, p50, p95, max, avg).
 * Run via: npm run test:latency
 */

const { describe, it, before } = require("node:test");
const assert = require("node:assert/strict");
const { seed, BASE_URL, NAMESPACE } = require("../scripts/seed-emulator");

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

async function waitForMatch(incidentId, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await rtdbGet(`incident_cctv_matches/${incidentId}`);
    if (val !== null) return { val, elapsedMs: Date.now() - start };
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timeout waiting for ${incidentId}`);
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

describe("Firebase Emulator E2E Latency Benchmark (10 Mixed Incidents)", () => {
  before(async () => {
    await rtdbPut("incident_cctv_matches", null);
    await rtdbPut("public_panics", null);
    await seed();
  });

  it("completes 10 sequential incidents with 100% success and reports p50/p95 latency", async () => {
    const latencies = [];
    const totalRuns = 10;

    for (let i = 1; i <= totalRuns; i += 1) {
      const reportId = `-BENCH_INCIDENT_${String(i).padStart(2, "0")}`;
      const isNoMatch = i % 3 === 0;
      const t0 = Date.now();

      await rtdbPut(`public_panics/${reportId}`, {
        user_id: "bench_non_personal",
        latitude: isNoMatch ? -7.79558 : -7.82482330026254,
        longitude: isNoMatch ? 110.36949 : 110.36790018286935,
        status: "active",
        assigned_device: "PB_prototyp",
        source: i % 2 === 0 ? "mobile" : "web",
        created_at: t0,
      });

      const { val, elapsedMs } = await waitForMatch(reportId);
      const expectedStatus = isNoMatch ? "no_match" : "matched";
      assert.equal(val.cctv_status, expectedStatus);
      latencies.push(elapsedMs);
    }

    const sorted = [...latencies].sort((a, b) => a - b);
    const avg = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
    const stats = {
      runs: totalRuns,
      min_ms: sorted[0],
      p50_ms: percentile(sorted, 50),
      p95_ms: percentile(sorted, 95),
      max_ms: sorted[sorted.length - 1],
      avg_ms: avg,
    };

    console.log("EMULATOR_LATENCY_STATS:", JSON.stringify(stats));
    assert.ok(stats.p95_ms < 5000, `Expected p95 < 5000ms, got ${stats.p95_ms}ms`);
  });
});
