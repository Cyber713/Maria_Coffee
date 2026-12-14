// Uzbekistan tax classifier (tasnif.soliq.uz): checks MXIK (ИКПУ) and package codes.
import { HttpError } from '../middleware.js';

const BASE = () => process.env.TASNIF_BASE_URL || 'https://tasnif.soliq.uz/api/cls-api';
const cache = new Map(); // mxik -> { at, data }; codes rarely change
const CACHE_MS = 60 * 60 * 1000;

async function call(path) {
  let res;
  try {
    res = await fetch(`${BASE()}${path}`, { signal: AbortSignal.timeout(5000) });
  } catch {
    throw new HttpError(503, 'Tax code service (tasnif.soliq.uz) is not responding, try again');
  }
  return res;
}

/** Returns { mxik, name, packages: [{ code, name }] } or null if the code doesn't exist. */
async function lookupMxik(mxik) {
  const hit = cache.get(mxik);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const res = await call(`/mxik/get/by-mxik?mxikCode=${encodeURIComponent(mxik)}&lang=ru`);
  // Unknown codes come back as HTTP 403 with a plain-text body, not JSON
  if (res.status === 403 || res.status === 404) return null;
  if (!res.ok) throw new HttpError(503, `Tax code service error (${res.status}), try again`);
  const d = await res.json();
  const data = {
    mxik: d.mxikCode,
    name: d.mxikName,
    packages: (d.packages || []).map((p) => ({ code: String(p.code), name: p.name })),
  };
  cache.set(mxik, { at: Date.now(), data });
  return data;
}

/** Throws 422 unless the MXIK exists and the package code belongs to it. Returns the official name. */
export async function verifyMxik(mxik, packageCode) {
  const info = await lookupMxik(mxik);
  if (!info) throw new HttpError(422, `MXIK ${mxik} was not found on tasnif.soliq.uz`);
  if (!info.packages.some((p) => p.code === String(packageCode))) {
    throw new HttpError(422, `Package code ${packageCode} does not belong to MXIK ${mxik}`);
  }
  return info.name;
}
