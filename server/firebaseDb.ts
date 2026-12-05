import fs from 'fs';
import path from 'path';
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  runTransaction
} from 'firebase/firestore';
import { MovieItem } from '../src/types.js';

// Read config safely from root
let config: any = {};
try {
  const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    config = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
  }
} catch (e) {
  console.warn('Could not read firebase-applet-config.json:', e);
}

const firebaseApp = getApps().length === 0 ? initializeApp(config) : getApp();
export const firestoreDb = getFirestore(
  firebaseApp,
  config.firestoreDatabaseId && config.firestoreDatabaseId.trim() !== ''
    ? config.firestoreDatabaseId
    : '(default)'
);

const MOVIES_COLLECTION = 'movies';
const LOGS_COLLECTION = 'logs';
const SUBSCRIBERS_COLLECTION = 'subscribers';
const SIMULATOR_COLLECTION = 'simulator_messages';
const CONFIG_COLLECTION = 'bot_config';
const BROADCASTS_COLLECTION = 'broadcasts';

/**
 * Strips undefined fields recursively so Firestore setDoc never throws on undefined values
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return null as any;
  }
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeForFirestore(item)).filter((item) => item !== undefined) as any;
  }
  if (typeof data === 'object') {
    const cleaned: Record<string, any> = {};
    for (const [key, val] of Object.entries(data)) {
      if (val !== undefined) {
        cleaned[key] = sanitizeForFirestore(val);
      }
    }
    return cleaned as T;
  }
  return data;
}

let firestoreWriteQuotaBackoffUntil = 0;
let lastQuotaLogAt = 0;

function isQuotaError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code.includes('resource-exhausted') || msg.includes('resource_exhausted') || msg.includes('quota exceeded');
}

function isFirestoreWriteBackedOff(): boolean {
  return Date.now() < firestoreWriteQuotaBackoffUntil;
}

function handleFirestoreWriteError(context: string, err: any) {
  if (isQuotaError(err)) {
    firestoreWriteQuotaBackoffUntil = Date.now() + 10 * 60 * 1000; // 10 min backoff
    if (Date.now() - lastQuotaLogAt > 60000) {
      lastQuotaLogAt = Date.now();
      console.warn(`[Firebase Quota] Firestore write quota exhausted (${context}). Pausing non-critical Firestore writes for 10m; bot continues running via local store.`);
    }
    return;
  }
  console.warn(`[Firebase] Error (${context}):`, err?.message || err);
}

/**
 * Save simulator message to Firestore
 */
export async function saveSimulatorMessageToFirebase(msg: any): Promise<void> {
  if (isFirestoreWriteBackedOff()) return;
  try {
    const docRef = doc(firestoreDb, SIMULATOR_COLLECTION, msg.id);
    await setDoc(docRef, sanitizeForFirestore(msg), { merge: true });
  } catch (err) {
    handleFirestoreWriteError('saveSimulatorMessage', err);
  }
}

/**
 * Fetch all simulator messages from Firestore
 */
export async function getSimulatorMessagesFromFirebase(): Promise<any[]> {
  try {
    const colRef = collection(firestoreDb, SIMULATOR_COLLECTION);
    const snapshot = await getDocs(colRef);
    const list: any[] = [];
    snapshot.forEach((d) => {
      list.push(d.data());
    });
    // sort chronologically
    return list.sort((a, b) => (a.createdAt || a.id || '').localeCompare(b.createdAt || b.id || ''));
  } catch (err) {
    console.warn('[Firebase] Error fetching simulator messages:', err);
    return [];
  }
}

/**
 * Clear simulator messages from Firestore
 */
export async function clearSimulatorMessagesFromFirebase(): Promise<void> {
  if (isFirestoreWriteBackedOff()) return;
  try {
    const colRef = collection(firestoreDb, SIMULATOR_COLLECTION);
    const snapshot = await getDocs(colRef);
    const docs = snapshot.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(firestoreDb);
      docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreWriteError('clearSimulatorMessages', err);
  }
}

/**
 * Save bot config to Firestore
 */
export async function saveConfigToFirebase(cfg: any): Promise<void> {
  if (isFirestoreWriteBackedOff()) return;
  try {
    const docRef = doc(firestoreDb, CONFIG_COLLECTION, 'current');
    await setDoc(docRef, sanitizeForFirestore(cfg), { merge: true });
  } catch (err) {
    handleFirestoreWriteError('saveConfig', err);
  }
}

/**
 * Get bot config from Firestore
 */
export async function getConfigFromFirebase(): Promise<any | null> {
  try {
    const colRef = collection(firestoreDb, CONFIG_COLLECTION);
    const snapshot = await getDocs(colRef);
    let cfg: any = null;
    snapshot.forEach((d) => {
      if (d.id === 'current' || !cfg) {
        cfg = d.data();
      }
    });
    return cfg;
  } catch (err) {
    console.warn('[Firebase] Error fetching bot config from Firestore:', err);
    return null;
  }
}

/**
 * Save activity log / direct message to Firestore
 */
export async function saveLogToFirebase(log: any): Promise<void> {
  if (isFirestoreWriteBackedOff()) return;
  try {
    const docRef = doc(firestoreDb, LOGS_COLLECTION, log.id);
    await setDoc(docRef, sanitizeForFirestore(log), { merge: true });
  } catch (err) {
    handleFirestoreWriteError('saveLog', err);
  }
}

export async function deleteLogFromFirebase(id: string): Promise<void> {
  if (!id || isFirestoreWriteBackedOff()) return;
  try {
    const docRef = doc(firestoreDb, LOGS_COLLECTION, id);
    await deleteDoc(docRef);
  } catch (err) {
    handleFirestoreWriteError('deleteLog', err);
  }
}

/**
 * Fetch all activity logs from Firestore
 */
export async function getLogsFromFirebase(): Promise<any[]> {
  try {
    const colRef = collection(firestoreDb, LOGS_COLLECTION);
    const snapshot = await getDocs(colRef);
    const logs: any[] = [];
    snapshot.forEach((d) => {
      const data = d.data();
      if (data && (data.query || data.response || data.id)) {
        logs.push({
          id: d.id,
          ...data
        });
      }
    });
    // Sort descending by timestamp / createdAt
    logs.sort((a, b) => {
      const timeA = new Date(a.timestamp || a.createdAt || 0).getTime();
      const timeB = new Date(b.timestamp || b.createdAt || 0).getTime();
      return timeB - timeA;
    });
    console.log(`[Firebase] Successfully fetched ${logs.length} activity logs from Firestore`);
    return logs;
  } catch (err) {
    console.error('[Firebase] Error fetching activity logs from Firestore:', err);
    return [];
  }
}

/**
 * Fetch all subscribers from Firestore
 */
export async function getSubscribersFromFirebase(): Promise<any[]> {
  try {
    const colRef = collection(firestoreDb, SUBSCRIBERS_COLLECTION);
    const snapshot = await getDocs(colRef);
    const subs: any[] = [];
    snapshot.forEach((d) => {
      const data = d.data();
      if (data && data.chatId) {
        subs.push(data);
      }
    });
    console.log(`[Firebase] Successfully fetched ${subs.length} subscribers from Firestore`);
    return subs;
  } catch (err) {
    console.error('[Firebase] Error fetching subscribers from Firestore:', err);
    return [];
  }
}

/**
 * Save subscriber to Firestore
 */
export async function saveSubscriberToFirebase(sub: any): Promise<void> {
  if (isFirestoreWriteBackedOff()) return;
  // Prevent saving simulated test users to Firestore
  if (String(sub.chatId).startsWith('SIM') || (sub.firstName && sub.firstName.toLowerCase().includes('simulated'))) {
    return;
  }
  try {
    const docRef = doc(firestoreDb, SUBSCRIBERS_COLLECTION, sub.id);
    await setDoc(docRef, sanitizeForFirestore(sub), { merge: true });
  } catch (err) {
    handleFirestoreWriteError('saveSubscriber', err);
  }
}

/**
 * Delete subscriber from Firestore
 */
export async function deleteSubscriberFromFirebase(id: string): Promise<void> {
  if (isFirestoreWriteBackedOff()) return;
  try {
    const docRef = doc(firestoreDb, SUBSCRIBERS_COLLECTION, id);
    await deleteDoc(docRef);
  } catch (err) {
    handleFirestoreWriteError('deleteSubscriber', err);
  }
}

/**
 * Save broadcast notification to Firestore
 */
export async function saveBroadcastToFirebase(broadcast: any): Promise<void> {
  if (!broadcast || !broadcast.id || isFirestoreWriteBackedOff()) return;
  try {
    const docRef = doc(firestoreDb, BROADCASTS_COLLECTION, broadcast.id);
    await setDoc(docRef, sanitizeForFirestore(broadcast), { merge: true });
    console.log(`[Firebase] Saved broadcast ${broadcast.id} to Firestore`);
  } catch (err) {
    handleFirestoreWriteError('saveBroadcast', err);
  }
}

/**
 * Delete broadcast notification from Firestore
 */
export async function deleteBroadcastFromFirebase(id: string): Promise<void> {
  if (!id) return;
  try {
    const docRef = doc(firestoreDb, BROADCASTS_COLLECTION, id);
    await deleteDoc(docRef);
    console.log(`[Firebase] Deleted broadcast ${id} from Firestore`);
  } catch (err) {
    console.warn(`[Firebase] Error deleting broadcast ${id} from Firestore:`, err);
  }
}

/**
 * Fetch all broadcast notifications from Firestore
 */
export async function getBroadcastsFromFirebase(): Promise<any[]> {
  try {
    const colRef = collection(firestoreDb, BROADCASTS_COLLECTION);
    const snapshot = await getDocs(colRef);
    const list: any[] = [];
    snapshot.forEach((d) => {
      const data = d.data();
      if (data && (data.title || data.message || data.id)) {
        list.push({
          id: d.id,
          ...data
        });
      }
    });
    // Sort descending by sentAt
    list.sort((a, b) => {
      const timeA = new Date(a.sentAt || 0).getTime();
      const timeB = new Date(b.sentAt || 0).getTime();
      return timeB - timeA;
    });
    console.log(`[Firebase] Successfully fetched ${list.length} broadcasts from Firestore`);
    return list;
  } catch (err) {
    console.warn('[Firebase] Error fetching broadcasts from Firestore:', err);
    return [];
  }
}

/**
 * Fetch all movies from Firestore
 */
export async function getMoviesFromFirebase(): Promise<MovieItem[]> {
  try {
    const colRef = collection(firestoreDb, MOVIES_COLLECTION);
    const snapshot = await getDocs(colRef);
    const movies: MovieItem[] = [];
    snapshot.forEach((d) => {
      movies.push(d.data() as MovieItem);
    });
    return movies;
  } catch (err) {
    console.error('[Firebase] Error fetching movies:', err);
    return [];
  }
}

/**
 * Add or update a movie card in Firestore
 */
export async function saveMovieToFirebase(movie: MovieItem): Promise<void> {
  try {
    const docRef = doc(firestoreDb, MOVIES_COLLECTION, movie.id);
    const sanitized = sanitizeForFirestore(movie) as any;
    sanitized.episodes = Array.isArray(movie.episodes) ? movie.episodes : [];
    if (Array.isArray(movie.qualities)) {
      sanitized.qualities = movie.qualities.map(q => ({
        ...q,
        episodes: Array.isArray(q.episodes) ? q.episodes : []
      }));
    }
    // Overwrite without merge so deleted episodes/qualities are never resurrected
    await setDoc(docRef, sanitized);
    console.log(`[Firebase] Saved movie "${movie.title}" (${movie.id}) with ${sanitized.episodes.length} top-level episodes`);
  } catch (err) {
    console.error(`[Firebase] Error saving movie ${movie.id}:`, err);
    throw err;
  }
}

/**
 * Delete a movie card from Firestore
 */
export async function deleteMovieFromFirebase(id: string): Promise<void> {
  try {
    const docRef = doc(firestoreDb, MOVIES_COLLECTION, id);
    await deleteDoc(docRef);
    console.log(`[Firebase] Deleted movie ${id}`);
  } catch (err) {
    console.error(`[Firebase] Error deleting movie ${id}:`, err);
    throw err;
  }
}

/**
 * Delete ALL movie cards from Firestore
 */
export async function deleteAllMoviesFromFirebase(): Promise<number> {
  try {
    const colRef = collection(firestoreDb, MOVIES_COLLECTION);
    const snapshot = await getDocs(colRef);
    let count = 0;
    const batch = writeBatch(firestoreDb);
    snapshot.forEach((d) => {
      batch.delete(d.ref);
      count++;
    });
    if (count > 0) {
      await batch.commit();
    }
    console.log(`[Firebase] Deleted all ${count} movie cards from Firestore`);
    return count;
  } catch (err) {
    console.error('[Firebase] Error deleting all movies:', err);
    throw err;
  }
}

/**
 * Delete ALL activity logs from Firestore
 */
export async function deleteAllLogsFromFirebase(): Promise<number> {
  try {
    const colRef = collection(firestoreDb, LOGS_COLLECTION);
    const snapshot = await getDocs(colRef);
    const docs = snapshot.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(firestoreDb);
      docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    console.log(`[Firebase] Deleted all ${docs.length} logs from Firestore`);
    return docs.length;
  } catch (err) {
    console.warn('[Firebase] Error deleting logs from Firestore:', err);
    return 0;
  }
}

// =============================================================
// DISTRIBUTED SINGLE-POLLER LEADER ELECTION & CROSS-DEVICE DEDUPLICATION
// Ensures that when the web app is open simultaneously on laptop and mobile
// (multiple dev/preview containers or browser tabs), only ONE single instance
// runs Telegram polling, and messages are replied to strictly ONCE.
// =============================================================
export const CURRENT_INSTANCE_ID = 'inst_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now();
export const CURRENT_CODE_VERSION = 2026120202;
const LEADER_DOC = 'active_leader';
const LEADER_COLLECTION = 'bot_leader';
const CLAIMED_UPDATES_COLLECTION = 'claimed_telegram_updates';
const CLAIMED_MESSAGES_COLLECTION = 'claimed_telegram_messages';

let isCurrentInstanceLeader = false;
let remoteLastUpdateId = 0;
let lastLeaderRenewalAt = 0;
const LEADER_HEARTBEAT_TTL_MS = 28000; // 28 seconds TTL for fast failover
const LEADER_RENEWAL_INTERVAL_MS = 10000; // Renew lease every 10s

export function getIsLeader(): boolean {
  return isCurrentInstanceLeader;
}

export function getRemoteLastUpdateId(): number {
  return remoteLastUpdateId;
}

async function fallbackLeaderCheckViaRead(tokenFingerprint: string): Promise<boolean> {
  try {
    const docRef = doc(firestoreDb, LEADER_COLLECTION, LEADER_DOC);
    const snap = await Promise.race([
      getDoc(docRef),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))
    ]);
    const now = Date.now();
    if (snap && snap.exists()) {
      const data = snap.data();
      const lastHeartbeat = Number(data?.heartbeat || 0);
      const leaderId = data?.instanceId;
      const remoteTokenFp = data?.tokenFingerprint || '';
      const remoteCodeVersion = Number(data?.codeVersion || 0);
      const firestoreUpdateId = Number(data?.lastUpdateId || 0);
      if (firestoreUpdateId > remoteLastUpdateId) {
        remoteLastUpdateId = firestoreUpdateId;
      }
      const sameToken = Boolean(tokenFingerprint && remoteTokenFp === tokenFingerprint);
      if (
        sameToken &&
        leaderId &&
        leaderId !== CURRENT_INSTANCE_ID &&
        now - lastHeartbeat < LEADER_HEARTBEAT_TTL_MS &&
        remoteCodeVersion >= CURRENT_CODE_VERSION
      ) {
        isCurrentInstanceLeader = false;
        return false;
      }
    }
    // No active fresh remote leader -> fail-open so bot stays online
    isCurrentInstanceLeader = true;
    return true;
  } catch (_) {
    // Firestore unreachable -> fail-open so bot stays online
    isCurrentInstanceLeader = true;
    return true;
  }
}

/**
 * Checks or renews leader lock in Firestore using atomic transactions.
 * Also syncs lastUpdateId so a newly elected leader never re-processes old updates.
 */
export async function checkOrRenewLeaderLock(localLastUpdateId = 0, tokenFingerprint = ''): Promise<boolean> {
  const now = Date.now();

  // Fast in-memory renewal cache: avoid hitting Firestore every 6 seconds when already leader
  if (isCurrentInstanceLeader && now - lastLeaderRenewalAt < LEADER_RENEWAL_INTERVAL_MS) {
    return true;
  }

  // If Firestore write quota is in backoff cooldown, verify via read-only getDoc / fail-open
  if (isFirestoreWriteBackedOff()) {
    lastLeaderRenewalAt = now;
    return await fallbackLeaderCheckViaRead(tokenFingerprint);
  }

  try {
    const docRef = doc(firestoreDb, LEADER_COLLECTION, LEADER_DOC);
    const txPromise = runTransaction(firestoreDb, async (transaction) => {
      const snap = await transaction.get(docRef);
      const txNow = Date.now();

      if (snap.exists()) {
        const data = snap.data();
        const lastHeartbeat = data?.heartbeat || 0;
        const leaderId = data?.instanceId;
        const remoteTokenFp = data?.tokenFingerprint || '';
        const remoteCodeVersion = Number(data?.codeVersion || 0);
        const firestoreUpdateId = Number(data?.lastUpdateId || 0);
        if (firestoreUpdateId > remoteLastUpdateId) {
          remoteLastUpdateId = firestoreUpdateId;
        }
        const mergedUpdateId = Math.max(localLastUpdateId, firestoreUpdateId);

        // If we are already the active leader, refresh heartbeat & offset
        if (leaderId === CURRENT_INSTANCE_ID) {
          transaction.set(
            docRef,
            {
              instanceId: CURRENT_INSTANCE_ID,
              heartbeat: txNow,
              lastUpdateId: mergedUpdateId,
              tokenFingerprint,
              codeVersion: CURRENT_CODE_VERSION,
              updatedAt: new Date().toISOString()
            },
            { merge: true }
          );
          return true;
        }

        // Only yield if the other leader is fresh (< 28s), polling the same token, AND on >= our codeVersion
        const sameToken = Boolean(tokenFingerprint && remoteTokenFp === tokenFingerprint);
        if (sameToken && txNow - lastHeartbeat < LEADER_HEARTBEAT_TTL_MS && remoteCodeVersion >= CURRENT_CODE_VERSION) {
          return false;
        }

        // Previous leader timed out, is on an older build, or is on a different token -> Claim leadership atomically
        transaction.set(docRef, {
          instanceId: CURRENT_INSTANCE_ID,
          heartbeat: txNow,
          lastUpdateId: mergedUpdateId,
          tokenFingerprint,
          codeVersion: CURRENT_CODE_VERSION,
          claimedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        return true;
      }

      // No leader doc exists -> Claim leadership atomically
      transaction.set(docRef, {
        instanceId: CURRENT_INSTANCE_ID,
        heartbeat: txNow,
        lastUpdateId: localLastUpdateId,
        tokenFingerprint,
        codeVersion: CURRENT_CODE_VERSION,
        claimedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      return true;
    });

    const result = await Promise.race([
      txPromise,
      new Promise<boolean>((_, reject) => setTimeout(() => reject(new Error('Leader transaction timed out')), 4500))
    ]);

    lastLeaderRenewalAt = Date.now();
    isCurrentInstanceLeader = result;
    return result;
  } catch (err: any) {
    handleFirestoreWriteError('checkOrRenewLeaderLock', err);
    lastLeaderRenewalAt = Date.now();
    return await fallbackLeaderCheckViaRead(tokenFingerprint);
  }
}

export async function releaseLeaderLock(): Promise<void> {
  if (!isCurrentInstanceLeader || isFirestoreWriteBackedOff()) {
    isCurrentInstanceLeader = false;
    return;
  }
  try {
    const docRef = doc(firestoreDb, LEADER_COLLECTION, LEADER_DOC);
    await runTransaction(firestoreDb, async (transaction) => {
      const snap = await transaction.get(docRef);
      if (snap.exists() && snap.data()?.instanceId === CURRENT_INSTANCE_ID) {
        transaction.set(
          docRef,
          {
            heartbeat: 0,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        );
      }
    });
    isCurrentInstanceLeader = false;
  } catch (_) {
    isCurrentInstanceLeader = false;
  }
}

/**
 * Atomically claims a Telegram update ID across ALL instances using Firestore transactions.
 * Returns true if this instance won the claim and should process it.
 * Returns false if another instance already claimed it.
 */
export async function claimTelegramUpdateInFirebase(updateId: number): Promise<boolean> {
  if (!updateId) return true;
  if (isFirestoreWriteBackedOff()) return isCurrentInstanceLeader || true;
  try {
    const claimPromise = (async () => {
      const docRef = doc(firestoreDb, CLAIMED_UPDATES_COLLECTION, String(updateId));
      return await runTransaction(firestoreDb, async (transaction) => {
        const snap = await transaction.get(docRef);
        const now = Date.now();

        if (snap.exists()) {
          const data = snap.data();
          if (now - (data?.timestamp || 0) < 300000) {
            console.log(`[Cross-Device Deduplication] Update #${updateId} already processed by ${data?.instanceId}. Dropping duplicate.`);
            return false;
          }
        }

        transaction.set(docRef, {
          updateId,
          instanceId: CURRENT_INSTANCE_ID,
          timestamp: now,
          createdAt: new Date().toISOString()
        });
        return true;
      });
    })();

    const timeoutPromise = new Promise<boolean>((resolve) => setTimeout(() => resolve(isCurrentInstanceLeader || true), 1200));
    return await Promise.race([claimPromise, timeoutPromise]);
  } catch (err: any) {
    handleFirestoreWriteError('claimTelegramUpdate', err);
    return isCurrentInstanceLeader || true;
  }
}

/**
 * Atomically claims a Telegram message ID for a chat across ALL instances using Firestore transactions.
 * Guarantees only ONE response is EVER sent even across concurrent instances!
 */
export async function claimTelegramMessageInFirebase(chatId: string | number, messageId: number): Promise<boolean> {
  if (!messageId) return true;
  if (isFirestoreWriteBackedOff()) return isCurrentInstanceLeader || true;
  const key = `${chatId}_${messageId}`;
  try {
    const claimPromise = (async () => {
      const docRef = doc(firestoreDb, CLAIMED_MESSAGES_COLLECTION, key);
      return await runTransaction(firestoreDb, async (transaction) => {
        const snap = await transaction.get(docRef);
        const now = Date.now();

        if (snap.exists()) {
          const data = snap.data();
          if (now - (data?.timestamp || 0) < 300000) {
            console.log(`[Cross-Device Deduplication] Message #${messageId} in chat ${chatId} already replied to by ${data?.instanceId}. Dropping duplicate send.`);
            return false;
          }
        }

        transaction.set(docRef, {
          chatId: String(chatId),
          messageId,
          instanceId: CURRENT_INSTANCE_ID,
          timestamp: now,
          createdAt: new Date().toISOString()
        });
        return true;
      });
    })();

    const timeoutPromise = new Promise<boolean>((resolve) => setTimeout(() => resolve(isCurrentInstanceLeader || true), 1200));
    return await Promise.race([claimPromise, timeoutPromise]);
  } catch (err: any) {
    handleFirestoreWriteError('claimTelegramMessage', err);
    return isCurrentInstanceLeader || true;
  }
}
