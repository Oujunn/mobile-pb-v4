"use strict";

/**
 * Seeds safe test devices into the LOCAL Firebase RTDB Emulator only.
 * Mirrors existing panicChannels/TESTER structure without any personal user data.
 *
 * Modes:
 *   node scripts/seed-emulator.js          -> Seeds standby panicChannels/TESTER (default)
 *   node scripts/seed-emulator.js --demo   -> Also seeds non-personal demo incidents so
 *                                             Frontend (Anggota 3) can immediately inspect
 *                                             matched, no_match, and invalid_location states.
 */

const EMULATOR_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9000";
const NAMESPACE = process.env.FIREBASE_EMULATOR_NS || "demo-panicbttn2-default-rtdb";
const BASE_URL = `http://${EMULATOR_HOST}`;

function assertLocalHost() {
  if (!EMULATOR_HOST.startsWith("127.0.0.1") && !EMULATOR_HOST.startsWith("localhost")) {
    throw new Error(`Refusing to seed non-local host: ${EMULATOR_HOST}`);
  }
}

async function rtdbRequest(method, nodePath, payload) {
  assertLocalHost();
  const url = `${BASE_URL}/${nodePath}.json?ns=${encodeURIComponent(NAMESPACE)}`;
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${method} ${nodePath} gagal (${res.status}): ${text}`);
  }
  return res.json();
}

async function seed() {
  const now = Date.now();
  const initialChannels = {
    TESTER: {
      PB001: {
        active: false,
        assigned_panic_id: "",
        device: "PB001",
        last_update: now,
        lokasi: "RUANG1",
        zona: "TESTER",
      },
      PB002: {
        active: false,
        assigned_panic_id: "",
        device: "PB002",
        last_update: now,
        lokasi: "RUANG2",
        zona: "TESTER",
      },
      PB_prototyp: {
        active: false,
        assigned_panic_id: "",
        device: "PB_prototyp",
        last_update: now,
        latitude: -7.82501502228707,
        longitude: 110.36797887323898,
        lokasi: "RUANG1",
        online: true,
        zona: "TESTER",
      },
    },
  };

  await rtdbRequest("PUT", "panicChannels", initialChannels);
  console.log(`Seeded panicChannels/TESTER to local RTDB Emulator (${BASE_URL}, ns=${NAMESPACE}).`);
}

async function seedDemoScenarios() {
  await seed();
  const now = Date.now();

  // 1. Mobile panic -> triggers 'matched' (3 online CCTVs)
  await rtdbRequest("PUT", "public_panics/-DEMO_MOBILE_MATCHED", {
    user_id: "demo_non_personal_user",
    latitude: -7.82482330026254,
    longitude: 110.36790018286935,
    address: "Area Pengujian Kantor (Demo)",
    status: "active",
    assigned_device: "PB_prototyp",
    assigned_zone: "TESTER",
    source: "mobile",
    created_at: now,
    updated_at: now,
  });

  // 2. Web panic far from coverage -> triggers 'no_match'
  await rtdbRequest("PUT", "public_panics/-DEMO_WEB_NOMATCH", {
    user_id: "demo_non_personal_user",
    latitude: -7.79558,
    longitude: 110.36949,
    address: "Area Luar Jangkauan CCTV (Demo)",
    status: "active",
    assigned_device: "PB001",
    assigned_zone: "TESTER",
    created_at: now + 100,
    updated_at: now + 100,
  });

  // 3. Hardware PB_prototyp press -> triggers hardware 'matched'
  await rtdbRequest("PATCH", "panicChannels/TESTER/PB_prototyp", {
    active: true,
    assigned_panic_id: "",
    last_update: now + 200,
  });

  // 4. Hardware PB001 press (no coords) -> triggers 'invalid_location'
  await rtdbRequest("PATCH", "panicChannels/TESTER/PB001", {
    active: true,
    assigned_panic_id: "",
    last_update: now + 300,
  });

  console.log(
    "Demo scenarios seeded (matched: -DEMO_MOBILE_MATCHED & PB_prototyp, no_match: -DEMO_WEB_NOMATCH, invalid_location: PB001)."
  );
}

if (require.main === module) {
  const isDemo = process.argv.includes("--demo");
  const action = isDemo ? seedDemoScenarios : seed;
  action().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { seed, seedDemoScenarios, BASE_URL, NAMESPACE };
