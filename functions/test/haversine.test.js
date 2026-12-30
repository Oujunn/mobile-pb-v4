"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  calculateHaversineDistanceM,
  findNearestCctvs,
} = require("../src/core/haversine");
const {
  isValidCoordinates,
  isValidStreamUrl,
  normalizeProtocol,
  normalizeTimestamp,
  sanitizeRtdbKey,
} = require("../src/core/validators");
const { createCctvProvider } = require("../src/services/cctvProvider");

const PB_PROTOTYP_COORDS = {
  latitude: -7.82501502228707,
  longitude: 110.36797887323898,
};

const DATASET_REF_COORDS = {
  latitude: -7.82482330026254,
  longitude: 110.36790018286935,
};

describe("Validators", () => {
  it("validates WGS84 coordinates and rejects null-island (0,0) and invalid values", () => {
    assert.equal(isValidCoordinates(-7.825015, 110.367978), true);
    assert.equal(isValidCoordinates("-7.825015", "110.367978"), true);
    assert.equal(isValidCoordinates(0, 0), false);
    assert.equal(isValidCoordinates(null, 110.36), false);
    assert.equal(isValidCoordinates(-91, 110.36), false);
    assert.equal(isValidCoordinates(-7.82, 181), false);
    assert.equal(isValidCoordinates(NaN, 110.36), false);
    assert.equal(isValidCoordinates("", ""), false);
  });

  it("normalizes 10-digit seconds and 13-digit milliseconds timestamps to Unix ms", () => {
    assert.equal(normalizeTimestamp(1798600000), 1798600000000);
    assert.equal(normalizeTimestamp(1798600000123), 1798600000123);
    assert.equal(normalizeTimestamp("1798600000"), 1798600000000);
    assert.equal(normalizeTimestamp(null, 1798600000999), 1798600000999);
  });

  it("sanitizes forbidden Firebase RTDB key characters", () => {
    assert.equal(sanitizeRtdbKey("TESTER/PB.01$#[]"), "TESTER_PB_01");
    assert.equal(sanitizeRtdbKey("-OKxExampleReport001"), "-OKxExampleReport001");
  });

  it("validates http/https/rtmp/rtsp stream URLs and infers protocol safely", () => {
    assert.equal(isValidStreamUrl("rtmp://example.test:1935/live/cam1.stream"), true);
    assert.equal(isValidStreamUrl("rtsp://example.test:554/stream"), true);
    assert.equal(isValidStreamUrl("https://example.test/hls/cam1.m3u8"), true);
    assert.equal(isValidStreamUrl("javascript:alert(1)"), false);
    assert.equal(isValidStreamUrl(""), false);

    assert.equal(normalizeProtocol("rtmp", null), "RTMP");
    assert.equal(normalizeProtocol(null, "rtmp://example.test:1935/live/cam1"), "RTMP");
    assert.equal(normalizeProtocol(null, "https://example.test/live/cam1.m3u8"), "HLS");
    assert.equal(normalizeProtocol(null, null), null);
  });
});

describe("CCTV Provider & Haversine Matcher (Dummy Dataset)", () => {
  it("loads and normalizes all 10 dummy CCTV records without modifying original dataset", async () => {
    const provider = createCctvProvider();
    const list = await provider.getCctvList();

    assert.equal(list.length, 10);
    assert.equal(list.filter((c) => c.status === "online").length, 8);
    assert.equal(list.filter((c) => c.status === "offline").length, 2);
    for (const item of list) {
      assert.equal(item.is_dummy, true);
      assert.equal(item.source, "dummy");
      assert.equal(item.stream_url, null);
    }
  });

  it("computes exact distance between dataset reference (PB001) and live PB_prototyp (~23.01m)", () => {
    const dist = calculateHaversineDistanceM(
      DATASET_REF_COORDS.latitude,
      DATASET_REF_COORDS.longitude,
      PB_PROTOTYP_COORDS.latitude,
      PB_PROTOTYP_COORDS.longitude
    );
    assert.equal(dist, 23.01);
  });

  it("matches exactly 3 online CCTVs within 500m from PB_prototyp and excludes offline CCTV004", async () => {
    const provider = createCctvProvider();
    const cctvList = await provider.getCctvList();

    const matched = findNearestCctvs({
      latitude: PB_PROTOTYP_COORDS.latitude,
      longitude: PB_PROTOTYP_COORDS.longitude,
      cctvList,
      searchRadius: 500,
      maxResults: 5,
    });

    assert.equal(matched.length, 3);
    assert.deepEqual(
      matched.map((c) => ({ id: c.cctv_id, d: c.distance_m })),
      [
        { id: "CCTV001", d: 140.74 },
        { id: "CCTV002", d: 230.58 },
        { id: "CCTV003", d: 412.5 },
      ]
    );
    assert.equal(matched.some((c) => c.cctv_id === "CCTV004"), false);
  });

  it("caps results at maxResults (5) even when radius covers more online CCTVs", async () => {
    const provider = createCctvProvider();
    const cctvList = await provider.getCctvList();

    const matched = findNearestCctvs({
      latitude: PB_PROTOTYP_COORDS.latitude,
      longitude: PB_PROTOTYP_COORDS.longitude,
      cctvList,
      searchRadius: 2000,
      maxResults: 5,
    });

    assert.equal(matched.length, 5);
    assert.deepEqual(
      matched.map((c) => c.cctv_id),
      ["CCTV001", "CCTV002", "CCTV003", "CCTV005", "CCTV006"]
    );
  });

  it("returns empty array when coordinates are far outside all CCTV coverage", async () => {
    const provider = createCctvProvider();
    const cctvList = await provider.getCctvList();

    const matched = findNearestCctvs({
      latitude: -7.79558,
      longitude: 110.36949,
      cctvList,
      searchRadius: 500,
    });

    assert.deepEqual(matched, []);
  });

  it("preserves RTMP stream_url and protocol for real non-dummy CCTV entries", async () => {
    const mockRealProvider = createCctvProvider({
      loader: async () => ({
        cctv: [
          {
            cctv_id: "CCTV001",
            name: "Kamera Simpang Uji",
            latitude: -7.82456,
            longitude: 110.367779,
            location: "Simpang Uji",
            status: "online",
            source: "existing",
            is_dummy: false,
            protocol: "RTMP",
            stream_url: "rtmp://stream.example.test:1935/atcs/cam001.stream",
          },
        ],
      }),
    });

    const cctvList = await mockRealProvider.getCctvList();
    const matched = findNearestCctvs({
      latitude: PB_PROTOTYP_COORDS.latitude,
      longitude: PB_PROTOTYP_COORDS.longitude,
      cctvList,
      searchRadius: 500,
    });

    assert.equal(matched.length, 1);
    assert.equal(matched[0].cctv_id, "CCTV001");
    assert.equal(matched[0].distance_m, 55.18);
    assert.equal(matched[0].is_dummy, false);
    assert.equal(matched[0].protocol, "RTMP");
    assert.equal(
      matched[0].stream_url,
      "rtmp://stream.example.test:1935/atcs/cam001.stream"
    );
  });

  it("rewrites RTMP stream URLs to browser-playable HLS/WebRTC proxy URLs when configured", async () => {
    const proxyProvider = createCctvProvider({
      hlsBaseUrl: "http://127.0.0.1:8888",
      webrtcBaseUrl: "http://127.0.0.1:8889",
      loader: async () => ({
        cctv: [
          {
            cctv_id: "CCTV003",
            name: "Gondomanan",
            latitude: -7.82456,
            longitude: 110.367779,
            location: "Gondomanan",
            status: "online",
            source: "existing",
            is_dummy: false,
            protocol: "RTMP",
            stream_url: "rtmp://private-upstream.example.test:1935/app/cam3.stream",
          },
        ],
      }),
    });

    const cctvList = await proxyProvider.getCctvList();
    const matched = findNearestCctvs({
      latitude: PB_PROTOTYP_COORDS.latitude,
      longitude: PB_PROTOTYP_COORDS.longitude,
      cctvList,
      searchRadius: 500,
    });

    assert.equal(matched.length, 1);
    assert.equal(matched[0].protocol, "HLS");
    assert.equal(matched[0].stream_url, "http://127.0.0.1:8888/cctv003/index.m3u8");
    assert.equal(matched[0].webrtc_url, "http://127.0.0.1:8889/cctv003/");
    assert.equal(matched[0].stream_url.includes("private-upstream"), false);
  });
});
