import fs from 'fs';
import path from 'path';
import { MovieItem, BotSubscriber, BroadcastNotification, BotLogItem, BotConfig } from '../src/types.js';
import { INITIAL_MOVIES, INITIAL_SUBSCRIBERS, INITIAL_BROADCASTS } from './defaultData.js';
import {
  getMoviesFromFirebase,
  saveMovieToFirebase,
  deleteMovieFromFirebase,
  deleteAllMoviesFromFirebase,
  saveLogToFirebase,
  deleteLogFromFirebase,
  deleteAllLogsFromFirebase,
  getLogsFromFirebase,
  saveSubscriberToFirebase,
  deleteSubscriberFromFirebase,
  getSubscribersFromFirebase,
  saveSimulatorMessageToFirebase,
  getSimulatorMessagesFromFirebase,
  clearSimulatorMessagesFromFirebase,
  saveConfigToFirebase,
  getConfigFromFirebase,
  saveBroadcastToFirebase,
  deleteBroadcastFromFirebase,
  getBroadcastsFromFirebase
} from './firebaseDb.js';

const DATA_DIR = path.join(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'bot_data.json');

export interface SimulatorMessageItem {
  id: string;
  sender: 'user' | 'bot';
  text?: string;
  caption?: string;
  movie?: MovieItem;
  buttons?: Array<{ text: string; action?: string; url?: string }>;
  timestamp: string;
  createdAt?: string;
}

export interface AppData {
  config: BotConfig;
  movies: MovieItem[];
  deletedMovieIds?: string[];
  deletedBroadcastIds?: string[];
  subscribers: BotSubscriber[];
  broadcasts: BroadcastNotification[];
  logs: BotLogItem[];
  simulatorMessages: SimulatorMessageItem[];
}

export const ACTIVE_BOT_TOKEN = '8683330388:AAEnDhGuYG9FGj6VjHMCNeNDMZNuiExeYCw';

const REVOKED_TOKENS = new Set<string>([
  '8638779120:AAF9W4hY2M1b5T0cR8xL3kP9nQ2vZ6mW1pQ',
  '8683330388:AAGihjpK44wgRGjBVM05jsnZHa2YTz3v77M'
]);

function resolveActiveToken(candidate?: string): string {
  const envToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (envToken && !REVOKED_TOKENS.has(envToken) && !envToken.startsWith('8638779120:')) {
    return envToken;
  }
  const trimmed = (candidate || '').trim();
  if (!trimmed || REVOKED_TOKENS.has(trimmed) || trimmed.startsWith('8638779120:')) {
    return ACTIVE_BOT_TOKEN;
  }
  return trimmed;
}

export function isUnreachablePreviewUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return true;
  const lower = url.trim().toLowerCase();
  if (!lower) return true;
  return (
    lower.includes('ais-dev-') ||
    lower.includes('ais-pre-') ||
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('0.0.0.0')
  );
}

// In-memory set of permanently deleted movie IDs and broadcast IDs
export const deletedMovieIdsSet = new Set<string>();
export const deletedBroadcastIdsSet = new Set<string>();

const defaultData: AppData = {
  config: {
    token: ACTIVE_BOT_TOKEN,
    isPolling: true,
    autoWelcome: true,
    welcomeMessage: '🎬 <b>Welcome to DETFLIX!</b>\n\n🍿 Yahan aapko sabhi latest Movies, Web Series, J, K, C Drama aur Anime ke direct download links milenge.\n\n🔍 <i>Bas kisi bhi film ya series ka naam likhkar bhejein!</i>\n\n📅 <i>Aap saal ke hisaab se bhi khoj sakte hain: /2026, /2025 ya /years</i>',
    notFoundMessage: 'owner ke pass milega :- @movie8u\n\nAapki request admin tak bhej di gayi hai. Aap neeche category chun kar hamare catalog ke titles browse kar sakte hain:',
    helpMessage: 'ℹ️ <b>Movie & J, K, C Drama Bot Help Guide</b>\n\n1. <b>Direct Search:</b> Bas kisi bhi movie, series ya drama ka naam likhkar bhejein (e.g. <code>Pushpa 2</code>, <code>Stranger Things</code>).\n\n2. <b>Year-wise Browse:</b> Saal ke hisaab se sabhi titles dekhne ke liye command bhejein:\n• <code>/start 2026</code> ya <code>/2026</code>\n• <code>/start 2025</code> ya <code>/2025</code>\n• <code>/years</code> - Sabhi available release years list\n\n3. <b>Categories:</b> Catalog se Movies, Web Series, J, K, C Drama aur Anime browse karein.\n\n4. <b>Not Found:</b> Agar koi title na mile, to request admin tak pahunch jati hai ya owner (@movie8u) se contact karein.',
    trendingMessage: '🔥 <b>Today\'s Trending Movies & Series:</b>\n\nNeeche aaj ki sabse popular films aur series di gayi hain:',
    yearMessageTemplate: '📅 <b>DETFLIX {year} Collection ({count} Titles):</b>\n\nNeeche <b>{year}</b> me release hue sabhi Movies, Web Series, Anime aur Drama diye gaye hain.\n\nDirect download links paane ke liye kisi bhi title par click karein:',
    yearsListMessage: '📅 <b>Browse By Release Year:</b>\n\nNeeche diye gaye kisi bhi saal (Year) par click karein aur us saal ki sabhi Movies, Series, Anime aur Drama ek click me dekhein:',
    customCommands: [],
    autoNotifyOnNewContent: true,
    sendNotFoundMessage: false,
    defaultGroupId: -1003817376730,
    defaultGroupTitle: 'DETFLIX - GROUP - all movie series anime',
    blockedChatIds: [],
    blockedMessage: '🚫 <b>Aapka account block kar diya gaya hai!</b>\n\n<b>Unblock premium</b>\n10rs - 1.month\n20rs - 2.month\n50rs - 6.month\n100rs - 1.year-1month free\n\n🔓 <b>Unblock karwane ke liye owner se contact karein:</b>\n👤 <b>Owner:</b> @movie8u\n👤 <b>Owner / Admin:</b> @DETFLIX_Tv',
    allowForward: true,
    forwardDisabledChatIds: [],
    forwardEnabledChatIds: [],
    isWebhookEnabled: false,
    webhookUrl: '',
    botInfo: null
  },
  movies: [],
  subscribers: INITIAL_SUBSCRIBERS,
  broadcasts: INITIAL_BROADCASTS,
  logs: [],
  simulatorMessages: [
    {
      id: 'init-1',
      sender: 'bot',
      text: '🎬 <b>Welcome to DETFLIX!</b>\n\n🍿 Yahan aapko sabhi latest Movies, Web Series, J, K, C Drama aur Anime ke direct download links milenge.\n\n🔍 <i>Bas kisi bhi movie ya series ka naam likhkar bhejein!</i>',
      buttons: [
        { text: '🎬 Movie', action: 'cat_movie' },
        { text: '🎭 J, K, C Drama', action: 'cat_kdrama' },
        { text: '⛩️ Anime', action: 'cat_anime' },
        { text: '📺 Series', action: 'cat_series' }
      ],
      timestamp: '12:00 PM',
      createdAt: new Date().toISOString()
    }
  ]
};

let memoryData: AppData = defaultData;
let isFirestoreSynced = false;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    } catch (e) {
      console.warn('Could not create data dir:', e);
    }
  }
}

export function loadData(): AppData {
  ensureDataDir();
  try {
    if (fs.existsSync(DATA_FILE)) {
      const content = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(content);
      const rawSubscribers = parsed.subscribers || defaultData.subscribers;
      // Strip out any simulated test users and negative group IDs from subscribers
      const realSubscribers = rawSubscribers
        .filter(
          (s: any) =>
            !String(s.chatId).startsWith('SIM') &&
            !String(s.chatId).startsWith('-') &&
            Number(s.chatId) > 0 &&
            !(s.firstName && s.firstName.toLowerCase().includes('simulated')) &&
            !(s.username && s.username.toLowerCase().includes('simulated'))
        )
        .map((s: any) => ({
          ...s,
          photoUrl: s.photoUrl || `/api/avatar/${s.chatId}?name=${encodeURIComponent(s.firstName || 'User')}`
        }));

      const isWh = Boolean(
        parsed.config?.isWebhookEnabled &&
        parsed.config?.webhookUrl &&
        !isUnreachablePreviewUrl(parsed.config.webhookUrl)
      );
      const loadedConfig = {
        ...defaultData.config,
        ...parsed.config,
        token: resolveActiveToken(parsed.config?.token),
        isWebhookEnabled: isWh,
        webhookUrl: isWh ? parsed.config.webhookUrl : '',
        isPolling: !isWh
      };
      loadedConfig.sendNotFoundMessage = false;
      if (!loadedConfig.defaultGroupId) {
        loadedConfig.defaultGroupId = -1003817376730;
      }
      if (!loadedConfig.defaultGroupTitle) {
        loadedConfig.defaultGroupTitle = 'DETFLIX - GROUP - all movie series anime';
      }
      if (!loadedConfig.notFoundMessage || !loadedConfig.notFoundMessage.toLowerCase().includes('@movie8u')) {
        loadedConfig.notFoundMessage = 'owner ke pass milega :- @movie8u\n\nAapki request admin tak bhej di gayi hai. Aap neeche category chun kar hamare catalog ke titles browse kar sakte hain:';
      } else {
        loadedConfig.notFoundMessage = loadedConfig.notFoundMessage
          .replace(/⚠️\s*<b>Movie nahi mili!<\/b>\s*/gi, '')
          .replace(/⚠️\s*<b>nahi mili!?<\/b>\s*/gi, '')
          .replace(/⚠️\s*Movie nahi mili!\s*/gi, '')
          .replace(/Movie nahi mili!\s*/gi, '')
          .replace(/nahi mili!?\s*/gi, '')
          .replace(/not found!?\s*/gi, '')
          .trim();
      }
      if (!loadedConfig.helpMessage) {
        loadedConfig.helpMessage = defaultData.config.helpMessage;
      }
      if (!loadedConfig.trendingMessage) {
        loadedConfig.trendingMessage = defaultData.config.trendingMessage;
      }
      if (!loadedConfig.yearMessageTemplate) {
        loadedConfig.yearMessageTemplate = defaultData.config.yearMessageTemplate;
      }
      if (!loadedConfig.yearsListMessage) {
        loadedConfig.yearsListMessage = defaultData.config.yearsListMessage;
      }
      if (!Array.isArray(loadedConfig.customCommands)) {
        loadedConfig.customCommands = [];
      }
      if (!Array.isArray(loadedConfig.blockedChatIds)) {
        loadedConfig.blockedChatIds = [];
      }
      if (typeof loadedConfig.allowForward !== 'boolean') {
        loadedConfig.allowForward = true;
      }
      if (!Array.isArray(loadedConfig.forwardDisabledChatIds)) {
        loadedConfig.forwardDisabledChatIds = [];
      }
      if (!Array.isArray(loadedConfig.forwardEnabledChatIds)) {
        loadedConfig.forwardEnabledChatIds = [];
      }
      if (!loadedConfig.blockedMessage || !loadedConfig.blockedMessage.includes('Unblock premium')) {
        loadedConfig.blockedMessage = defaultData.config.blockedMessage;
      }

      const simMsgs = (Array.isArray(parsed.simulatorMessages) && parsed.simulatorMessages.length > 0
        ? parsed.simulatorMessages
        : defaultData.simulatorMessages).map((m: any) => ({
          ...m,
          buttons: Array.isArray(m.buttons)
            ? m.buttons.map((b: any) => (b.text === '🎭 kDrama' ? { ...b, text: '🎭 J, K, C Drama' } : b))
            : m.buttons
        }));

      // Load persistent deleted movie IDs & broadcast IDs
      if (Array.isArray(parsed.deletedMovieIds)) {
        parsed.deletedMovieIds.forEach((id: string) => {
          if (id) deletedMovieIdsSet.add(id);
        });
      }
      if (Array.isArray(parsed.deletedBroadcastIds)) {
        parsed.deletedBroadcastIds.forEach((id: string) => {
          if (id) deletedBroadcastIdsSet.add(id);
        });
      }
      if (Array.isArray(loadedConfig.deletedBroadcastIds)) {
        loadedConfig.deletedBroadcastIds.forEach((id: string) => {
          if (id) deletedBroadcastIdsSet.add(id);
        });
      }

      let loadedMovies: MovieItem[] = (Array.isArray(parsed.movies) ? parsed.movies : [])
        .filter((m: any) => m && m.id && !deletedMovieIdsSet.has(m.id))
        .map((m: any) => ({
          ...m,
          code: m.code || (m.id ? m.id.replace(/^m-/, '') : String(Date.now()))
        }));

      loadedMovies.sort((a, b) => {
        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        if (timeA !== timeB) return timeB - timeA;
        const numA = Number((a.id || '').replace(/\D/g, '')) || 0;
        const numB = Number((b.id || '').replace(/\D/g, '')) || 0;
        return numB - numA;
      });

      const clearedAtMs = loadedConfig.logsClearedAt ? new Date(loadedConfig.logsClearedAt).getTime() : 0;
      const loadedBroadcasts = (Array.isArray(parsed.broadcasts) ? parsed.broadcasts : defaultData.broadcasts)
        .filter((b: any) => b && b.id && !deletedBroadcastIdsSet.has(b.id));
      const loadedLogs = (Array.isArray(parsed.logs) ? parsed.logs : [])
        .filter((l: any) => {
          if (!l) return false;
          if (clearedAtMs > 0) {
            const ts = new Date(l.timestamp || 0).getTime();
            if (!ts || ts <= clearedAtMs) return false;
          }
          return true;
        })
        .map((l: any) => ({
          ...l,
          photoUrl: l.photoUrl || (l.senderUserId || l.chatId ? `/api/avatar/${l.senderUserId || l.chatId}?name=${encodeURIComponent(l.userName || 'User')}` : undefined)
        }));

      memoryData = {
        config: loadedConfig, // Ensure isPolling defaults to true so bot is all time live!
        movies: loadedMovies,
        deletedMovieIds: Array.from(deletedMovieIdsSet),
        deletedBroadcastIds: Array.from(deletedBroadcastIdsSet),
        subscribers: realSubscribers,
        broadcasts: loadedBroadcasts,
        logs: loadedLogs,
        simulatorMessages: simMsgs
      };
      return memoryData;
    }
  } catch (err) {
    console.error('Error reading bot_data.json, using default:', err);
  }
  saveData(defaultData);
  return defaultData;
}

let lastMoviesSyncTime = 0;
const MOVIES_SYNC_INTERVAL_MS = 30000; // 30 seconds cache window

/**
 * Returns latest movies, syncing with Firestore if cache is stale or forced
 */
export async function getFreshMovies(force = false): Promise<MovieItem[]> {
  const now = Date.now();
  if (force || now - lastMoviesSyncTime > MOVIES_SYNC_INTERVAL_MS) {
    try {
      const firebaseMovies = await getMoviesFromFirebase();
      if (Array.isArray(firebaseMovies)) {
        // Filter out any movie in deletedMovieIdsSet
        const activeMovies = firebaseMovies.filter(m => m && m.id && !deletedMovieIdsSet.has(m.id));

        // Purge any movies that still linger in Firestore after deletion
        for (const m of firebaseMovies) {
          if (m && m.id && deletedMovieIdsSet.has(m.id)) {
            deleteMovieFromFirebase(m.id).catch(() => {});
          }
        }

        memoryData.movies = activeMovies.sort((a, b) => {
          const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          if (timeA !== timeB) return timeB - timeA;
          const numA = Number((a.id || '').replace(/\D/g, '')) || 0;
          const numB = Number((b.id || '').replace(/\D/g, '')) || 0;
          return numB - numA;
        });
        memoryData.deletedMovieIds = Array.from(deletedMovieIdsSet);
        saveData(memoryData);
      }
      lastMoviesSyncTime = now;
    } catch (e) {
      console.warn('[getFreshMovies Warning]:', e);
    }
  }
  return memoryData.movies;
}

let lastConfigSyncTime = 0;
const CONFIG_SYNC_INTERVAL_MS = 5000; // 5 seconds cache window for rapid forward/block sync

/**
 * Returns latest bot config, syncing blockedChatIds and critical fields with Firestore
 */
export async function getFreshConfig(force = false): Promise<BotConfig> {
  const now = Date.now();
  if (force || now - lastConfigSyncTime > CONFIG_SYNC_INTERVAL_MS) {
    try {
      const firebaseConfig = await getConfigFromFirebase();
      if (firebaseConfig) {
        if (Array.isArray(firebaseConfig.blockedChatIds)) {
          memoryData.config.blockedChatIds = firebaseConfig.blockedChatIds;
        }
        if (typeof firebaseConfig.allowForward === 'boolean') {
          memoryData.config.allowForward = firebaseConfig.allowForward;
        }
        if (Array.isArray(firebaseConfig.forwardDisabledChatIds)) {
          memoryData.config.forwardDisabledChatIds = firebaseConfig.forwardDisabledChatIds;
        }
        if (Array.isArray(firebaseConfig.forwardEnabledChatIds)) {
          memoryData.config.forwardEnabledChatIds = firebaseConfig.forwardEnabledChatIds;
        }
        if (firebaseConfig.blockedMessage) {
          memoryData.config.blockedMessage = firebaseConfig.blockedMessage;
        }
        const resolvedToken = resolveActiveToken(firebaseConfig.token);
        memoryData.config.token = resolvedToken;
        if (!firebaseConfig.token || firebaseConfig.token !== resolvedToken) {
          saveConfigToFirebase({ ...memoryData.config, token: resolvedToken }).catch(() => {});
        }
        if (typeof firebaseConfig.defaultGroupId !== 'undefined') {
          memoryData.config.defaultGroupId = firebaseConfig.defaultGroupId;
        }
        if (firebaseConfig.defaultGroupTitle) {
          memoryData.config.defaultGroupTitle = firebaseConfig.defaultGroupTitle;
        }
        if (firebaseConfig.logsClearedAt) {
          const localClearedMs = memoryData.config.logsClearedAt ? new Date(memoryData.config.logsClearedAt).getTime() : 0;
          const remoteClearedMs = new Date(firebaseConfig.logsClearedAt).getTime();
          if (remoteClearedMs > localClearedMs) {
            memoryData.config.logsClearedAt = firebaseConfig.logsClearedAt;
            memoryData.logs = memoryData.logs.filter(l => {
              const ts = new Date(l.timestamp || 0).getTime();
              return ts > remoteClearedMs;
            });
          }
        }
        if (Array.isArray(firebaseConfig.deletedBroadcastIds)) {
          firebaseConfig.deletedBroadcastIds.forEach((id: string) => {
            if (id) deletedBroadcastIdsSet.add(id);
          });
          memoryData.deletedBroadcastIds = Array.from(deletedBroadcastIdsSet);
          memoryData.config.deletedBroadcastIds = memoryData.deletedBroadcastIds;
          memoryData.broadcasts = memoryData.broadcasts.filter(b => b && b.id && !deletedBroadcastIdsSet.has(b.id));
        }
      }
      lastConfigSyncTime = now;
    } catch (e) {
      console.warn('[getFreshConfig Warning]:', e);
    }
  }
  return memoryData.config;
}

/**
 * Initial sync with Firebase Firestore on server start
 */
export async function syncFromFirebase(): Promise<void> {
  try {
    const firebaseMovies = await getMoviesFromFirebase();
    console.log(`[Firebase Store Sync] Found ${firebaseMovies.length} movies in Firestore`);
    if (Array.isArray(firebaseMovies)) {
      const activeMovies = firebaseMovies.filter(m => m && m.id && !deletedMovieIdsSet.has(m.id));
      for (const m of firebaseMovies) {
        if (m && m.id && deletedMovieIdsSet.has(m.id)) {
          deleteMovieFromFirebase(m.id).catch(() => {});
        }
      }
      memoryData.movies = activeMovies.sort((a, b) => {
        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        if (timeA !== timeB) return timeB - timeA;
        const numA = Number((a.id || '').replace(/\D/g, '')) || 0;
        const numB = Number((b.id || '').replace(/\D/g, '')) || 0;
        return numB - numA;
      });
      lastMoviesSyncTime = Date.now();
    }

    const firebaseSubs = await getSubscribersFromFirebase();
    console.log(`[Firebase Store Sync] Found ${firebaseSubs.length} subscribers in Firestore`);
    if (firebaseSubs.length > 0) {
      const subMap = new Map<string, any>();
      // Populate with Firestore subscribers
      for (const sub of firebaseSubs) {
        const cId = String(sub.chatId || '');
        if (!cId || cId.startsWith('SIM') || (sub.firstName && sub.firstName.toLowerCase().includes('simulated'))) {
          continue;
        }
        const existing = subMap.get(cId);
        if (!existing) {
          subMap.set(cId, sub);
        } else {
          const existingTime = new Date(existing.lastActive || existing.joinedAt || 0).getTime();
          const newTime = new Date(sub.lastActive || sub.joinedAt || 0).getTime();
          if (newTime >= existingTime) {
            subMap.set(cId, {
              ...existing,
              ...sub,
              requestCount: Math.max(existing.requestCount || 1, sub.requestCount || 1)
            });
          }
        }
      }

      // Retain any existing in-memory subscribers not in firestore
      for (const sub of memoryData.subscribers) {
        const cId = String(sub.chatId || '');
        if (cId && !cId.startsWith('SIM') && !subMap.has(cId)) {
          subMap.set(cId, sub);
        }
      }

      memoryData.subscribers = Array.from(subMap.values());
    }

    // Fetch config first so logsClearedAt and deletedBroadcastIds are enforced before syncing logs & broadcasts
    const firebaseConfig = await getConfigFromFirebase();
    const localClearedMs = memoryData.config.logsClearedAt ? new Date(memoryData.config.logsClearedAt).getTime() : 0;
    const remoteClearedMs = firebaseConfig?.logsClearedAt ? new Date(firebaseConfig.logsClearedAt).getTime() : 0;
    const effectiveClearedMs = Math.max(localClearedMs, remoteClearedMs);
    const effectiveClearedIso = effectiveClearedMs > 0 ? new Date(effectiveClearedMs).toISOString() : undefined;

    if (Array.isArray(firebaseConfig?.deletedBroadcastIds)) {
      firebaseConfig.deletedBroadcastIds.forEach((id: string) => {
        if (id) deletedBroadcastIdsSet.add(id);
      });
    }
    const mergedDeletedBroadcastIds = Array.from(deletedBroadcastIdsSet);

    const resolvedSyncToken = resolveActiveToken(firebaseConfig?.token || memoryData.config.token);
    const mergedWebhookUrl = (firebaseConfig?.webhookUrl || memoryData.config.webhookUrl || '').trim();
    const hasValidRemoteWebhook = Boolean(
      (firebaseConfig?.isWebhookEnabled ?? memoryData.config.isWebhookEnabled) &&
      mergedWebhookUrl &&
      !isUnreachablePreviewUrl(mergedWebhookUrl)
    );

    memoryData.config = {
      ...memoryData.config,
      ...(firebaseConfig || {}),
      token: resolvedSyncToken,
      isWebhookEnabled: hasValidRemoteWebhook,
      webhookUrl: hasValidRemoteWebhook ? mergedWebhookUrl : '',
      isPolling: !hasValidRemoteWebhook,
      allowForward: typeof firebaseConfig?.allowForward === 'boolean'
        ? firebaseConfig.allowForward
        : (memoryData.config.allowForward !== false),
      forwardDisabledChatIds: Array.isArray(firebaseConfig?.forwardDisabledChatIds)
        ? firebaseConfig.forwardDisabledChatIds
        : (Array.isArray(memoryData.config.forwardDisabledChatIds) ? memoryData.config.forwardDisabledChatIds : []),
      forwardEnabledChatIds: Array.isArray(firebaseConfig?.forwardEnabledChatIds)
        ? firebaseConfig.forwardEnabledChatIds
        : (Array.isArray(memoryData.config.forwardEnabledChatIds) ? memoryData.config.forwardEnabledChatIds : []),
      ...(effectiveClearedIso ? { logsClearedAt: effectiveClearedIso } : {}),
      deletedBroadcastIds: mergedDeletedBroadcastIds
    };
    memoryData.deletedBroadcastIds = mergedDeletedBroadcastIds;
    if (!firebaseConfig || firebaseConfig.token !== resolvedSyncToken) {
      saveConfigToFirebase(memoryData.config).catch(() => {});
    }

    const firebaseLogs = await getLogsFromFirebase();
    if (firebaseLogs && firebaseLogs.length > 0) {
      console.log(`[Firebase Store Sync] Found ${firebaseLogs.length} activity logs in Firestore`);
      const logMap = new Map<string, any>();
      for (const l of firebaseLogs) {
        if (!l.id) continue;
        const ts = new Date(l.timestamp || l.createdAt || 0).getTime();
        if (effectiveClearedMs > 0 && (!ts || ts <= effectiveClearedMs)) {
          deleteLogFromFirebase(l.id).catch(() => {});
          continue;
        }
        logMap.set(l.id, l);
      }
      for (const l of memoryData.logs) {
        if (!l.id || logMap.has(l.id)) continue;
        const ts = new Date(l.timestamp || 0).getTime();
        if (effectiveClearedMs > 0 && (!ts || ts <= effectiveClearedMs)) {
          continue;
        }
        logMap.set(l.id, l);
      }
      memoryData.logs = Array.from(logMap.values()).sort((a, b) => {
        return new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime();
      });
    } else if (effectiveClearedMs > 0) {
      memoryData.logs = memoryData.logs.filter(l => new Date(l.timestamp || 0).getTime() > effectiveClearedMs);
    }

    const firebaseSimMsgs = await getSimulatorMessagesFromFirebase();
    if (firebaseSimMsgs && firebaseSimMsgs.length > 0) {
      console.log(`[Firebase Store Sync] Found ${firebaseSimMsgs.length} simulator chat messages in Firestore`);
      memoryData.simulatorMessages = firebaseSimMsgs;
    }

    const firebaseBroadcasts = await getBroadcastsFromFirebase();
    if (firebaseBroadcasts && firebaseBroadcasts.length > 0) {
      console.log(`[Firebase Store Sync] Found ${firebaseBroadcasts.length} broadcasts in Firestore`);
      const bcMap = new Map<string, any>();
      for (const b of firebaseBroadcasts) {
        if (!b.id) continue;
        if (deletedBroadcastIdsSet.has(b.id)) {
          deleteBroadcastFromFirebase(b.id).catch(() => {});
          continue;
        }
        bcMap.set(b.id, b);
      }
      memoryData.broadcasts = Array.from(bcMap.values()).sort((a, b) => {
        return new Date(b.sentAt || 0).getTime() - new Date(a.sentAt || 0).getTime();
      });
    } else {
      memoryData.broadcasts = memoryData.broadcasts.filter(b => b && b.id && !deletedBroadcastIdsSet.has(b.id));
    }

    // Bot is all-time live (webhook on cloud host, polling otherwise)
    if (memoryData.config.token) {
      memoryData.config.isPolling = !memoryData.config.isWebhookEnabled;
    }

    saveData(memoryData);
    isFirestoreSynced = true;
  } catch (err) {
    console.warn('[Firebase Store Sync] Could not sync initially from Firestore:', err);
  }
}

let saveDataTimer: NodeJS.Timeout | null = null;
let isWritingDataFile = false;
let pendingWriteAfterCurrent = false;

async function flushDataToDisk() {
  if (isWritingDataFile) {
    pendingWriteAfterCurrent = true;
    return;
  }
  isWritingDataFile = true;
  try {
    ensureDataDir();
    await fs.promises.writeFile(DATA_FILE, JSON.stringify(memoryData), 'utf-8');
  } catch (err) {
    console.error('Error writing bot_data.json:', err);
  } finally {
    isWritingDataFile = false;
    if (pendingWriteAfterCurrent) {
      pendingWriteAfterCurrent = false;
      flushDataToDisk().catch(() => {});
    }
  }
}

export function saveData(data: AppData, immediate = false) {
  memoryData = data;
  if (immediate) {
    if (saveDataTimer) {
      clearTimeout(saveDataTimer);
      saveDataTimer = null;
    }
    ensureDataDir();
    try {
      fs.writeFileSync(DATA_FILE, JSON.stringify(data), 'utf-8');
    } catch (err) {
      console.error('Error writing bot_data.json:', err);
    }
    return;
  }

  if (!saveDataTimer) {
    saveDataTimer = setTimeout(() => {
      saveDataTimer = null;
      flushDataToDisk().catch(() => {});
    }, 300);
  }
}

export function getStore(): AppData {
  return memoryData;
}

export function getLastUpdateId(): number {
  return memoryData.config?.lastUpdateId || 0;
}

let lastSaveUpdateIdTimer: NodeJS.Timeout | null = null;
export function setLastUpdateId(id: number) {
  if (!memoryData.config) return;
  if (id > (memoryData.config.lastUpdateId || 0)) {
    memoryData.config.lastUpdateId = id;
    if (!lastSaveUpdateIdTimer) {
      lastSaveUpdateIdTimer = setTimeout(() => {
        lastSaveUpdateIdTimer = null;
        saveData(memoryData);
      }, 5000);
    }
  }
}

export async function addMovieToStore(newMovie: MovieItem): Promise<void> {
  newMovie.code = newMovie.code || newMovie.id.replace(/^m-/, '');
  newMovie.createdAt = newMovie.createdAt || new Date().toISOString();
  // Ensure un-marked from deletedMovieIdsSet
  deletedMovieIdsSet.delete(newMovie.id);
  // Filter out any existing item with same id
  memoryData.movies = memoryData.movies.filter(m => m.id !== newMovie.id);
  // Put at the very TOP
  memoryData.movies.unshift(newMovie);
  // Re-sort all movies newest first
  memoryData.movies.sort((a, b) => {
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (timeA !== timeB) return timeB - timeA;
    const numA = Number((a.id || '').replace(/\D/g, '')) || 0;
    const numB = Number((b.id || '').replace(/\D/g, '')) || 0;
    return numB - numA;
  });
  memoryData.deletedMovieIds = Array.from(deletedMovieIdsSet);
  lastMoviesSyncTime = Date.now();
  saveData(memoryData);
  // Persist to Firebase Firestore
  try {
    await saveMovieToFirebase(newMovie);
  } catch (err) {
    console.error('Failed to save movie to Firebase:', err);
  }
}

export async function updateMovieInStore(updatedMovie: MovieItem): Promise<boolean> {
  deletedMovieIdsSet.delete(updatedMovie.id);
  const index = memoryData.movies.findIndex(m => m.id === updatedMovie.id);
  if (index === -1) return false;
  memoryData.movies[index] = updatedMovie;
  memoryData.movies.sort((a, b) => {
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (timeA !== timeB) return timeB - timeA;
    const numA = Number((a.id || '').replace(/\D/g, '')) || 0;
    const numB = Number((b.id || '').replace(/\D/g, '')) || 0;
    return numB - numA;
  });
  memoryData.deletedMovieIds = Array.from(deletedMovieIdsSet);
  lastMoviesSyncTime = Date.now();
  saveData(memoryData);
  // Persist to Firebase Firestore
  try {
    await saveMovieToFirebase(updatedMovie);
  } catch (err) {
    console.error('Failed to update movie in Firebase:', err);
  }
  return true;
}

export async function deleteMovieFromStore(id: string): Promise<boolean> {
  deletedMovieIdsSet.add(id);
  const initialLen = memoryData.movies.length;
  memoryData.movies = memoryData.movies.filter(m => m.id !== id);
  memoryData.deletedMovieIds = Array.from(deletedMovieIdsSet);
  lastMoviesSyncTime = Date.now();
  saveData(memoryData);
  // Persist deletion to Firebase Firestore
  try {
    await deleteMovieFromFirebase(id);
  } catch (err) {
    console.error('Failed to delete movie from Firebase:', err);
  }
  return true;
}

export async function deleteAllMoviesFromStore(): Promise<number> {
  const count = memoryData.movies.length;
  memoryData.movies.forEach(m => {
    if (m && m.id) deletedMovieIdsSet.add(m.id);
  });
  memoryData.movies = [];
  memoryData.deletedMovieIds = Array.from(deletedMovieIdsSet);
  lastMoviesSyncTime = Date.now();
  saveData(memoryData);
  // Delete all docs from Firebase Firestore
  try {
    await deleteAllMoviesFromFirebase();
  } catch (err) {
    console.error('Failed to delete all movies from Firebase:', err);
  }
  return count;
}

/**
 * Permanently delete a specific episode from a series or drama across all qualities and Firestore
 */
export async function deleteEpisodeFromMovieInStore(movieId: string, epNum: number): Promise<{ success: boolean; movie?: MovieItem }> {
  const movie = memoryData.movies.find(m => m.id === movieId);
  if (!movie) return { success: false };

  // 1. Remove from top-level episodes
  if (Array.isArray(movie.episodes)) {
    movie.episodes = movie.episodes.filter(e => e.episode !== epNum);
  }

  // 2. Remove from all qualities episodes
  if (Array.isArray(movie.qualities)) {
    movie.qualities = movie.qualities.map(q => ({
      ...q,
      episodes: Array.isArray(q.episodes) ? q.episodes.filter(e => e.episode !== epNum) : []
    }));
  }

  lastMoviesSyncTime = Date.now();
  saveData(memoryData);

  // 3. Persist directly to Firebase Firestore
  try {
    await saveMovieToFirebase(movie);
  } catch (err) {
    console.error(`Failed to sync deleted episode ${epNum} to Firebase:`, err);
  }

  return { success: true, movie };
}

/**
 * Permanently delete an entire season from a series or drama across all qualities and Firestore
 */
export async function deleteSeasonFromMovieInStore(movieId: string, seasonNum: number): Promise<{ success: boolean; movie?: MovieItem }> {
  const movie = memoryData.movies.find(m => m.id === movieId);
  if (!movie) return { success: false };

  // 1. Remove from top-level episodes
  if (Array.isArray(movie.episodes)) {
    movie.episodes = movie.episodes.filter(e => (e.season || 1) !== seasonNum);
  }

  // 2. Remove from all qualities episodes
  if (Array.isArray(movie.qualities)) {
    movie.qualities = movie.qualities.map(q => ({
      ...q,
      episodes: Array.isArray(q.episodes) ? q.episodes.filter(e => (e.season || 1) !== seasonNum) : [],
      excludedSeasons: Array.isArray(q.excludedSeasons) ? q.excludedSeasons.filter(s => s !== seasonNum) : []
    }));
  }

  lastMoviesSyncTime = Date.now();
  saveData(memoryData);

  // 3. Persist directly to Firebase Firestore
  try {
    await saveMovieToFirebase(movie);
  } catch (err) {
    console.error(`Failed to sync deleted season ${seasonNum} to Firebase:`, err);
  }

  return { success: true, movie };
}

export function addLog(log: Omit<BotLogItem, 'id' | 'timestamp'>) {
  const store = getStore();
  let photo = log.photoUrl;
  if (!photo) {
    if (log.senderUserId && Number(log.senderUserId) > 0) {
      const matched = store.subscribers.find(s => String(s.chatId) === String(log.senderUserId));
      photo = matched?.photoUrl || `/api/avatar/${log.senderUserId}?name=${encodeURIComponent(log.userName || log.senderUserName || 'User')}`;
    } else if (log.chatId && Number(log.chatId) > 0) {
      const matched = store.subscribers.find(s => String(s.chatId) === String(log.chatId));
      photo = matched?.photoUrl || `/api/avatar/${log.chatId}?name=${encodeURIComponent(log.userName || log.senderUserName || 'User')}`;
    } else if (log.chatId && Number(log.chatId) < 0) {
      photo = `/api/avatar/${log.chatId}?name=${encodeURIComponent(log.chatTitle || log.userName || 'Group')}`;
    } else {
      photo = `/api/avatar/user?name=${encodeURIComponent(log.userName || 'User')}`;
    }
  }

  const newLog: BotLogItem = {
    id: 'log-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
    timestamp: new Date().toISOString(),
    ...log,
    photoUrl: photo
  };
  // Keep last 1000 logs so chat history is preserved
  store.logs.unshift(newLog);
  if (store.logs.length > 1000) {
    store.logs = store.logs.slice(0, 1000);
  }
  saveData(store);
  // Persist to Firestore
  saveLogToFirebase(newLog).catch(() => {});
  return newLog;
}

export async function clearAllLogs(): Promise<number> {
  const store = getStore();
  const count = store.logs.length;
  const clearedAt = new Date().toISOString();
  store.logs = [];
  store.config.logsClearedAt = clearedAt;
  saveData(store, true);
  // Wait for Firestore deletion and watermark persistence before returning
  await Promise.all([
    deleteAllLogsFromFirebase().catch((err) => {
      console.error('Failed to delete all logs from Firebase:', err);
    }),
    saveConfigToFirebase({ logsClearedAt: clearedAt }).catch((err) => {
      console.error('Failed to save logsClearedAt to Firebase:', err);
    })
  ]);
  return count;
}

export function getSimulatorMessages(): SimulatorMessageItem[] {
  const store = getStore();
  return store.simulatorMessages || [];
}

export function addSimulatorMessage(msg: SimulatorMessageItem): SimulatorMessageItem {
  const store = getStore();
  if (!store.simulatorMessages) {
    store.simulatorMessages = [];
  }
  // Ensure unique ID
  if (!msg.id) {
    msg.id = 'sim-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);
  }
  store.simulatorMessages.push(msg);
  // Keep up to 300 simulator messages
  if (store.simulatorMessages.length > 300) {
    store.simulatorMessages = store.simulatorMessages.slice(-300);
  }
  saveData(store);
  saveSimulatorMessageToFirebase(msg).catch(() => {});
  return msg;
}

export function clearSimulatorMessages(): void {
  const store = getStore();
  store.simulatorMessages = [
    {
      id: 'init-1',
      sender: 'bot',
      text: '🎬 <b>Welcome to DETFLIX!</b>\n\n🍿 Yahan aapko sabhi latest Movies, Web Series, J, K, C Drama aur Anime ke direct download links milenge.\n\n🔍 <i>Bas kisi bhi movie ya series ka naam likhkar bhejein!</i>',
      buttons: [
        { text: '🎬 Movie', action: 'cat_movie' },
        { text: '🎭 J, K, C Drama', action: 'cat_kdrama' },
        { text: '⛩️ Anime', action: 'cat_anime' },
        { text: '📺 Series', action: 'cat_series' }
      ],
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAt: new Date().toISOString()
    }
  ];
  saveData(store);
  clearSimulatorMessagesFromFirebase().catch(() => {});
}

export function registerOrUpdateSubscriber(chatId: string | number, firstName: string, username?: string, photoUrl?: string): BotSubscriber | null {
  const store = getStore();
  const cId = String(chatId);

  // STRICT GUARD: Simulator chats, tester chats, or fake preview users must NEVER be added to subscribers
  if (
    cId.startsWith('SIM') ||
    cId.includes('SIM-') ||
    cId.toLowerCase().includes('simulated') ||
    (firstName && firstName.toLowerCase().includes('simulated')) ||
    (username && username.toLowerCase().includes('simulated'))
  ) {
    return null;
  }

  // If chatId is a negative number, it is a Telegram group/supergroup - update group config instead
  if (cId.startsWith('-') || Number(cId) < 0) {
    if (!store.config.defaultGroupId || store.config.defaultGroupId !== Number(cId)) {
      store.config.defaultGroupId = Number(cId);
      if (firstName && (!store.config.defaultGroupTitle || store.config.defaultGroupTitle.includes('DETFLIX'))) {
        store.config.defaultGroupTitle = firstName;
      }
      saveData(store);
    }
    return null;
  }

  const existingIndex = store.subscribers.findIndex(s => String(s.chatId) === cId);
  const currentlyBlocked = isChatBlocked(cId);
  const existingSub = existingIndex >= 0 ? store.subscribers[existingIndex] : null;
  
  if (existingSub) {
    existingSub.firstName = firstName || existingSub.firstName;
    if (photoUrl) {
      existingSub.photoUrl = photoUrl;
    } else if (!existingSub.photoUrl) {
      existingSub.photoUrl = `/api/avatar/${cId}?name=${encodeURIComponent(existingSub.firstName || 'User')}`;
    }
    
    if (currentlyBlocked) {
      // 🚫 User is in blockedChatIds list! Keep blocked!
      existingSub.status = 'blocked';
      saveData(store);
      saveSubscriberToFirebase(existingSub).catch(() => {});
      return existingSub;
    }

    // User is NOT blocked! Mark active and record activity
    existingSub.status = 'active';
    existingSub.lastActive = new Date().toISOString();
    existingSub.requestCount = (existingSub.requestCount || 0) + 1;
    saveData(store);
    saveSubscriberToFirebase(existingSub).catch(() => {});
    return existingSub;
  } else {
    const newSub: BotSubscriber = {
      id: 'sub-' + Date.now(),
      chatId: cId,
      firstName: firstName || 'User',
      username: username || '',
      photoUrl: photoUrl || `/api/avatar/${cId}?name=${encodeURIComponent(firstName || 'User')}`,
      joinedAt: new Date().toISOString(),
      lastActive: new Date().toISOString(),
      requestCount: currentlyBlocked ? 0 : 1,
      status: currentlyBlocked ? 'blocked' : 'active'
    };
    store.subscribers.unshift(newSub);
    saveData(store);
    saveSubscriberToFirebase(newSub).catch(() => {});
    return newSub;
  }
}

export async function deleteSubscriberFromStore(id: string): Promise<boolean> {
  const store = getStore();
  const initialLen = store.subscribers.length;
  store.subscribers = store.subscribers.filter(s => s.id !== id && String(s.chatId) !== id);
  saveData(store);
  try {
    await deleteSubscriberFromFirebase(id);
  } catch (_) {}
  return store.subscribers.length < initialLen;
}

export async function deleteBroadcastFromStore(id: string): Promise<boolean> {
  const store = getStore();
  deletedBroadcastIdsSet.add(id);
  const initialLen = store.broadcasts.length;
  store.broadcasts = store.broadcasts.filter(b => b.id !== id);
  const deletedIds = Array.from(deletedBroadcastIdsSet);
  store.deletedBroadcastIds = deletedIds;
  store.config.deletedBroadcastIds = deletedIds;
  saveData(store, true);
  await Promise.all([
    deleteBroadcastFromFirebase(id).catch((err) => {
      console.warn(`[Firebase] Error deleting broadcast ${id}:`, err);
    }),
    saveConfigToFirebase({ deletedBroadcastIds: deletedIds }).catch((err) => {
      console.warn('[Firebase] Error saving deletedBroadcastIds:', err);
    })
  ]);
  return store.broadcasts.length < initialLen || initialLen >= 0;
}

/**
 * Checks whether a chat ID or user ID has been blocked by the admin.
 */
export function isChatBlocked(chatId?: string | number, senderUserId?: string | number): boolean {
  const store = getStore();
  const cId = chatId ? String(chatId).trim() : '';
  const uId = senderUserId ? String(senderUserId).trim() : '';
  const blockedList = store.config?.blockedChatIds || [];

  if (cId && blockedList.includes(cId)) return true;
  if (uId && blockedList.includes(uId)) return true;

  return false;
}

/**
 * Block or unblock a subscriber or Telegram chat ID.
 * ONLY called when admin explicitly clicks the Block/Unblock button in UI.
 */
export async function toggleChatBlock(
  idOrChatId: string | number,
  shouldBlock?: boolean
): Promise<{ success: boolean; isBlocked: boolean; subscriber?: BotSubscriber }> {
  // Sync latest config first to be 100% sure we have the latest state from Firestore
  await getFreshConfig(true);
  const store = getStore();
  const targetStr = String(idOrChatId).trim();
  if (!store.config.blockedChatIds) {
    store.config.blockedChatIds = [];
  }

  // Find subscriber by ID or chatId
  let sub = store.subscribers.find(s => s.id === targetStr || String(s.chatId) === targetStr);
  const resolvedChatId = sub ? String(sub.chatId) : targetStr;
  const subId = sub ? String(sub.id) : '';

  const currentlyBlocked = isChatBlocked(resolvedChatId);
  const newBlocked = typeof shouldBlock === 'boolean' ? shouldBlock : !currentlyBlocked;

  if (newBlocked) {
    if (!store.config.blockedChatIds.includes(resolvedChatId)) {
      store.config.blockedChatIds.push(resolvedChatId);
    }
    if (targetStr && !store.config.blockedChatIds.includes(targetStr)) {
      store.config.blockedChatIds.push(targetStr);
    }
  } else {
    // Thoroughly unblock: remove all matching IDs
    store.config.blockedChatIds = store.config.blockedChatIds.filter(
      id => id !== resolvedChatId && id !== targetStr && (!subId || id !== subId)
    );
  }

  if (sub) {
    sub.status = newBlocked ? 'blocked' : 'active';
    await saveSubscriberToFirebase(sub).catch(() => {});
  } else if (newBlocked) {
    // If not existing yet, create a subscriber placeholder with status 'blocked'
    sub = {
      id: 'sub-' + Date.now(),
      chatId: resolvedChatId,
      firstName: `User ${resolvedChatId}`,
      username: '',
      photoUrl: `/api/avatar/${resolvedChatId}?name=User`,
      joinedAt: new Date().toISOString(),
      lastActive: new Date().toISOString(),
      requestCount: 0,
      status: 'blocked'
    };
    store.subscribers.unshift(sub);
    await saveSubscriberToFirebase(sub).catch(() => {});
  }

  saveData(store);
  await saveConfigToFirebase(store.config).catch(() => {});

  return { success: true, isBlocked: newBlocked, subscriber: sub };
}

/**
 * Checks whether Telegram message forwarding is disabled (protect_content: true)
 * for a given chatId / senderUserId or globally.
 * Default is true (Forward ON).
 */
export function isForwardDisabledForChat(chatId?: string | number, senderUserId?: string | number): boolean {
  const store = getStore();
  const cId = chatId !== undefined && chatId !== null ? String(chatId).trim() : '';
  const uId = senderUserId !== undefined && senderUserId !== null ? String(senderUserId).trim() : '';
  const enabledList = store.config?.forwardEnabledChatIds || [];
  const disabledList = store.config?.forwardDisabledChatIds || [];

  if ((cId && enabledList.includes(cId)) || (uId && enabledList.includes(uId))) {
    return false;
  }
  if ((cId && disabledList.includes(cId)) || (uId && disabledList.includes(uId))) {
    return true;
  }
  return store.config?.allowForward === false;
}

/**
 * Toggle global Telegram forwarding ON or OFF across all chats.
 * Clears per-chat overrides so all chats follow the newly selected global mode.
 */
export async function toggleGlobalForward(
  allowForward?: boolean
): Promise<{
  success: boolean;
  allowForward: boolean;
  forwardDisabledChatIds: string[];
  forwardEnabledChatIds: string[];
}> {
  const store = getStore();
  const currentlyAllowed = store.config?.allowForward !== false;
  const nextAllowed = typeof allowForward === 'boolean' ? allowForward : !currentlyAllowed;

  store.config.allowForward = nextAllowed;
  store.config.forwardDisabledChatIds = [];
  store.config.forwardEnabledChatIds = [];

  saveData(store, true);
  await saveConfigToFirebase(store.config).catch(() => {});

  return {
    success: true,
    allowForward: nextAllowed,
    forwardDisabledChatIds: [],
    forwardEnabledChatIds: []
  };
}

/**
 * Toggle Telegram forwarding ON or OFF for a specific subscriber or chat ID.
 */
export async function toggleChatForward(
  idOrChatId: string | number,
  allowForward?: boolean
): Promise<{
  success: boolean;
  allowForward: boolean;
  chatId: string;
  forwardDisabledChatIds: string[];
  forwardEnabledChatIds: string[];
}> {
  const store = getStore();
  const targetStr = String(idOrChatId).trim();
  if (!Array.isArray(store.config.forwardDisabledChatIds)) {
    store.config.forwardDisabledChatIds = [];
  }
  if (!Array.isArray(store.config.forwardEnabledChatIds)) {
    store.config.forwardEnabledChatIds = [];
  }

  const sub = store.subscribers.find(s => s.id === targetStr || String(s.chatId) === targetStr);
  const resolvedChatId = sub ? String(sub.chatId).trim() : targetStr;
  const subId = sub ? String(sub.id).trim() : '';

  const currentlyDisabled = isForwardDisabledForChat(resolvedChatId);
  const nextAllowForward = typeof allowForward === 'boolean' ? allowForward : currentlyDisabled;

  // Remove existing entries for this chat from both override lists
  const matchesTarget = (id: string) => id === resolvedChatId || id === targetStr || (Boolean(subId) && id === subId);
  store.config.forwardDisabledChatIds = store.config.forwardDisabledChatIds.filter(id => !matchesTarget(id));
  store.config.forwardEnabledChatIds = store.config.forwardEnabledChatIds.filter(id => !matchesTarget(id));

  const globalAllowed = store.config?.allowForward !== false;
  if (!nextAllowForward) {
    if (globalAllowed) {
      store.config.forwardDisabledChatIds.push(resolvedChatId);
    }
  } else {
    if (!globalAllowed) {
      store.config.forwardEnabledChatIds.push(resolvedChatId);
    }
  }

  saveData(store, true);
  await saveConfigToFirebase(store.config).catch(() => {});

  return {
    success: true,
    allowForward: nextAllowForward,
    chatId: resolvedChatId,
    forwardDisabledChatIds: store.config.forwardDisabledChatIds,
    forwardEnabledChatIds: store.config.forwardEnabledChatIds
  };
}

