"use strict";

const {
  parseCoordinate,
  isValidCoordinates,
  resolveSearchRadius,
  resolveMaxResults,
} = require("./validators");

const EARTH_RADIUS_M = 6371000;

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/**
 * Calculates great-circle distance in meters using the Haversine formula.
 * Rounded to 2 decimal places per docs/cctv-data-contract.md Section 8.3.
 */
function calculateHaversineDistanceM(lat1, lon1, lat2, lon2) {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_M * c * 100) / 100;
}

/**
 * Finds nearest online CCTVs within searchRadius (meters), sorted ascending by distance_m.
 */
function findNearestCctvs({
  latitude,
  longitude,
  cctvList,
  searchRadius,
  maxResults,
}) {
  const originLat = parseCoordinate(latitude);
  const originLng = parseCoordinate(longitude);

  if (!isValidCoordinates(originLat, originLng)) {
    return [];
  }

  const radiusM = resolveSearchRadius(searchRadius);
  const limit = resolveMaxResults(maxResults);
  const list = Array.isArray(cctvList) ? cctvList : [];

  const matches = [];

  for (const item of list) {
    if (!item || typeof item !== "object") continue;

    const status = String(item.status || "").toLowerCase().trim();
    if (status !== "online") continue;

    const camLat = parseCoordinate(item.latitude);
    const camLng = parseCoordinate(item.longitude);
    if (!isValidCoordinates(camLat, camLng)) continue;

    const distanceM = calculateHaversineDistanceM(
      originLat,
      originLng,
      camLat,
      camLng
    );

    if (distanceM <= radiusM) {
      matches.push({
        cctv_id: String(item.cctv_id),
        name: String(item.name),
        latitude: camLat,
        longitude: camLng,
        distance_m: distanceM,
        is_dummy: Boolean(item.is_dummy),
        location: item.location ? String(item.location) : "-",
        protocol: item.protocol || null,
        stream_url: item.stream_url || null,
        webrtc_url: item.webrtc_url || null,
      });
    }
  }

  matches.sort((a, b) => {
    if (a.distance_m !== b.distance_m) {
      return a.distance_m - b.distance_m;
    }
    return a.cctv_id.localeCompare(b.cctv_id);
  });

  return matches.slice(0, limit);
}

module.exports = {
  EARTH_RADIUS_M,
  calculateHaversineDistanceM,
  findNearestCctvs,
};
