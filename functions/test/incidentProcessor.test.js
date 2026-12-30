"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { createCctvProvider } = require("../src/services/cctvProvider");
const {
  CCTV_STATUS,
  shouldProcessChannelUpdate,
  buildHardwareIncident,
  buildAppIncident,
  processIncident,
} = require("../src/core/incidentProcessor");

describe("Deduplication Guard (shouldProcessChannelUpdate)", () => {
  it("accepts false -> true transition when assigned_panic_id is empty", () => {
    assert.equal(
      shouldProcessChannelUpdate(
        { active: false, assigned_panic_id: "" },
        { active: true, assigned_panic_id: "" }
      ),
      true
    );
    assert.equal(
      shouldProcessChannelUpdate(
        { active: false },
        { active: true }
      ),
      true
    );
  });

  it("skips when assigned_panic_id is present (app-originated panic)", () => {
    assert.equal(
      shouldProcessChannelUpdate(
        { active: false, assigned_panic_id: "" },
        { active: true, assigned_panic_id: "-OKxExampleReport001" }
      ),
      false
    );
  });

  it("skips non-activation updates (already active or turning off)", () => {
    assert.equal(
      shouldProcessChannelUpdate(
        { active: true, assigned_panic_id: "" },
        { active: true, assigned_panic_id: "" }
      ),
      false
    );
    assert.equal(
      shouldProcessChannelUpdate(
        { active: true, assigned_panic_id: "" },
        { active: false, assigned_panic_id: "" }
      ),
      false
    );
  });
});

describe("Incident Processor & Output Data Contract", () => {
  const provider = createCctvProvider();

  it("processes hardware PB_prototyp incident into status 'matched'", async () => {
    const incident = buildHardwareIncident("TESTER", "PB_prototyp", {
      active: true,
      assigned_panic_id: "",
      device: "PB_prototyp",
      last_update: 1798600000000,
      latitude: -7.82501502228707,
      longitude: 110.36797887323898,
      lokasi: "RUANG1",
      online: true,
      zona: "TESTER",
    });

    assert.equal(incident.incident_id, "hw_TESTER_PB_prototyp_1798600000000");
    assert.equal(incident.event_source, "hardware");
    assert.equal(incident.report_id, null);

    const output = await processIncident(incident, {
      cctvProvider: provider,
      searchRadius: 500,
      now: () => 1798600000420,
    });

    assert.equal(output.cctv_status, CCTV_STATUS.MATCHED);
    assert.equal(output.matched_count, 3);
    assert.equal(output.matched_cctv[0].cctv_id, "CCTV001");
    assert.equal(output.matched_cctv[0].distance_m, 140.74);
    assert.equal(output.error_message, null);
  });

  it("processes mobile and web app incidents with direct report_id as incident_id", async () => {
    const mobileIncident = buildAppIncident("-OKxMobile001", {
      latitude: -7.82482330026254,
      longitude: 110.36790018286935,
      created_at: 1798600120000,
      assigned_device: "PB_prototyp",
      source: "mobile",
    });
    assert.equal(mobileIncident.incident_id, "-OKxMobile001");
    assert.equal(mobileIncident.event_source, "mobile");

    const webIncident = buildAppIncident("-OKxWeb001", {
      latitude: -7.79558,
      longitude: 110.36949,
      created_at: 1798600300000,
      assigned_device: "PB001",
    });
    assert.equal(webIncident.event_source, "web");

    const mobileOut = await processIncident(mobileIncident, { cctvProvider: provider });
    assert.equal(mobileOut.cctv_status, CCTV_STATUS.MATCHED);
    assert.equal(mobileOut.matched_cctv[0].distance_m, 128.06);

    const webOut = await processIncident(webIncident, { cctvProvider: provider });
    assert.equal(webOut.cctv_status, CCTV_STATUS.NO_MATCH);
    assert.equal(webOut.matched_count, 0);
    assert.deepEqual(webOut.matched_cctv, []);
  });

  it("returns 'invalid_location' for hardware PB001 without registered coordinates", async () => {
    const incident = buildHardwareIncident("TESTER", "PB001", {
      active: true,
      assigned_panic_id: "",
      device: "PB001",
      last_update: 1798600450000,
      lokasi: "RUANG1",
      zona: "TESTER",
    });

    const output = await processIncident(incident, { cctvProvider: provider });

    assert.equal(output.cctv_status, CCTV_STATUS.INVALID_LOCATION);
    assert.equal(output.latitude, null);
    assert.equal(output.longitude, null);
    assert.equal(output.matched_count, 0);
    assert.deepEqual(output.matched_cctv, []);
    assert.ok(output.error_message);
  });

  it("returns 'error' gracefully when CCTV data source fails", async () => {
    const brokenProvider = createCctvProvider({
      loader: async () => {
        throw new Error("Simulated network outage");
      },
    });

    const incident = buildHardwareIncident("TESTER", "PB_prototyp", {
      active: true,
      assigned_panic_id: "",
      device: "PB_prototyp",
      last_update: 1798600600000,
      latitude: -7.82501502228707,
      longitude: 110.36797887323898,
    });

    const output = await processIncident(incident, { cctvProvider: brokenProvider });

    assert.equal(output.cctv_status, CCTV_STATUS.ERROR);
    assert.equal(output.matched_count, 0);
    assert.deepEqual(output.matched_cctv, []);
    assert.ok(output.error_message);
  });
});
