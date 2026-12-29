/*
|--------------------------------------------------------------------------
| Petugas Service — Realtime Public Panic Reports & Status Update
|--------------------------------------------------------------------------
| Reference:
| - public/js/petugas/dashboard.js (lines 334-360, 695-755)
| - public/js/petugas/history.js   (lines 244-275, 603-650)
|
| Reads db2/public_panics only (no new backend, no schema changes).
| Writes only changed fields using exact Web V3 field names & status values.
*/

import { ref, onValue, get, update } from 'firebase/database';
import { db2 } from '../config/firebase';
import { normalizeStatus, STATUS } from './panicService';

export const OFFICER_STATUS = {
  MENUNGGU: 'menunggu',
  DIPROSES: 'diproses',
  SELESAI: 'selesai',
};

export const OFFICER_STATUS_OPTIONS = [
  {
    value: OFFICER_STATUS.MENUNGGU,
    label: 'Menunggu',
    description: 'Laporan menunggu penanganan petugas',
    iconName: 'time-outline',
  },
  {
    value: OFFICER_STATUS.DIPROSES,
    label: 'Diproses',
    description: 'Petugas sedang menangani laporan ini',
    iconName: 'sync-outline',
  },
  {
    value: OFFICER_STATUS.SELESAI,
    label: 'Selesai',
    description: 'Insiden telah tuntas ditangani',
    iconName: 'checkmark-circle-outline',
  },
];

/*
|--------------------------------------------------------------------------
| Helpers (Safe for legacy / web reports missing newer fields)
|--------------------------------------------------------------------------
*/
function getTimestampFromFirebaseId(id) {
  if (typeof id !== 'string' || !id.startsWith('-') || id.length < 9) return 0;
  const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
  let timestamp = 0;
  for (let i = 1; i < 9; i++) {
    const val = PUSH_CHARS.indexOf(id.charAt(i));
    if (val === -1) return 0;
    timestamp = timestamp * 64 + val;
  }
  return timestamp > 1577836800000 && timestamp < 2524608000000 ? timestamp : 0;
}

export function parseReportTimestamp(rawTime, item = {}, reportId = '') {
  const candidates = [rawTime, item.created_at, item.timestamp, item.time, item.waktu];
  for (const val of candidates) {
    if (val === undefined || val === null || val === '' || val === '-') continue;
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return val < 10000000000 ? val * 1000 : val;
    }
    const str = String(val).trim();
    if (/^\d+$/.test(str)) {
      const num = parseInt(str, 10);
      if (num > 0) return num < 10000000000 ? num * 1000 : num;
    }
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > 100000000000) {
      return parsed.getTime();
    }
  }
  return getTimestampFromFirebaseId(reportId || item.id);
}

/**
 * Maps raw status to the 3 officer workflow buckets (mirrors Web V3 history.js).
 */
export function toOfficerStatusValue(rawStatus = '') {
  const normalized = normalizeStatus(rawStatus);
  const lower = String(rawStatus || '').toLowerCase().trim();
  if (normalized === STATUS.SELESAI || lower === 'tuntas' || lower === 'finish') {
    return OFFICER_STATUS.SELESAI;
  }
  if (normalized === STATUS.DIPROSES || lower === 'handling') {
    return OFFICER_STATUS.DIPROSES;
  }
  return OFFICER_STATUS.MENUNGGU;
}

function getSafeUserId(report = {}) {
  const candidate =
    report.user_id ??
    report.userId ??
    report.uid ??
    report.user?.id ??
    report.user?.user_id ??
    report.sender?.id ??
    report.pelapor?.id ??
    null;
  if (candidate === null || candidate === undefined || String(candidate).trim() === '') {
    return '';
  }
  return String(candidate).trim();
}

function cleanText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function parseCoordinate(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num !== 0 ? num : null;
}

function isSafeHttpUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return /^https?:\/\//i.test(url.trim());
}

/**
 * Normalizes a single db2/public_panics record without crashing on missing fields.
 */
export function normalizePublicPanic(id, raw = {}) {
  const item = raw && typeof raw === 'object' ? raw : {};
  const userId = getSafeUserId(item);
  const rawName =
    cleanText(item.senderName) ||
    cleanText(item.name) ||
    cleanText(item.user_name) ||
    cleanText(item.username);
  const reporterName = rawName || (userId ? 'Warga Publik' : 'Tanpa Login (Publik)');

  const phone = cleanText(item.phone) || cleanText(item.telepon) || cleanText(item.phoneNumber);
  const safePhone = phone && phone !== '-' ? phone : '';

  const latitude = parseCoordinate(item.latitude ?? item.lat);
  const longitude = parseCoordinate(item.longitude ?? item.lng);
  const rawUrl = cleanText(item.location_url) || cleanText(item.locationUrl);
  const locationUrl = isSafeHttpUrl(rawUrl) ? rawUrl : '';

  const address =
    cleanText(item.address) ||
    cleanText(item.lokasi) ||
    cleanText(item.location) ||
    (latitude !== null && longitude !== null
      ? `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`
      : '');

  const rawCategory = cleanText(item.category) || cleanText(item.emergency_type);
  const description =
    cleanText(item.description) ||
    cleanText(item.note) ||
    cleanText(item.keterangan);

  const officerNote = cleanText(item.officer_note) || cleanText(item.response_note);
  const rawStatus = cleanText(item.status) || 'menunggu';
  const officerStatus = toOfficerStatusValue(rawStatus);

  const assignedDevice = cleanText(item.assigned_device) || cleanText(item.device_id) || cleanText(item.device);
  const assignedZone = cleanText(item.assigned_zone);
  const assignedLocation = cleanText(item.assigned_location);

  const createdAt = parseReportTimestamp(item.created_at, item, id);
  const updatedAt = parseReportTimestamp(item.updated_at, {}, '');

  return {
    id: String(id),
    userId,
    reporterName,
    phone: safePhone,
    category: rawCategory,
    description: description && description !== '-' ? description : '',
    address,
    latitude,
    longitude,
    locationUrl,
    rawStatus,
    officerStatus,
    officerNote,
    officerProcessed: item.officer_processed === true,
    updatedBy: cleanText(item.updated_by),
    source: cleanText(item.source),
    assignedDevice: assignedDevice && assignedDevice !== '-' ? assignedDevice : '',
    assignedZone: assignedZone && assignedZone !== '-' ? assignedZone : '',
    assignedLocation: assignedLocation && assignedLocation !== '-' ? assignedLocation : '',
    deviceAutoOff: item.device_auto_off === true,
    createdAt,
    updatedAt,
    hasValidCoords: latitude !== null && longitude !== null,
  };
}

/**
 * Determines whether a report belongs in the Officer Handling History tab.
 * Matches Web V3: no per-officer user ID filter exists in Firebase schema;
 * displays reports that are in handling ('diproses'), completed ('selesai'),
 * or explicitly marked officer_processed === true.
 */
export function isHandledReport(report) {
  if (!report) return false;
  return (
    report.officerProcessed === true ||
    report.officerStatus === OFFICER_STATUS.DIPROSES ||
    report.officerStatus === OFFICER_STATUS.SELESAI
  );
}

/*
|--------------------------------------------------------------------------
| Realtime Listener for db2/public_panics
|--------------------------------------------------------------------------
*/
export function listenToPublicPanics(onData, onError) {
  if (typeof onData !== 'function') return () => {};

  let isActive = true;
  const panicsRef = ref(db2, 'public_panics');

  const unsubscribe = onValue(
    panicsRef,
    (snapshot) => {
      if (!isActive) return;
      const data = snapshot.val() || {};
      const list = [];

      Object.entries(data).forEach(([id, raw]) => {
        if (!raw || typeof raw !== 'object') return;
        list.push(normalizePublicPanic(id, raw));
      });

      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      onData(list);
    },
    (error) => {
      if (!isActive) return;
      if (typeof onError === 'function') {
        onError(error);
      }
    }
  );

  return () => {
    isActive = false;
    try {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    } catch {
      // ignore cleanup error
    }
  };
}

/*
|--------------------------------------------------------------------------
| Fetch Latest Snapshot for Conflict Detection
|--------------------------------------------------------------------------
*/
export async function fetchPublicPanicById(reportId) {
  if (!reportId) return null;
  const reportRef = ref(db2, `public_panics/${reportId}`);
  const snapshot = await get(reportRef);
  if (!snapshot.exists()) return null;
  return normalizePublicPanic(reportId, snapshot.val());
}

/**
 * Detects whether another officer/admin updated this report after modal opened.
 */
export function hasReportConflict(openedReport, latestReport) {
  if (!openedReport || !latestReport) return false;
  const statusChanged = openedReport.officerStatus !== latestReport.officerStatus;
  const noteChanged = (openedReport.officerNote || '') !== (latestReport.officerNote || '');
  const timestampChanged =
    (openedReport.updatedAt || 0) > 0 &&
    (latestReport.updatedAt || 0) > (openedReport.updatedAt || 0);
  return statusChanged || noteChanged || timestampChanged;
}

/*
|--------------------------------------------------------------------------
| Reset IoT Device in panicChannels when officer processes/completes report
| (Mirrors public/js/petugas/dashboard.js lines 707-725, safely matched)
|--------------------------------------------------------------------------
*/
async function resetIoTDeviceForReport(reportId, assignedZone, assignedDevice) {
  if (!assignedZone || !assignedDevice) {
    return { attempted: false, reset: false };
  }

  try {
    const zoneRef = ref(db2, `panicChannels/${assignedZone}`);
    const zoneSnap = await get(zoneRef);
    if (!zoneSnap.exists()) {
      return { attempted: true, reset: false };
    }

    const zoneData = zoneSnap.val() || {};
    let matchedKey = null;
    let matchedData = null;

    for (const [devKey, devVal] of Object.entries(zoneData)) {
      if (!devVal || typeof devVal !== 'object') continue;
      if (devKey === assignedDevice || devVal.device === assignedDevice) {
        matchedKey = devKey;
        matchedData = devVal;
        break;
      }
    }

    if (!matchedKey || !matchedData) {
      return { attempted: true, reset: false };
    }

    if (matchedData.active !== true) {
      return { attempted: true, reset: false };
    }

    // Do not turn off a siren that belongs to a different active panic report
    if (
      matchedData.assigned_panic_id &&
      String(matchedData.assigned_panic_id) !== String(reportId)
    ) {
      return { attempted: true, reset: false };
    }

    const deviceRef = ref(db2, `panicChannels/${assignedZone}/${matchedKey}`);
    await update(deviceRef, {
      active: false,
      assigned_panic_id: '',
      panic_latitude: null,
      panic_longitude: null,
      last_update: Date.now(),
    });

    return { attempted: true, reset: true };
  } catch (err) {
    return { attempted: true, reset: false, error: err?.message || 'Gagal reset IoT' };
  }
}

/*
|--------------------------------------------------------------------------
| Update Public Panic Status & Officer Note (Changed Fields Only)
|--------------------------------------------------------------------------
| Mirrors Web V3 exact field names and status values:
| - public/js/petugas/history.js:607-626   (status, updated_at, updated_by,
|                                          officer_processed, device_auto_off,
|                                          officer_note, response_note)
| - public/js/petugas/dashboard.js:707-736 (panicChannels reset on diproses/selesai)
*/
export async function updatePublicPanicReport({
  reportId,
  baselineReport,
  nextStatus,
  nextNote = '',
  forceOverwrite = false,
}) {
  if (!reportId) {
    throw new Error('ID laporan tidak valid.');
  }

  const normalizedNextStatus = toOfficerStatusValue(nextStatus);
  const trimmedNextNote = String(nextNote || '').trim();

  // 1. Always fetch latest server state to detect concurrent edits
  const latestReport = await fetchPublicPanicById(reportId);
  if (!latestReport) {
    throw new Error('Laporan tidak ditemukan atau telah dihapus.');
  }

  if (!forceOverwrite && baselineReport && hasReportConflict(baselineReport, latestReport)) {
    return {
      conflict: true,
      latestReport,
    };
  }

  // 2. Build payload containing ONLY fields that actually changed
  const statusChanged = latestReport.officerStatus !== normalizedNextStatus;
  const noteChanged = (latestReport.officerNote || '') !== trimmedNextNote;

  if (!statusChanged && !noteChanged) {
    return {
      conflict: false,
      noChanges: true,
      latestReport,
    };
  }

  const payload = {
    updated_at: Date.now(),
  };

  if (statusChanged) {
    payload.status = normalizedNextStatus;
    payload.updated_by = 'petugas';
    payload.officer_processed = true;
    payload.device_auto_off = false;
  }

  if (noteChanged) {
    payload.officer_note = trimmedNextNote;
    payload.response_note = trimmedNextNote;
    if (!statusChanged) {
      payload.updated_by = 'petugas';
    }
  }

  const reportRef = ref(db2, `public_panics/${reportId}`);
  await update(reportRef, payload);

  // 3. Reset IoT siren in panicChannels when transitioning to diproses or selesai
  let iotResult = { attempted: false, reset: false };
  if (
    statusChanged &&
    (normalizedNextStatus === OFFICER_STATUS.DIPROSES ||
      normalizedNextStatus === OFFICER_STATUS.SELESAI)
  ) {
    iotResult = await resetIoTDeviceForReport(
      reportId,
      latestReport.assignedZone,
      latestReport.assignedDevice
    );
  }

  return {
    conflict: false,
    noChanges: false,
    updatedFields: Object.keys(payload),
    iotResult,
  };
}

export function formatOfficerDate(ts) {
  if (!ts) return '—';
  try {
    const d = new Date(Number(ts));
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}
