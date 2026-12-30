"use strict";

/**
 * Seeds safe test devices into the LOCAL Firebase RTDB Emulator only.
 * Mirrors existing panicChannels/TESTER structure without any personal user data.
 */

const EMULATOR_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9000";
const NAMESPACE = process.env.FIREBASE_EMULATOR_NS || "demo-panicbttn2-default-rtdb";
const BASE_URL = `http://${EMULATOR_HOST}`;

async function rtdbPut(nodePath, payload) {
  const url = `${BASE_URL}/${nodePath}.json?ns=${encodeURIComponent(NAMESPACE)}`;
  const res = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PUT ${nodePath} gagal (${res.status}): ${text}`);
  }
  return res.json();
}

async function seed() {
  if (!EMULATOR_HOST.startsWith("127.0.0.1") && !EMULATOR_HOST.startsWith("localhost")) {
    throw new Error(`Refusing to seed non-local host: ${EMULATOR_HOST}`);
  }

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

  await rtdbPut("panicChannels", initialChannels);
  console.log(`Seeded panicChannels/TESTER to local RTDB Emulator (${BASE_URL}, ns=${NAMESPACE}).`);
}

if (require.main === module) {
  seed().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { seed, BASE_URL, NAMESPACE };
