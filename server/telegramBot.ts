import crypto from 'crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { MovieItem, BroadcastNotification, PollVote } from '../src/types.js';
import { getStore, saveData, addLog, registerOrUpdateSubscriber, getLastUpdateId, setLastUpdateId, isChatBlocked, isForwardDisabledForChat, getFreshConfig } from './store.js';
import { checkOrRenewLeaderLock, getIsLeader, getRemoteLastUpdateId, claimTelegramUpdateInFirebase, claimTelegramMessageInFirebase, saveBroadcastToFirebase } from './firebaseDb.js';
import { GoogleGenAI } from '@google/genai';

const activeTelegramContext = new AsyncLocalStorage<{ chatId?: string | number; senderUserId?: string | number }>();

let lastUpdateId = 0;

// Initialize lastUpdateId from persistent store on startup
try {
  const initialSavedId = getLastUpdateId();
  if (initialSavedId > 0) {
    lastUpdateId = initialSavedId;
  }
} catch (_) {}

// =============================================================
// DEDUPLICATION & SINGLE-DELIVERY ENGINE
// Guarantees bot messages are delivered EXACTLY ONCE, never duplicated or triplicated
// =============================================================
const processedUpdateIds = new Set<number>();
const processedMessageKeys = new Set<string>(); // "chatId:messageId"
const processedCallbackQueryIds = new Set<string>();
const inFlightQueryKeys = new Set<string>(); // "chatId:cleanQuery"
const recentDeliveries = new Map<string, number>(); // "chatId:key" -> timestamp
const posterFileIdCache = new Map<string, string>(); // posterUrl -> Telegram cached file_id for <300ms replies
const failedPosterUrls = new Map<string, number>(); // posterUrl -> timestamp when HTTP poster fetch timed out/failed

function cleanDeduplicationCaches() {
  const now = Date.now();
  for (const [key, ts] of recentDeliveries.entries()) {
    if (now - ts > 30000) {
      recentDeliveries.delete(key);
    }
  }
  for (const [url, ts] of failedPosterUrls.entries()) {
    if (now - ts > 600000) {
      failedPosterUrls.delete(url);
    }
  }
  if (posterFileIdCache.size > 1000) {
    posterFileIdCache.clear();
  }
  if (processedUpdateIds.size > 2000) {
    const arr = Array.from(processedUpdateIds);
    processedUpdateIds.clear();
    arr.slice(-1000).forEach(id => processedUpdateIds.add(id));
  }
  if (processedMessageKeys.size > 2000) {
    const arr = Array.from(processedMessageKeys);
    processedMessageKeys.clear();
    arr.slice(-1000).forEach(k => processedMessageKeys.add(k));
  }
  if (processedCallbackQueryIds.size > 2000) {
    const arr = Array.from(processedCallbackQueryIds);
    processedCallbackQueryIds.clear();
    arr.slice(-1000).forEach(k => processedCallbackQueryIds.add(k));
  }
}
setInterval(cleanDeduplicationCaches, 30000);

interface TelegramUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
}

interface TelegramChat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel' | string;
  title?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramMessage {
  message_id: number;
  message_thread_id?: number;
  from?: TelegramUser;
  chat: TelegramChat;
  date: number;
  text?: string;
  caption?: string;
  document?: {
    file_id: string;
    file_name?: string;
    file_size?: number;
    mime_type?: string;
  };
  video?: {
    file_id: string;
    file_name?: string;
    file_size?: number;
    mime_type?: string;
  };
  photo?: Array<{
    file_id: string;
    file_unique_id: string;
    width: number;
    height: number;
    file_size?: number;
  }>;
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  channel_post?: TelegramMessage;
  callback_query?: {
    id: string;
    from: TelegramUser;
    message?: TelegramMessage;
    data?: string;
  };
}

export function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function getMovieSeasonLabel(movie: MovieItem, seasonNum: number): string {
  const custom = movie.seasonLabels?.[String(seasonNum)];
  return custom && custom.trim() ? custom.trim() : `Season ${seasonNum}`;
}

export function isTelegramFileId(val: string | undefined): boolean {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('tg://')) {
    return false;
  }
  if (trimmed.startsWith('tgfile:') || trimmed.startsWith('file_id:')) {
    return true;
  }
  // Telegram File IDs are long alphanumeric identifiers (typically 20+ chars)
  if (/^[A-Za-z0-9_-]{20,}$/.test(trimmed)) {
    return true;
  }
  return false;
}

export function ensureValidUrl(url: string | undefined): string {
  if (!url || typeof url !== 'string') return 'https://t.me';
  const trimmed = url.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('tg://')) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

const CONTENT_SEND_METHODS = new Set([
  'sendMessage',
  'sendPhoto',
  'sendVideo',
  'sendDocument',
  'sendAudio',
  'sendAnimation',
  'sendVoice',
  'sendVideoNote',
  'sendPoll',
  'sendMediaGroup',
  'copyMessage',
  'forwardMessage'
]);

export async function callTelegramApi(token: string, method: string, body?: any, signal?: AbortSignal, customTimeoutMs?: number) {
  if (!token) {
    throw new Error('Telegram bot token not provided');
  }
  let payload = body;
  const ctx = activeTelegramContext.getStore();
  const isProtected =
    payload &&
    typeof payload === 'object' &&
    CONTENT_SEND_METHODS.has(method) &&
    payload.chat_id !== undefined &&
    payload.protect_content === undefined &&
    (isForwardDisabledForChat(payload.chat_id) ||
      Boolean(ctx?.senderUserId && isForwardDisabledForChat(ctx.chatId, ctx.senderUserId)));
  if (isProtected) {
    payload = { ...payload, protect_content: true };
  }

  const url = `https://api.telegram.org/bot${token}/${method}`;
  const timeoutMs = customTimeoutMs ?? (method === 'getUpdates' ? 22000 : 10000);
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: payload ? 'POST' : 'GET',
      headers: payload ? { 'Content-Type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: controller.signal
    });

    const data = await response.json();
    if (!data.ok) {
      throw new Error(data.description || `Telegram API error (${method})`);
    }
    return data.result;
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function normalizeMediaUrl(url: string): string {
  return url.trim().replace(/ /g, '%20');
}

export async function callTelegramApiMultipart(
  token: string,
  method: string,
  fields: Record<string, any>,
  fileField: string,
  fileBlob: Blob,
  filename: string,
  customTimeoutMs: number = 15000
) {
  if (!token) {
    throw new Error('Telegram bot token not provided');
  }
  const payloadFields: Record<string, any> = { ...fields };
  const ctx = activeTelegramContext.getStore();
  const isProtected =
    CONTENT_SEND_METHODS.has(method) &&
    payloadFields.chat_id !== undefined &&
    payloadFields.protect_content === undefined &&
    (isForwardDisabledForChat(payloadFields.chat_id) ||
      Boolean(ctx?.senderUserId && isForwardDisabledForChat(ctx.chatId, ctx.senderUserId)));
  if (isProtected) {
    payloadFields.protect_content = true;
  }

  const formData = new FormData();
  for (const [key, val] of Object.entries(payloadFields)) {
    if (val === undefined || val === null) continue;
    if (typeof val === 'object') {
      formData.append(key, JSON.stringify(val));
    } else {
      formData.append(key, String(val));
    }
  }
  formData.append(fileField, fileBlob, filename);

  const url = `https://api.telegram.org/bot${token}/${method}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), customTimeoutMs);
  try {
    const response = await fetch(url, {
      method: 'POST',
      body: formData,
      signal: controller.signal
    });
    const data = await response.json();
    if (!data.ok) {
      throw new Error(data.description || `Telegram API error (${method})`);
    }
    return data.result;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchPosterImageBuffer(posterUrl: string): Promise<{ buffer: Buffer; mimeType: string; ext: string } | null> {
  const trimmed = (posterUrl || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:image/')) {
    const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/i);
    if (!match) return null;
    try {
      const mimeType = match[1].toLowerCase();
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length < 100 || buffer.length > 5 * 1024 * 1024) return null;
      const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
      return { buffer, mimeType, ext };
    } catch {
      return null;
    }
  }

  if (!/^https?:\/\//i.test(trimmed)) return null;
  const normalized = normalizeMediaUrl(trimmed);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4500);
  try {
    let refererOrigin = '';
    try {
      refererOrigin = new URL(normalized).origin + '/';
    } catch {}
    const res = await fetch(normalized, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'image/avif,image/webp,image/apng,image/jpeg,image/png,image/*,*/*;q=0.8',
        ...(refererOrigin ? { 'Referer': refererOrigin } : {})
      }
    });
    if (!res.ok) return null;
    const rawCt = (res.headers.get('content-type') || '').toLowerCase();
    const arrayBuf = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (buffer.length < 100 || buffer.length > 5 * 1024 * 1024) return null;

    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
    const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isWebp = buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP';
    if (!rawCt.startsWith('image/') && !isJpeg && !isPng && !isWebp) {
      return null;
    }
    const mimeType = isPng ? 'image/png' : isWebp ? 'image/webp' : isJpeg ? 'image/jpeg' : (rawCt.split(';')[0] || 'image/jpeg');
    const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
    return { buffer, mimeType, ext };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function cacheReturnedPhotoFileId(posterKey: string, telegramResult: any) {
  if (!posterKey) return;
  const photos = telegramResult?.photo || telegramResult?.video?.cover;
  if (Array.isArray(photos) && photos.length > 0) {
    const largestId = photos[photos.length - 1]?.file_id;
    if (largestId) {
      posterFileIdCache.set(posterKey, largestId);
      failedPosterUrls.delete(posterKey);
    }
  }
}

async function runTelegramCallWithSoftRetries(
  fn: (params: Record<string, any>) => Promise<any>,
  baseParams: Record<string, any>
): Promise<any> {
  let activeParams = { ...baseParams };
  try {
    return await fn(activeParams);
  } catch (err: any) {
    if (activeParams.reply_to_message_id && /reply|message to be replied/i.test(err?.message || '')) {
      const noReplyParams = { ...activeParams };
      delete noReplyParams.reply_to_message_id;
      activeParams = noReplyParams;
      try {
        return await fn(activeParams);
      } catch (retryErr: any) {
        err = retryErr;
      }
    }
    if (activeParams.parse_mode && /parse|entities|tag/i.test(err?.message || '')) {
      const plainParams = { ...activeParams };
      delete plainParams.parse_mode;
      return await fn(plainParams);
    }
    throw err;
  }
}

export async function sendMoviePosterPhoto(
  token: string,
  posterUrl: string | undefined,
  params: Record<string, any>,
  httpTimeoutMs: number = 3500
): Promise<any | null> {
  const rawPoster = (posterUrl || '').trim();
  if (!rawPoster) return null;

  const isFailedRecently = (failedPosterUrls.get(rawPoster) || 0) > Date.now() - 600000;
  const cachedId = posterFileIdCache.get(rawPoster);

  if (cachedId || isTelegramFileId(rawPoster)) {
    const photoValue = cachedId || rawPoster.replace(/^(tgfile:|file_id:)/i, '').trim();
    const res = await runTelegramCallWithSoftRetries(
      (p) => callTelegramApi(token, 'sendPhoto', p, undefined, 8000),
      { ...params, photo: photoValue }
    );
    cacheReturnedPhotoFileId(rawPoster, res);
    return res;
  }

  if (isFailedRecently) return null;

  if (rawPoster.startsWith('data:image/')) {
    const img = await fetchPosterImageBuffer(rawPoster);
    if (!img) {
      failedPosterUrls.set(rawPoster, Date.now());
      return null;
    }
    const blob = new Blob([new Uint8Array(img.buffer)], { type: img.mimeType });
    try {
      const res = await runTelegramCallWithSoftRetries(
        (p) => callTelegramApiMultipart(token, 'sendPhoto', p, 'photo', blob, `poster.${img.ext}`, 12000),
        params
      );
      cacheReturnedPhotoFileId(rawPoster, res);
      return res;
    } catch {
      failedPosterUrls.set(rawPoster, Date.now());
      return null;
    }
  }

  if (/^https?:\/\//i.test(rawPoster)) {
    const normalizedUrl = normalizeMediaUrl(rawPoster);
    try {
      const res = await runTelegramCallWithSoftRetries(
        (p) => callTelegramApi(token, 'sendPhoto', p, undefined, httpTimeoutMs),
        { ...params, photo: normalizedUrl }
      );
      cacheReturnedPhotoFileId(rawPoster, res);
      return res;
    } catch (_) {
      // Telegram couldn't fetch URL directly (e.g. hotlink block or timeout); fetch locally & upload multipart
      const img = await fetchPosterImageBuffer(normalizedUrl);
      if (img) {
        const blob = new Blob([new Uint8Array(img.buffer)], { type: img.mimeType });
        try {
          const res = await runTelegramCallWithSoftRetries(
            (p) => callTelegramApiMultipart(token, 'sendPhoto', p, 'photo', blob, `poster.${img.ext}`, 12000),
            params
          );
          cacheReturnedPhotoFileId(rawPoster, res);
          return res;
        } catch {
          failedPosterUrls.set(rawPoster, Date.now());
          return null;
        }
      }
      failedPosterUrls.set(rawPoster, Date.now());
      return null;
    }
  }

  return null;
}

export async function sendTelegramFileWithCover(
  token: string,
  chatId: number | string,
  fileId: string,
  posterUrl: string | undefined,
  options: {
    caption?: string;
    parseMode?: 'HTML';
    replyMarkup?: any;
    replyToMessageId?: number;
    messageThreadId?: number;
    fallbackPhotoOnDocument?: boolean;
    movieTitle?: string;
    allowAudioPhotoFallback?: boolean;
  } = {}
): Promise<{ method: 'sendVideo' | 'sendDocument' | 'sendAudio' | 'sendPhoto'; result: any }> {
  const cleanFileId = (fileId || '').replace(/^(tgfile:|file_id:)/i, '').trim();
  const rawPoster = (posterUrl || '').trim();
  const cachedCoverId = rawPoster ? posterFileIdCache.get(rawPoster) : undefined;
  const posterIsFileId = isTelegramFileId(rawPoster);
  const posterIsHttp = /^https?:\/\//i.test(rawPoster);
  const posterIsDataUrl = rawPoster.startsWith('data:image/');

  const coverCandidate = cachedCoverId
    ? cachedCoverId
    : posterIsFileId
      ? rawPoster.replace(/^(tgfile:|file_id:)/i, '').trim()
      : posterIsHttp
        ? normalizeMediaUrl(rawPoster)
        : undefined;

  const baseParams: Record<string, any> = { chat_id: chatId };
  if (options.caption) {
    baseParams.caption = options.caption;
    if (options.parseMode) baseParams.parse_mode = options.parseMode;
  }
  if (options.replyMarkup) baseParams.reply_markup = options.replyMarkup;
  if (options.replyToMessageId) baseParams.reply_to_message_id = options.replyToMessageId;
  if (options.messageThreadId) baseParams.message_thread_id = options.messageThreadId;

  const looksLikeDocument = /^BQA/i.test(cleanFileId);
  const looksLikeAudio = /^CQA/i.test(cleanFileId);
  const looksLikePhoto = /^AgA/i.test(cleanFileId);

  const trySendVideo = async (): Promise<any> => {
    const vidBase: Record<string, any> = {
      ...baseParams,
      video: cleanFileId,
      supports_streaming: true
    };

    // 1. Try direct cover (cached Telegram file_id, poster file_id, or HTTP URL)
    if (coverCandidate) {
      try {
        const res = await runTelegramCallWithSoftRetries(
          (p) => callTelegramApi(token, 'sendVideo', p, undefined, 10000),
          { ...vidBase, cover: coverCandidate }
        );
        cacheReturnedPhotoFileId(rawPoster, res);
        return res;
      } catch (coverErr: any) {
        const errMsg = coverErr?.message || '';
        const isDefinitelyNotVideo =
          /can't use file of type (?:document|audio|voice|photo|sticker)/i.test(errMsg) ||
          (/wrong file identifier/i.test(errMsg) && !posterIsHttp);
        if (isDefinitelyNotVideo) {
          throw coverErr;
        }
        // If HTTP URL cover failed (or Telegram couldn't fetch it), fall through to multipart upload below
      }
    }

    // 2. Try multipart upload for cover (handles hotlink-blocked HTTP posters & data:image base64 posters)
    if ((posterIsHttp || posterIsDataUrl) && !cachedCoverId) {
      const img = await fetchPosterImageBuffer(rawPoster);
      if (img) {
        const blob = new Blob([new Uint8Array(img.buffer)], { type: img.mimeType });
        try {
          const res = await runTelegramCallWithSoftRetries(
            (p) => callTelegramApiMultipart(token, 'sendVideo', p, 'cover', blob, `cover.${img.ext}`, 15000),
            { ...vidBase, cover: 'attach://cover' }
          );
          cacheReturnedPhotoFileId(rawPoster, res);
          return res;
        } catch (mpErr: any) {
          const errMsg = mpErr?.message || '';
          if (/can't use file of type (?:document|audio|voice|photo|sticker)/i.test(errMsg)) {
            throw mpErr;
          }
        }
      }
    }

    // 3. Final video attempt without cover (ensures a bad poster never breaks video delivery)
    return await runTelegramCallWithSoftRetries(
      (p) => callTelegramApi(token, 'sendVideo', p, undefined, 10000),
      vidBase
    );
  };

  const trySendDocument = async (): Promise<any> => {
    if (options.fallbackPhotoOnDocument && rawPoster) {
      try {
        await sendMoviePosterPhoto(
          token,
          rawPoster,
          {
            chat_id: chatId,
            ...(options.movieTitle ? { caption: `🎬 <b>${escapeHtml(options.movieTitle)}</b>`, parse_mode: 'HTML' } : {}),
            ...(options.replyToMessageId ? { reply_to_message_id: options.replyToMessageId } : {}),
            ...(options.messageThreadId ? { message_thread_id: options.messageThreadId } : {})
          },
          3000
        );
      } catch (_) {}
    }

    return await runTelegramCallWithSoftRetries(
      (p) => callTelegramApi(token, 'sendDocument', p, undefined, 10000),
      { ...baseParams, document: cleanFileId }
    );
  };

  if (looksLikeDocument) {
    try {
      const res = await trySendDocument();
      return { method: 'sendDocument', result: res };
    } catch (docErr: any) {
      const res = await trySendVideo();
      return { method: 'sendVideo', result: res };
    }
  }

  if (!looksLikeAudio && !looksLikePhoto) {
    // Prefer sendVideo FIRST so video file_ids (BAAC...) show the card's poster cover thumbnail!
    try {
      const res = await trySendVideo();
      return { method: 'sendVideo', result: res };
    } catch (vidErr: any) {
      try {
        const res = await trySendDocument();
        return { method: 'sendDocument', result: res };
      } catch (docErr: any) {
        if (options.allowAudioPhotoFallback) {
          try {
            const res = await runTelegramCallWithSoftRetries(
              (p) => callTelegramApi(token, 'sendAudio', p, undefined, 10000),
              { ...baseParams, audio: cleanFileId }
            );
            return { method: 'sendAudio', result: res };
          } catch (_) {
            const res = await runTelegramCallWithSoftRetries(
              (p) => callTelegramApi(token, 'sendPhoto', p, undefined, 10000),
              { ...baseParams, photo: cleanFileId }
            );
            return { method: 'sendPhoto', result: res };
          }
        }
        throw vidErr || docErr;
      }
    }
  }

  // Audio or Photo fallback (explicit prefixes CQA / AgA)
  if (options.allowAudioPhotoFallback) {
    const attempts: Array<{ method: 'sendAudio' | 'sendPhoto' | 'sendDocument' | 'sendVideo'; field: string }> = looksLikeAudio
      ? [
          { method: 'sendAudio', field: 'audio' },
          { method: 'sendDocument', field: 'document' },
          { method: 'sendVideo', field: 'video' },
          { method: 'sendPhoto', field: 'photo' }
        ]
      : [
          { method: 'sendPhoto', field: 'photo' },
          { method: 'sendDocument', field: 'document' },
          { method: 'sendVideo', field: 'video' },
          { method: 'sendAudio', field: 'audio' }
        ];
    let lastErr: any = null;
    for (const attempt of attempts) {
      try {
        if (attempt.method === 'sendVideo') {
          const res = await trySendVideo();
          return { method: 'sendVideo', result: res };
        }
        const res = await runTelegramCallWithSoftRetries(
          (p) => callTelegramApi(token, attempt.method, p, undefined, 10000),
          { ...baseParams, [attempt.field]: cleanFileId }
        );
        return { method: attempt.method, result: res };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('Unable to deliver Telegram file');
  }

  const res = await trySendDocument();
  return { method: 'sendDocument', result: res };
}

export async function getBotWebhookInfo(token: string) {
  try {
    const res = await callTelegramApi(token, 'getWebhookInfo');
    return {
      url: res?.url || '',
      hasCustomCertificate: res?.has_custom_certificate || false,
      pendingUpdateCount: res?.pending_update_count || 0,
      lastErrorDate: res?.last_error_date,
      lastErrorMessage: res?.last_error_message
    };
  } catch (err: any) {
    return { url: '', pendingUpdateCount: 0, error: err.message };
  }
}

export async function setBotWebhook(token: string, webhookUrl: string, secretToken?: string) {
  try {
    const params: any = {
      url: webhookUrl,
      allowed_updates: ['message', 'callback_query', 'channel_post'],
      drop_pending_updates: false
    };
    if (secretToken) {
      params.secret_token = secretToken;
    }
    const res = await callTelegramApi(token, 'setWebhook', params);
    console.log(`[Telegram Bot] Webhook successfully registered with URL: ${webhookUrl}`);
    return { success: true, result: res, url: webhookUrl };
  } catch (err: any) {
    console.error('[Telegram Bot] setWebhook error:', err.message);
    throw new Error(err.message || 'Failed to set Telegram webhook');
  }
}

export async function deleteBotWebhook(token: string, dropPending: boolean = false) {
  try {
    const res = await callTelegramApi(token, 'deleteWebhook', { drop_pending_updates: dropPending });
    console.log('[Telegram Bot] Webhook deleted successfully:', res);
    return { success: true, result: res };
  } catch (err: any) {
    console.warn('[Telegram Bot] Warning when deleting webhook:', err.message);
    return { success: false, error: err.message };
  }
}

export async function verifyToken(token: string) {
  const me = await callTelegramApi(token, 'getMe');
  const store = getStore();
  // Only auto-clear webhook if webhook is NOT enabled
  if (!store.config.isWebhookEnabled) {
    try {
      const wh = await getBotWebhookInfo(token);
      if (wh.url) {
        console.log(`[Telegram Bot] Polling mode: Clearing webhook (${wh.url}) to allow polling...`);
        await deleteBotWebhook(token, false);
      }
    } catch (e) {
      // non-fatal
    }
  }
  return {
    id: me.id,
    firstName: me.first_name,
    username: me.username,
    canJoinGroups: me.can_join_groups
  };
}

/**
 * Fetch the latest profile photo for a user or chat ID
 */
export async function getUserProfilePhotoUrl(token: string, userId: number | string): Promise<string | null> {
  try {
    const numId = Number(userId);
    if (isNaN(numId)) return null;

    const photosRes = await callTelegramApi(token, 'getUserProfilePhotos', {
      user_id: numId,
      limit: 1
    });

    if (photosRes && photosRes.total_count > 0 && photosRes.photos?.[0]?.length > 0) {
      // Pick medium sized avatar (e.g. 160 or 320 px)
      const photoArray = photosRes.photos[0];
      const selected = photoArray.length > 1 ? photoArray[1] : photoArray[0];
      const fileRes = await callTelegramApi(token, 'getFile', { file_id: selected.file_id });
      if (fileRes && fileRes.file_path) {
        return `/api/subscribers/avatar-proxy?path=${encodeURIComponent(fileRes.file_path)}`;
      }
    }
    return null;
  } catch (err: any) {
    // Some users have privacy settings hiding photos from bots
    return null;
  }
}

export function levenshteinDistance(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  const d: number[][] = [];
  for (let i = 0; i <= m; i++) d[i] = [i];
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
    }
  }
  return d[m][n];
}

export function stringSimilarity(s1: string, s2: string): number {
  const maxLen = Math.max(s1.length, s2.length);
  if (maxLen === 0) return 1.0;
  return (maxLen - levenshteinDistance(s1, s2)) / maxLen;
}

export interface ParsedEpisodeRequest {
  isEpisodeRequest: boolean;
  title: string;
  quality: string | null;
  season: number;
  episodes: number[];
}

export function parseEpisodeQuery(rawText: string): ParsedEpisodeRequest {
  let text = rawText.trim();

  // Extract quality e.g. 240p, 360p, 480p, 720p, 1080p, 1440p, 4k
  let quality: string | null = null;
  const qMatch = text.match(/\b(144p?|240p?|360p?|480p?|720p?|1080p?|1440p?|2160p?|2k|4k|uhd|sd|hd|fhd|hevc)\b/i);
  if (qMatch) {
    quality = qMatch[1].toLowerCase();
    text = text.replace(qMatch[0], ' ');
  }

  // Extract season e.g. season 1, s1, season 2, s2
  let season = 1;
  const sMatch = text.match(/\b(?:season|s)\s*(\d+)\b/i);
  if (sMatch) {
    season = parseInt(sMatch[1], 10) || 1;
    text = text.replace(sMatch[0], ' ');
  }

  // Extract episodes e.g. episode 2,3,4 or ep 2 to 4 or ep 2-4 or ep 2 3 4
  const episodes: number[] = [];
  let isEpisodeRequest = false;

  // Pattern 1: (episode|episodes|eps|ep|bhag|part)\s*([0-9\s,\-_to]+)
  const epMatch = text.match(/\b(?:episodes?|eps?|ep|bhag|parts?)\s*([0-9\s,\-_to]+)/i);
  if (epMatch) {
    isEpisodeRequest = true;
    const epStr = epMatch[1];
    text = text.replace(epMatch[0], ' ');

    const rangeMatch = epStr.match(/(\d+)\s*(?:-|to)\s*(\d+)/i);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      if (start > 0 && end >= start && end - start <= 50) {
        for (let i = start; i <= end; i++) episodes.push(i);
      }
    } else {
      const nums = epStr.match(/\d+/g);
      if (nums) {
        for (const n of nums) {
          const val = parseInt(n, 10);
          if (val > 0 && !episodes.includes(val)) episodes.push(val);
        }
      }
    }
  }

  // Pattern 2: numbers followed by episode keyword e.g. "2,3,4 episode"
  if (!isEpisodeRequest) {
    const revMatch = text.match(/([0-9\s,\-_to]+?)\s*(?:episodes?|eps?|ep|bhag|parts?)\b/i);
    if (revMatch) {
      const epStr = revMatch[1];
      const nums = epStr.match(/\d+/g);
      if (nums && nums.length > 0) {
        isEpisodeRequest = true;
        text = text.replace(revMatch[0], ' ');
        const rangeMatch = epStr.match(/(\d+)\s*(?:-|to)\s*(\d+)/i);
        if (rangeMatch) {
          const start = parseInt(rangeMatch[1], 10);
          const end = parseInt(rangeMatch[2], 10);
          if (start > 0 && end >= start && end - start <= 50) {
            for (let i = start; i <= end; i++) episodes.push(i);
          }
        } else {
          for (const n of nums) {
            const val = parseInt(n, 10);
            if (val > 0 && !episodes.includes(val)) episodes.push(val);
          }
        }
      }
    }
  }

  // Clean title candidate: remove extra helper words
  const title = text
    .replace(/\b(?:drama|series|webseries|movie|film|bhej\s*do|bhejo|send|chahiye|de\s*do|ka|ke|ki|me|in|all|please|pls)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    isEpisodeRequest: isEpisodeRequest && episodes.length > 0,
    title,
    quality,
    season,
    episodes
  };
}

export async function parseQueryWithAI(rawText: string, catalogTitles: string[]): Promise<ParsedEpisodeRequest | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const sampleCatalog = catalogTitles.slice(0, 40).join(', ');
    const prompt = `Analyze this user message for a movie & drama Telegram bot: "${rawText}".
Available titles in catalog include: ${sampleCatalog}.
Determine if the user is asking for specific episode(s) of a movie/drama/series.
Return strict JSON with this schema:
{
  "isEpisodeRequest": boolean,
  "title": string,
  "season": number,
  "quality": string or null,
  "episodes": number[]
}`;

    const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200));
    const aiPromise = ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json'
      }
    }).then(res => {
      const parsed = JSON.parse(res.text || '{}');
      if (parsed && typeof parsed.title === 'string') {
        return {
          isEpisodeRequest: Boolean(parsed.isEpisodeRequest && Array.isArray(parsed.episodes) && parsed.episodes.length > 0),
          title: parsed.title,
          season: typeof parsed.season === 'number' && parsed.season > 0 ? parsed.season : 1,
          quality: parsed.quality || null,
          episodes: Array.isArray(parsed.episodes) ? parsed.episodes.map(Number).filter(n => !isNaN(n) && n > 0) : []
        };
      }
      return null;
    }).catch(err => {
      console.warn('[Telegram Bot] Gemini parseQuery error:', err?.message);
      return null;
    });

    return await Promise.race([aiPromise, timeoutPromise]);
  } catch (_) {
    return null;
  }
}

export async function deliverSingleEpisode(
  token: string,
  chatId: number | string,
  movie: MovieItem,
  seasonNum: number,
  qIdx: number,
  epNum: number,
  userName: string = 'Subscriber',
  replyToMessageId?: number,
  messageThreadId?: number,
  sendPosterIfDocument: boolean = false
): Promise<{ success: boolean; error?: string }> {
  const q = movie?.qualities?.[qIdx] || movie?.qualities?.[0];

  // Find the specific episode for this season
  let ep = q?.episodes?.find(e => e.episode === epNum && (e.season || 1) === seasonNum);
  if (!ep) ep = q?.episodes?.find(e => e.episode === epNum);

  let matchLink: any = null;
  if (movie.episodes) {
    let topEp = movie.episodes.find(e => e.episode === epNum && (e.season || 1) === seasonNum);
    if (!topEp) topEp = movie.episodes.find(e => e.episode === epNum);

    if (topEp) {
      matchLink = topEp.links?.find(l => (q?.label && l.label.toLowerCase().includes(q.label.toLowerCase())) || (q?.label && q.label.toLowerCase().includes(l.label.toLowerCase()))) ||
        topEp.links?.[qIdx] ||
        topEp.links?.[0];
      if (!ep) {
        ep = {
          season: topEp.season || seasonNum,
          episode: epNum,
          title: topEp.title,
          url: matchLink?.url || '',
          size: matchLink?.size || q?.size
        };
      } else {
        if (!ep.size && matchLink?.size) ep.size = matchLink.size;
        if (!ep.title && topEp.title) ep.title = topEp.title;
        if (!ep.season && topEp.season) ep.season = topEp.season;
      }
    }
  }

  if (!ep || !ep.url) {
    return { success: false, error: `Episode ${epNum} abhi upload nahi hua hai!` };
  }

  const trimmedUrl = (ep.url || '').trim();
  const epNumDisplay = ep.episode;
  let epTitleText = '';
  if (ep.title && ep.title.trim()) {
    const cleanTitle = ep.title.trim();
    if (/^episode\s+\d+\s*-\s*episode\s+\d+/i.test(cleanTitle)) {
      epTitleText = cleanTitle;
    } else if (/^episode\s+\d+/i.test(cleanTitle)) {
      epTitleText = `Episode ${epNumDisplay} - ${cleanTitle}`;
    } else {
      epTitleText = `Episode ${epNumDisplay} - ${cleanTitle}`;
    }
  } else {
    epTitleText = `Episode ${epNumDisplay} - Episode ${epNumDisplay}`;
  }

  const qLabel = matchLink?.label || q?.label || '720p HD';
  const sizeStr = ep.size || matchLink?.size || q?.size || '';

  const epCaptionLines = [
    `🎬 <b>${escapeHtml(movie.title)}</b>`,
    seasonNum > 1 || Boolean(movie.seasonLabels?.[String(seasonNum)]?.trim())
      ? `📺 <b>${escapeHtml(getMovieSeasonLabel(movie, seasonNum))} - ${escapeHtml(epTitleText)}</b>`
      : `📺 <b>${escapeHtml(epTitleText)}</b>`,
    `📁 <b>Quality:</b> ${escapeHtml(qLabel)}`,
    sizeStr ? `📦 <b>Size:</b> ${escapeHtml(sizeStr)}` : '',
    `⚡ <i>Enjoy your watch/download!</i>`,
    `join - @DETFLIX_H`
  ].filter(Boolean);
  const epCaption = epCaptionLines.join('\n');

  const joinMarkup = {
    inline_keyboard: [
      [{ text: '📢 Join @DETFLIX_H', url: 'https://t.me/DETFLIX_H' }]
    ]
  };

  if (isTelegramFileId(trimmedUrl)) {
    const fileId = trimmedUrl.replace(/^(tgfile:|file_id:)/i, '').trim();
    callTelegramApi(token, 'sendChatAction', {
      chat_id: chatId,
      action: /^BQA/i.test(fileId) ? 'upload_document' : 'upload_video'
    }).catch(() => {});
    try {
      await sendTelegramFileWithCover(token, chatId, fileId, movie.poster, {
        caption: epCaption,
        parseMode: 'HTML',
        replyMarkup: joinMarkup,
        replyToMessageId,
        messageThreadId,
        fallbackPhotoOnDocument: sendPosterIfDocument,
        movieTitle: movie.title
      });
    } catch (fileErr: any) {
      await callTelegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `⚠️ <b>Episode ${epNum} send nahi ho saka:</b>\n${escapeHtml(fileErr?.message)}`,
        parse_mode: 'HTML'
      }).catch(() => {});
      return { success: false, error: fileErr?.message };
    }
  } else {
    const linkButtons = [
      [{ text: `📥 Download Ep ${epNumDisplay}`, url: ensureValidUrl(trimmedUrl) }],
      [{ text: '📢 Join @DETFLIX_H', url: 'https://t.me/DETFLIX_H' }]
    ];
    const msgParams: any = {
      chat_id: chatId,
      text: epCaption + `\n\n🔗 <b>Direct Link:</b>\n${ensureValidUrl(trimmedUrl)}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: linkButtons }
    };
    if (messageThreadId) msgParams.message_thread_id = messageThreadId;
    await callTelegramApi(token, 'sendMessage', msgParams);
  }

  addLog({
    type: 'outgoing',
    chatId,
    userName,
    query: `Ep ${epNum} (${qLabel})`,
    matchedTitle: movie.title,
    response: `Delivered Episode ${epNum} for "${movie.title}"`,
    status: 'success'
  });

  return { success: true };
}

export function searchMovies(query: string, movies: MovieItem[]): { exact?: MovieItem; matches: MovieItem[] } {
  // Strip bot mentions (@allmovie8u_bot, @bot) and command prefixes (/search, /find, /movie)
  const sanitized = query
    .replace(/@\w+/gi, '')
    .replace(/^\/(?:search|find|movie|m|get|download)\s+/i, '')
    .trim();

  // Direct code match (e.g. storage bot code e.g. 1789372253275 or start=1789372253275 or m-...)
  const rawCleanCode = sanitized.replace(/^start=/i, '').trim();
  if (rawCleanCode) {
    const codeMatch = movies.find(m =>
      (m.code && m.code.toLowerCase() === rawCleanCode.toLowerCase()) ||
      m.id.toLowerCase() === rawCleanCode.toLowerCase() ||
      m.id.replace(/^m-/, '').toLowerCase() === rawCleanCode.toLowerCase()
    );
    if (codeMatch) {
      return { exact: codeMatch, matches: [codeMatch] };
    }
  }

  const clean = sanitized.trim().toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim();
  if (!clean) return { matches: [] };

  // Ultra-fast exact match pass (<0.1ms) before any fuzzy Levenshtein distance calculation
  for (const movie of movies) {
    const titleClean = movie.title.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim();
    if (titleClean === clean) {
      return { exact: movie, matches: [movie] };
    }
    if (movie.aliases && movie.aliases.length > 0) {
      for (const a of movie.aliases) {
        const ac = a.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim();
        if (ac.length >= 2 && ac === clean) {
          return { exact: movie, matches: [movie] };
        }
      }
    }
  }

  const scored = movies.map(movie => {
    let score = 0;
    const titleClean = movie.title.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim();
    const aliasesClean = (movie.aliases || [])
      .map(a => a.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim())
      .filter(a => a.length >= 2);

    if (titleClean === clean) {
      score += 100;
    } else if (aliasesClean.some(a => a === clean)) {
      score += 95;
    } else if (titleClean.startsWith(clean)) {
      score += 80;
    } else if (titleClean.includes(clean)) {
      score += 65;
    } else if (aliasesClean.some(a => a.includes(clean) || (clean.includes(a) && a.length >= 3))) {
      score += 60;
    } else {
      // Fuzzy string similarity (e.g. "final teble" vs "final table")
      const sim = stringSimilarity(titleClean, clean);
      if (sim >= 0.75) {
        score += Math.round(sim * 85);
      } else {
        // Check word intersection with boundary and word-level typo tolerance
        const qWords = clean.split(/\s+/).filter(w => w.length >= 3);
        const titleWords = titleClean.split(/\s+/);
        const matchingWords = qWords.filter(w => titleWords.some(tw => tw === w || (tw.startsWith(w) && w.length >= 4) || (stringSimilarity(tw, w) >= 0.8)));
        if (matchingWords.length > 0) {
          score += (matchingWords.length / qWords.length) * 55;
        }
      }
    }

    return { movie, score };
  });

  const matched = scored.filter(s => s.score >= 50).sort((a, b) => b.score - a.score);
  if (matched.length === 0) {
    return { matches: [] };
  }

  const top = matched[0];
  // Strict exact match: 100% full title match, or 95% alias match
  if (top.score >= 95) {
    return { exact: top.movie, matches: matched.map(m => m.movie) };
  }

  // If only 1 movie matched and score >= 65, it's exact enough
  if (matched.length === 1 && top.score >= 65) {
    return { exact: top.movie, matches: matched.map(m => m.movie) };
  }

  // If multiple movies matched (e.g. "ghost" matches both "Ghost Mansion" and "Ghost Doctor"),
  // return matches with NO exact so interactive selection buttons are provided for user choice!
  return { matches: matched.map(m => m.movie) };
}

export function formatMovieTelegramResponse(movie: MovieItem) {
  const typeEmoji =
    movie.type === 'anime'
      ? '⛩️'
      : movie.type === 'kdrama'
      ? '🇰🇷'
      : movie.type === 'jdrama'
      ? '🇯🇵'
      : movie.type === 'cdrama'
      ? '🇨🇳'
      : movie.type === 'series'
      ? '📺'
      : '🎬';

  const typeLabel =
    movie.type === 'anime'
      ? 'Anime'
      : movie.type === 'kdrama'
      ? 'K-Drama (Korean Drama)'
      : movie.type === 'jdrama'
      ? 'J-Drama (Japanese Drama)'
      : movie.type === 'cdrama'
      ? 'C-Drama (Chinese Drama)'
      : movie.type === 'series'
      ? 'Web Series'
      : 'Movie';

  const safeTitle = escapeHtml(movie.title);
  const safeType = escapeHtml(typeLabel);
  const safeGenres = escapeHtml((movie.genres || []).join(', '));
  const safeLangs = escapeHtml((movie.languages || []).join(', '));
  const rawSynopsis = movie.synopsis || '';
  const truncatedSynopsis = rawSynopsis.length > 240 ? rawSynopsis.slice(0, 240) + '...' : rawSynopsis;
  const safeSynopsis = escapeHtml(truncatedSynopsis);

  let text = `${typeEmoji} <b>${safeTitle}</b> (${movie.year})\n`;
  text += `━━━━━━━━━━━━━━━━━━━━\n`;
  text += `⭐ <b>Rating:</b> ${movie.rating}/10\n`;
  text += `📁 <b>Type:</b> ${safeType}\n`;
  text += `🎭 <b>Genres:</b> ${safeGenres}\n`;
  text += `🔊 <b>Languages:</b> ${safeLangs}\n\n`;
  text += `📖 <b>Synopsis:</b>\n<i>${safeSynopsis}</i>\n\n`;
  const isSeries =
    ['series', 'anime', 'kdrama', 'jdrama', 'cdrama'].includes(movie.type) ||
    Boolean(Array.isArray(movie.episodes) && movie.episodes.length > 0) ||
    Boolean(movie.qualities && movie.qualities.some(q => Array.isArray(q.episodes) && q.episodes.length > 0));

  const inlineKeyboard: Array<Array<{ text: string; url?: string; callback_data?: string }>> = [];

  // Count total episodes present across all qualities and movie.episodes
  let totalEpisodes = 0;
  if (Array.isArray(movie.episodes)) {
    totalEpisodes += movie.episodes.filter(e => Boolean((e as any).url && (e as any).url.trim()) || Boolean(e.links?.some(l => l.url && l.url.trim()))).length;
  }
  if (Array.isArray(movie.qualities)) {
    movie.qualities.forEach(q => {
      if (Array.isArray(q.episodes)) {
        totalEpisodes += q.episodes.filter(e => Boolean(e.url && e.url.trim())).length;
      }
    });
  }
  const hasAnyEpisodes = totalEpisodes > 0;

  // Collect available seasons that have episodes
  const seasonSet = new Set<number>();
  if (Array.isArray(movie.episodes)) {
    movie.episodes.forEach(e => {
      if (e.season && (Boolean((e as any).url && (e as any).url.trim()) || Boolean(e.links?.some(l => l.url && l.url.trim())))) {
        seasonSet.add(e.season);
      }
    });
  }
  if (Array.isArray(movie.qualities)) {
    movie.qualities.forEach(q => {
      if (Array.isArray(q.episodes)) {
        q.episodes.forEach(e => {
          if (e.season && e.url && e.url.trim()) {
            seasonSet.add(e.season);
          }
        });
      }
    });
  }
  const seasons = Array.from(seasonSet).sort((a, b) => a - b);
  // Do season hai to season button aate hai (sirf tab jab episodes add kiye gaye ho aur seasons > 1 ho)
  const hasMultipleSeasons = hasAnyEpisodes && seasons.length > 1;

  if (hasMultipleSeasons) {
    text += `🌟 <b>Select Season:</b>\n<i>Neeche diye gaye kisi bhi Season par click karein:</i>\n`;

    let sRow: Array<{ text: string; callback_data: string }> = [];
    seasons.forEach((sNum) => {
      let epCount = 0;
      if (Array.isArray(movie.episodes)) {
        epCount = movie.episodes.filter(e => (e.season || 1) === sNum && (Boolean((e as any).url && (e as any).url.trim()) || Boolean(e.links?.some(l => l.url && l.url.trim())))).length;
      }
      if (epCount === 0 && Array.isArray(movie.qualities)) {
        const epNumSet = new Set<number>();
        movie.qualities.forEach(q => {
          if (q.excludedSeasons && q.excludedSeasons.includes(sNum)) return;
          if (Array.isArray(q.episodes)) {
            q.episodes.forEach(e => {
              if ((e.season || 1) === sNum && e.url && e.url.trim()) {
                epNumSet.add(e.episode);
              }
            });
          }
        });
        epCount = epNumSet.size;
      }

      const sLabel = `🌟 ${getMovieSeasonLabel(movie, sNum)}${epCount > 0 ? ` (${epCount} Ep)` : ''}`;
      sRow.push({
        text: sLabel,
        callback_data: `ser_s_${movie.id}_${sNum}`
      });

      if (sRow.length === 2) {
        inlineKeyboard.push([...sRow]);
        sRow = [];
      }
    });

    if (sRow.length > 0) {
      inlineKeyboard.push(sRow);
    }
  } else {
    // Ek season hai ya single movie hai ya episodes add nahi huye -> Season button NAHI aayega, direct Qualities aayengi!
    text += `📥 <b>Download Links:</b>\n`;

    let row: Array<{ text: string; url?: string; callback_data?: string }> = [];
    (movie.qualities || []).forEach((q, idx) => {
      // Check if excluded in Season 1 (only if series has episodes)
      if (hasAnyEpisodes && isSeries && q.excludedSeasons && q.excludedSeasons.includes(1)) {
        return;
      }

      // Check episode count for this quality in Season 1
      let epCount = 0;
      if (Array.isArray(q.episodes)) {
        epCount = q.episodes.filter(e => Boolean(e.url && e.url.trim()) && (e.season || 1) === 1).length;
      }
      if (epCount === 0 && Array.isArray(movie.episodes)) {
        epCount = movie.episodes.filter(ep => {
          if ((ep.season || 1) !== 1) return false;
          const match = ep.links?.find(l => (l.label.toLowerCase().includes(q.label.toLowerCase()) || q.label.toLowerCase().includes(l.label.toLowerCase())) && Boolean(l.url && l.url.trim()));
          return Boolean(match);
        }).length;
      }

      let btnLabel: string;
      let btnData: { text: string; url?: string; callback_data?: string };

      if (epCount > 0) {
        // Episode add kare to episode aate hai!
        btnLabel = `📥 ${q.label}${q.size ? ` (${q.size})` : ` (${epCount} Ep)`}`;
        btnData = { text: btnLabel, callback_data: `ser_q_${movie.id}_s1_${idx}` };
      } else {
        // Episode add nahi kiye to direct link open hota hai!
        btnLabel = `📥 ${q.label}${q.size ? ` (${q.size})` : ''}`;
        const trimmedUrl = (q.url || '').trim();
        if (isTelegramFileId(trimmedUrl)) {
          btnData = { text: btnLabel, callback_data: `sendfile_${movie.id}_${idx}` };
        } else if (trimmedUrl) {
          btnData = { text: btnLabel, url: ensureValidUrl(trimmedUrl) };
        } else {
          btnData = { text: btnLabel, callback_data: `ser_q_${movie.id}_s1_${idx}` };
        }
      }

      row.push(btnData);
      if (row.length === 2) {
        inlineKeyboard.push(row);
        row = [];
      }
    });

    if (row.length > 0) {
      inlineKeyboard.push(row);
    }
  }

  // Direct Bot Start Link button (+ Official telegram channel link if present)
  const botUsername = getStore().config.botInfo?.username || 'allmovie8u_bot';
  const rawCode = (movie.code || '').trim();
  const safeStartCode = /^[A-Za-z0-9_-]{1,64}$/.test(rawCode) ? rawCode : movie.id.replace(/^m-/, '');
  const startDeepLink = `https://t.me/${botUsername}?start=${safeStartCode}`;
  const bottomRow: Array<{ text: string; url: string }> = [
    { text: '🔗 Start Link', url: startDeepLink }
  ];
  if (movie.telegramChannelUrl) {
    bottomRow.push({ text: '📢 Official Channel', url: ensureValidUrl(movie.telegramChannelUrl) });
  }
  inlineKeyboard.push(bottomRow);

  return {
    caption: text,
    text,
    reply_markup: {
      inline_keyboard: inlineKeyboard
    }
  };
}

/**
 * Step 2 of 3-step navigation (Season -> Quality -> Episode)
 * Sends or updates the interactive Quality selection menu for a chosen Season
 */
export async function sendSeriesQualitiesMenu(
  token: string,
  chatId: number | string,
  movieId: string,
  season: number = 1,
  cbQueryId?: string,
  messageId?: number
) {
  const store = getStore();
  const movie = store.movies.find(m => m.id === movieId);
  if (!movie) return;

  const typeEmoji =
    movie.type === 'anime'
      ? '⛩️'
      : movie.type === 'kdrama'
      ? '🇰🇷'
      : movie.type === 'jdrama'
      ? '🇯🇵'
      : movie.type === 'cdrama'
      ? '🇨🇳'
      : '📺';

  const menuText = `${typeEmoji} <b>${escapeHtml(movie.title)}</b>\n🌟 <b>${escapeHtml(getMovieSeasonLabel(movie, season))}</b>\n━━━━━━━━━━━━━━━━━━━━\n📁 <b>Select Quality:</b>\n<i>Neeche diye gaye kisi bhi Quality par click karke episodes dekhein:</i>`;

  const inlineKeyboard: Array<Array<{ text: string; callback_data?: string; url?: string }>> = [];
  let row: Array<{ text: string; callback_data?: string; url?: string }> = [];

  (movie.qualities || []).forEach((q, qIdx) => {
    // If explicitly excluded for this season, DO NOT show it (e.g. 480p not added in Season 1)
    if (q.excludedSeasons && q.excludedSeasons.includes(season)) {
      return;
    }

    // Count episodes available for this quality and season
    let epCount = 0;
    if (Array.isArray(q.episodes)) {
      epCount = q.episodes.filter(e => Boolean(e.url && e.url.trim()) && (e.season || 1) === season).length;
    }
    if (epCount === 0 && Array.isArray(movie.episodes)) {
      epCount = movie.episodes.filter(ep => {
        if ((ep.season || 1) !== season) return false;
        const match = ep.links?.find(l => (l.label.toLowerCase().includes(q.label.toLowerCase()) || q.label.toLowerCase().includes(l.label.toLowerCase())) && Boolean(l.url && l.url.trim()));
        return Boolean(match);
      }).length;
    }

    const qSize = q.size ? ` (${q.size})` : epCount > 0 ? ` (${epCount} Ep)` : '';
    const qLabel = `📥 ${q.label}${qSize}`;

    let btnData: { text: string; callback_data?: string; url?: string };
    if (epCount > 0) {
      btnData = {
        text: qLabel,
        callback_data: `ser_q_${movie.id}_s${season}_${qIdx}`
      };
    } else {
      const trimmedUrl = (q.url || '').trim();
      if (isTelegramFileId(trimmedUrl)) {
        btnData = { text: qLabel, callback_data: `sendfile_${movie.id}_${qIdx}` };
      } else if (trimmedUrl) {
        btnData = { text: qLabel, url: ensureValidUrl(trimmedUrl) };
      } else {
        btnData = {
          text: qLabel,
          callback_data: `ser_q_${movie.id}_s${season}_${qIdx}`
        };
      }
    }

    row.push(btnData);

    if (row.length === 2) {
      inlineKeyboard.push([...row]);
      row = [];
    }
  });

  if (row.length > 0) {
    inlineKeyboard.push(row);
  }

  // If no qualities found for this season
  if (inlineKeyboard.length === 0) {
    inlineKeyboard.push([
      { text: '⚠️ Is Season ke episodes jald aayenge', callback_data: 'noop_page' }
    ]);
  }

  // Back button: Back to Seasons
  inlineKeyboard.push([
    { text: '🔙 Back to Seasons', callback_data: `backtoseasons_${movie.id}` }
  ]);

  if (messageId) {
    // 1. Try editMessageCaption (for photo message)
    try {
      await callTelegramApi(token, 'editMessageCaption', {
        chat_id: chatId,
        message_id: messageId,
        caption: menuText,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
      return;
    } catch (capErr: any) {
      if (capErr?.message?.includes('message is not modified')) return;
    }

    // 2. Try editMessageText (for text message)
    try {
      await callTelegramApi(token, 'editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: menuText,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
      return;
    } catch (txtErr: any) {
      if (txtErr?.message?.includes('message is not modified')) return;
    }

    // 3. Try editMessageReplyMarkup
    try {
      await callTelegramApi(token, 'editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: messageId,
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
      return;
    } catch (_) {}

    return;
  }

  await callTelegramApi(token, 'sendMessage', {
    chat_id: chatId,
    text: menuText,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: inlineKeyboard }
  });
}

/**
 * Legacy: Sends or updates the interactive Season selection menu (Quality -> Season -> Episode)
 * for a specific quality (480p, 720p, 1080p, etc.)
 */
export async function sendSeriesSeasonsMenu(
  token: string,
  chatId: number | string,
  movieId: string,
  qIdx: number,
  cbQueryId?: string,
  messageId?: number
) {
  const store = getStore();
  const movie = store.movies.find(m => m.id === movieId);
  if (!movie) return;

  const q = movie.qualities?.[qIdx] || movie.qualities?.[0];
  const qLabel = q ? q.label : 'HD';

  // Discover distinct seasons available for this quality
  const seasonSet = new Set<number>();
  if (q && Array.isArray(q.episodes)) {
    q.episodes.forEach(e => {
      const s = e.season || 1;
      if (q.excludedSeasons && q.excludedSeasons.includes(s)) return;
      if (e.url && e.url.trim()) {
        seasonSet.add(s);
      }
    });
  }
  if (movie.episodes && movie.episodes.length > 0) {
    movie.episodes.forEach(e => {
      const s = e.season || 1;
      if (q?.excludedSeasons && q.excludedSeasons.includes(s)) return;
      const matchLink =
        e.links?.find(l => (l.label.toLowerCase().includes(qLabel.toLowerCase()) || qLabel.toLowerCase().includes(l.label.toLowerCase())) && Boolean(l.url && l.url.trim())) ||
        e.links?.[qIdx] ||
        e.links?.[0];
      if (matchLink && matchLink.url && matchLink.url.trim()) {
        seasonSet.add(s);
      }
    });
  }

  let seasons = Array.from(seasonSet).sort((a, b) => a - b);
  if (q?.excludedSeasons && q.excludedSeasons.length > 0) {
    seasons = seasons.filter(s => !q.excludedSeasons!.includes(s));
  }
  if (seasons.length === 0) {
    // If quality has no seasons allowed, pick the first available season in movie
    seasons.push(1);
  }

  const typeEmoji =
    movie.type === 'anime'
      ? '⛩️'
      : movie.type === 'kdrama'
      ? '🇰🇷'
      : movie.type === 'jdrama'
      ? '🇯🇵'
      : movie.type === 'cdrama'
      ? '🇨🇳'
      : '📺';

  const menuText = `${typeEmoji} <b>${escapeHtml(movie.title)}</b>\n📁 <b>Quality:</b> ${escapeHtml(qLabel)}\n━━━━━━━━━━━━━━━━━━━━\n🌟 <b>Select Season:</b>\n<i>Neeche diye gaye kisi bhi Season par click karke episodes dekhein:</i>`;

  const inlineKeyboard: Array<Array<{ text: string; callback_data: string }>> = [];

  // Build Season buttons (2 per row)
  let row: Array<{ text: string; callback_data: string }> = [];
  seasons.forEach((sNum) => {
    let epCount = 0;
    if (q && Array.isArray(q.episodes)) {
      epCount = q.episodes.filter(e => Boolean(e.url && e.url.trim()) && (e.season || 1) === sNum).length;
    }
    if (epCount === 0 && movie.episodes) {
      epCount = movie.episodes.filter(e => (e.season || 1) === sNum).length;
    }

    const sLabel = `🌟 ${getMovieSeasonLabel(movie, sNum)}${epCount > 0 ? ` (${epCount} Ep)` : ''}`;
    row.push({
      text: sLabel,
      callback_data: `serep_${movie.id}_${qIdx}_s${sNum}_p1`
    });

    if (row.length === 2) {
      inlineKeyboard.push([...row]);
      row = [];
    }
  });
  if (row.length > 0) {
    inlineKeyboard.push(row);
  }

  // Back button to Quality selection in the exact same message
  inlineKeyboard.push([
    { text: '🔙 Back to Qualities', callback_data: `backtoqualities_${movie.id}` }
  ]);

  if (messageId) {
    // 1. Try editMessageCaption (for photo message)
    try {
      await callTelegramApi(token, 'editMessageCaption', {
        chat_id: chatId,
        message_id: messageId,
        caption: menuText,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
      return;
    } catch (capErr: any) {
      if (capErr?.message?.includes('message is not modified')) return;
    }

    // 2. Try editMessageText (for text message)
    try {
      await callTelegramApi(token, 'editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: menuText,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
      return;
    } catch (txtErr: any) {
      if (txtErr?.message?.includes('message is not modified')) return;
    }

    // 3. Try editMessageReplyMarkup
    try {
      await callTelegramApi(token, 'editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: messageId,
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
      return;
    } catch (_) {}

    return;
  }

  await callTelegramApi(token, 'sendMessage', {
    chat_id: chatId,
    text: menuText,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: inlineKeyboard }
  });
}

/**
 * Sends or updates the interactive episode pagination menu (10 episodes per page)
 * for a specific quality (480p, 720p, 1080p, etc.) and season
 */
export async function sendSeriesEpisodesMenu(
  token: string,
  chatId: number | string,
  movieId: string,
  qIdx: number,
  season: number = 1,
  page: number = 1,
  cbQueryId?: string,
  messageId?: number,
  isPhotoMessage: boolean = false
) {
  const store = getStore();
  const movie = store.movies.find(m => m.id === movieId);
  if (!movie) return;

  const q = movie.qualities?.[qIdx] || movie.qualities?.[0];
  const qLabel = q ? q.label : 'HD';

  // If this quality is explicitly excluded for this season, do not collect episodes
  const isExcluded = Boolean(q?.excludedSeasons && q.excludedSeasons.includes(season));

  // Collect all episodes for this quality and season
  let episodes: Array<{ episode: number; season: number; title?: string; url: string; size?: string }> = [];
  if (!isExcluded && q && Array.isArray(q.episodes) && q.episodes.length > 0) {
    episodes = q.episodes
      .filter(e => Boolean(e.url && e.url.trim()) && ((e.season || 1) === season))
      .map(e => ({
        episode: e.episode,
        season: e.season || season,
        title: e.title,
        url: e.url.trim(),
        size: e.size || q?.size
      }));
  }
  if (!isExcluded && episodes.length === 0 && movie.episodes && movie.episodes.length > 0) {
    episodes = movie.episodes
      .filter(ep => (ep.season || 1) === season)
      .map(ep => {
        const matchLink =
          ep.links?.find(l => (l.label.toLowerCase().includes(qLabel.toLowerCase()) || qLabel.toLowerCase().includes(l.label.toLowerCase())) && Boolean(l.url && l.url.trim())) ||
          ep.links?.[qIdx] ||
          ep.links?.[0];
        if (!matchLink || !matchLink.url || !matchLink.url.trim()) return null;
        return {
          episode: ep.episode,
          season: ep.season || season,
          title: ep.title,
          url: matchLink.url.trim(),
          size: matchLink.size || q?.size
        };
      })
      .filter((e): e is NonNullable<typeof e> => Boolean(e && e.url));
  }

  // If no episodes defined at all, check if quality has a direct url or file
  if (episodes.length === 0) {
    const trimmedUrl = (q?.url || '').trim();
    if (trimmedUrl) {
      if (isTelegramFileId(trimmedUrl)) {
        const fileId = trimmedUrl.replace(/^(tgfile:|file_id:)/i, '').trim();
        const movieCaptionLines = [
          `🎬 <b>${escapeHtml(movie.title)}</b>`,
          `📁 <b>Quality:</b> ${escapeHtml(qLabel)}`,
          q?.size ? `📦 <b>Size:</b> ${escapeHtml(q.size)}` : '',
          `⚡ <i>Enjoy your watch/download!</i>`,
          `join - @DETFLIX_H`
        ].filter(Boolean);
        const movieCaption = movieCaptionLines.join('\n');
        const joinMarkup = {
          inline_keyboard: [
            [{ text: '📢 Join @DETFLIX_H', url: 'https://t.me/DETFLIX_H' }]
          ]
        };
        callTelegramApi(token, 'sendChatAction', {
          chat_id: chatId,
          action: /^BQA/i.test(fileId) ? 'upload_document' : 'upload_video'
        }).catch(() => {});
        await sendTelegramFileWithCover(token, chatId, fileId, movie.poster, {
          caption: movieCaption,
          parseMode: 'HTML',
          replyMarkup: joinMarkup
        }).catch(() => {});
        if (cbQueryId) {
          callTelegramApi(token, 'answerCallbackQuery', { callback_query_id: cbQueryId }).catch(() => {});
        }
        return;
      } else {
        await callTelegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🎬 <b>${escapeHtml(movie.title)}</b>\n📁 <b>Quality:</b> ${escapeHtml(qLabel)}${q?.size ? ` (${escapeHtml(q.size)})` : ''}\n\n🔗 <b>Direct Link:</b>\n${ensureValidUrl(trimmedUrl)}\n\njoin - @DETFLIX_H`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: `📥 Download ${qLabel}`, url: ensureValidUrl(trimmedUrl) }],
              [{ text: '📢 Join @DETFLIX_H', url: 'https://t.me/DETFLIX_H' }]
            ]
          }
        }).catch(() => {});
        if (cbQueryId) {
          callTelegramApi(token, 'answerCallbackQuery', { callback_query_id: cbQueryId }).catch(() => {});
        }
        return;
      }
    }

    if (cbQueryId) {
      await callTelegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cbQueryId,
        text: `${getMovieSeasonLabel(movie, season)} (${qLabel}) ke episodes jaldi add honge!`,
        show_alert: true
      }).catch(() => {});
    }
    return;
  }

  // Sort episodes in ascending order (1, 2, 3...)
  episodes.sort((a, b) => a.episode - b.episode);

  const PAGE_SIZE = 10;
  const totalEpisodes = episodes.length;
  const totalPages = Math.max(1, Math.ceil(totalEpisodes / PAGE_SIZE));
  const currentPage = Math.max(1, Math.min(page, totalPages));
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const endIndex = Math.min(startIndex + PAGE_SIZE, totalEpisodes);
  const pageEpisodes = episodes.slice(startIndex, endIndex);

  const typeEmoji =
    movie.type === 'anime'
      ? '⛩️'
      : movie.type === 'kdrama'
      ? '🇰🇷'
      : movie.type === 'jdrama'
      ? '🇯🇵'
      : movie.type === 'cdrama'
      ? '🇨🇳'
      : '📺';

  const seasonSet = new Set<number>();
  if (Array.isArray(movie.episodes)) {
    movie.episodes.forEach(e => {
      if (e.season) seasonSet.add(e.season);
    });
  }
  if (Array.isArray(movie.qualities)) {
    movie.qualities.forEach(q => {
      if (Array.isArray(q.episodes)) {
        q.episodes.forEach(e => {
          if (e.season) seasonSet.add(e.season);
        });
      }
    });
  }
  const hasMultipleSeasons = seasonSet.size > 1;

  const menuText = hasMultipleSeasons || Boolean(movie.seasonLabels?.[String(season)]?.trim())
    ? `${typeEmoji} <b>${escapeHtml(movie.title)}</b>\n🌟 <b>${escapeHtml(getMovieSeasonLabel(movie, season))}</b> | 📁 <b>Quality:</b> ${escapeHtml(qLabel)}\n━━━━━━━━━━━━━━━━━━━━\n📥 <b>Episodes List (Page ${currentPage}/${totalPages}):</b>\n<i>Neeche diye gaye kisi bhi Episode par click karke download ya watch karein:</i>`
    : `${typeEmoji} <b>${escapeHtml(movie.title)}</b>\n📁 <b>Quality:</b> ${escapeHtml(qLabel)}\n━━━━━━━━━━━━━━━━━━━━\n📥 <b>Episodes List (Page ${currentPage}/${totalPages}):</b>\n<i>Neeche diye gaye kisi bhi Episode par click karke download ya watch karein:</i>`;

  const inlineKeyboard: Array<Array<{ text: string; url?: string; callback_data?: string }>> = [];

  // Build episode buttons: 2 per row (up to 10 episodes per page)
  let row: Array<{ text: string; url?: string; callback_data?: string }> = [];
  pageEpisodes.forEach((ep) => {
    const epNumStr = ep.episode < 10 ? `0${ep.episode}` : `${ep.episode}`;
    const epLabel = `🎬 Ep ${epNumStr}${ep.size ? ` (${ep.size})` : ''}`;
    const trimmedUrl = (ep.url || '').trim();

    let btn: { text: string; url?: string; callback_data?: string };
    if (isTelegramFileId(trimmedUrl)) {
      btn = { text: epLabel, callback_data: `sendep_${movie.id}_${qIdx}_s${season}_${ep.episode}` };
    } else if (trimmedUrl.startsWith('http://') || trimmedUrl.startsWith('https://')) {
      btn = { text: epLabel, url: ensureValidUrl(trimmedUrl) };
    } else if (trimmedUrl) {
      btn = { text: epLabel, callback_data: `sendep_${movie.id}_${qIdx}_s${season}_${ep.episode}` };
    } else {
      btn = { text: epLabel, callback_data: `sendep_${movie.id}_${qIdx}_s${season}_${ep.episode}` };
    }

    row.push(btn);
    if (row.length === 2) {
      inlineKeyboard.push([...row]);
      row = [];
    }
  });
  if (row.length > 0) {
    inlineKeyboard.push(row);
  }

  // Pagination navigation row (when total episodes > 10)
  if (totalPages > 1) {
    const navRow: Array<{ text: string; callback_data: string }> = [];
    if (currentPage > 1) {
      navRow.push({ text: '◀️ Prev', callback_data: `serep_${movie.id}_${qIdx}_s${season}_p${currentPage - 1}` });
    }
    navRow.push({ text: `📄 ${currentPage}/${totalPages}`, callback_data: 'noop_page' });
    if (currentPage < totalPages) {
      navRow.push({ text: 'Next ▶️', callback_data: `serep_${movie.id}_${qIdx}_s${season}_p${currentPage + 1}` });
    }
    // Back button: If multiple seasons, go back to Quality selection for that season. If 1 season, go back to main movie card!
    if (hasMultipleSeasons) {
      navRow.push({ text: '🔙 Back', callback_data: `ser_s_${movie.id}_${season}` });
    } else {
      navRow.push({ text: '🔙 Back', callback_data: `backtoqualities_${movie.id}` });
    }
    inlineKeyboard.push(navRow);
  } else {
    // Single page episodes: If multiple seasons, show Back to Qualities & Back to Seasons; if 1 season, show Back to Qualities
    if (hasMultipleSeasons) {
      inlineKeyboard.push([
        { text: '🔙 Back to Qualities', callback_data: `ser_s_${movie.id}_${season}` },
        { text: '🔙 Back to Seasons', callback_data: `backtoseasons_${movie.id}` }
      ]);
    } else {
      inlineKeyboard.push([
        { text: '🔙 Back to Qualities', callback_data: `backtoqualities_${movie.id}` }
      ]);
    }
  }

  // Edit the EXACT SAME message in-place ("isme hi episode hai, isme hi next hai, isme hi back hai")
  if (messageId) {
    // 1. Try editMessageCaption (for photo message)
    try {
      await callTelegramApi(token, 'editMessageCaption', {
        chat_id: chatId,
        message_id: messageId,
        caption: menuText,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
      return;
    } catch (capErr: any) {
      if (capErr?.message?.includes('message is not modified')) return;
    }

    // 2. Try editMessageText (for text message)
    try {
      await callTelegramApi(token, 'editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: menuText,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
      return;
    } catch (txtErr: any) {
      if (txtErr?.message?.includes('message is not modified')) return;
    }

    // 3. Try editMessageReplyMarkup (button update fallback)
    try {
      await callTelegramApi(token, 'editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: messageId,
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
      return;
    } catch (_) {}

    // When interacting with an existing message, NEVER send a second new message
    return;
  }

  // Only if no messageId exists at all (fresh delivery)
  await callTelegramApi(token, 'sendMessage', {
    chat_id: chatId,
    text: menuText,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: inlineKeyboard }
  });
}

/**
 * Returns unique release years sorted descending with title counts
 */
export function getAvailableYears(movies: MovieItem[]): Array<{ year: number; count: number }> {
  const map = new Map<number, number>();
  movies.forEach(m => {
    const y = Number(m.year);
    if (y && !isNaN(y) && y >= 1900 && y <= 2100) {
      map.set(y, (map.get(y) || 0) + 1);
    }
  });
  return Array.from(map.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, count]) => ({ year, count }));
}

/**
 * Sends all movies, anime, drama and series for a specific release year with interactive title buttons
 */
export async function sendYearMoviesResponse(
  token: string,
  chatId: number | string,
  year: number,
  page: number = 1,
  store: any,
  fromName: string,
  triggerQuery: string,
  replyToMessageId?: number,
  messageThreadId?: number
) {
  const PAGE_SIZE = 15;
  const matches = store.movies.filter((m: any) => Number(m.year) === year);

  if (matches.length === 0) {
    const availableYears = getAvailableYears(store.movies);
    const yearButtons: Array<Array<{ text: string; callback_data: string }>> = [];
    for (let i = 0; i < availableYears.length; i += 2) {
      const row = [
        { text: `📅 ${availableYears[i].year} (${availableYears[i].count})`, callback_data: `year_${availableYears[i].year}` }
      ];
      if (availableYears[i + 1]) {
        row.push({
          text: `📅 ${availableYears[i + 1].year} (${availableYears[i + 1].count})`,
          callback_data: `year_${availableYears[i + 1].year}`
        });
      }
      yearButtons.push(row);
    }
    yearButtons.push([
      { text: '📂 Categories', callback_data: 'cat_back' }
    ]);

    const msgParams: any = {
      chat_id: chatId,
      text: `📅 <b>Year ${year} Collection:</b>\n\nAbhi hamare catalog me saal <b>${year}</b> ka koi title available nahi hai.\n\nAap neeche diye gaye available release years browse kar sakte hain:`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: yearButtons }
    };
    if (replyToMessageId) msgParams.reply_to_message_id = replyToMessageId;
    if (messageThreadId) msgParams.message_thread_id = messageThreadId;

    try {
      await callTelegramApi(token, 'sendMessage', msgParams);
    } catch (_) {
      delete msgParams.reply_to_message_id;
      await callTelegramApi(token, 'sendMessage', msgParams);
    }

    addLog({
      type: 'outgoing',
      chatId,
      userName: fromName,
      query: triggerQuery,
      response: `No titles found for year ${year}. Sent available years list.`,
      status: 'not_found'
    });
    return;
  }

  const totalPages = Math.ceil(matches.length / PAGE_SIZE);
  const validPage = Math.max(1, Math.min(page, totalPages));
  const startIndex = (validPage - 1) * PAGE_SIZE;
  const pageItems = matches.slice(startIndex, startIndex + PAGE_SIZE);

  const keyboardRows = pageItems.map((m: any) => {
    const icon =
      m.type === 'anime'
        ? '⛩️'
        : m.type === 'kdrama'
        ? '🇰🇷'
        : m.type === 'jdrama'
        ? '🇯🇵'
        : m.type === 'cdrama'
        ? '🇨🇳'
        : m.type === 'series'
        ? '📺'
        : '🎬';
    const tag =
      m.type === 'anime'
        ? 'Anime'
        : m.type === 'kdrama'
        ? 'K-Drama'
        : m.type === 'jdrama'
        ? 'J-Drama'
        : m.type === 'cdrama'
        ? 'C-Drama'
        : m.type === 'series'
        ? 'Series'
        : 'Movie';
    return [
      { text: `${icon} ${m.title} [${tag}]`, callback_data: `movie_${m.id}` }
    ];
  });

  // Pagination navigation if titles exceed PAGE_SIZE
  if (totalPages > 1) {
    const navRow: Array<{ text: string; callback_data: string }> = [];
    if (validPage > 1) {
      navRow.push({ text: '◀️ Prev', callback_data: `year_${year}_p${validPage - 1}` });
    }
    navRow.push({ text: `📄 ${validPage}/${totalPages}`, callback_data: `year_${year}_p${validPage}` });
    if (validPage < totalPages) {
      navRow.push({ text: 'Next ▶️', callback_data: `year_${year}_p${validPage + 1}` });
    }
    keyboardRows.push(navRow);
  }

  // Footer navigation
  keyboardRows.push([
    { text: '📅 All Years', callback_data: 'cat_years' },
    { text: '📂 Categories', callback_data: 'cat_back' }
  ]);

  const pageNote = totalPages > 1 ? ` (Page ${validPage}/${totalPages})` : '';
  const yearTemplate = store.config?.yearMessageTemplate || '📅 <b>DETFLIX {year} Collection ({count} Titles){pageNote}:</b>\n\nNeeche <b>{year}</b> me release hue sabhi Movies, Web Series, Anime aur Drama diye gaye hain.\n\nDirect download links paane ke liye kisi bhi title par click karein:';
  const yearText = yearTemplate
    .replace(/{year}/g, String(year))
    .replace(/{count}/g, String(matches.length))
    .replace(/{pageNote}/g, pageNote);

  const successMsgParams: any = {
    chat_id: chatId,
    text: yearText,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: keyboardRows }
  };
  if (replyToMessageId) successMsgParams.reply_to_message_id = replyToMessageId;
  if (messageThreadId) successMsgParams.message_thread_id = messageThreadId;

  try {
    await callTelegramApi(token, 'sendMessage', successMsgParams);
  } catch (_) {
    delete successMsgParams.reply_to_message_id;
    await callTelegramApi(token, 'sendMessage', successMsgParams);
  }

  addLog({
    type: 'outgoing',
    chatId,
    userName: fromName,
    query: triggerQuery,
    response: `Sent ${pageItems.length} title buttons for year ${year} (total: ${matches.length})`,
    status: 'success'
  });
}

/**
 * Sends a list of all available release years in the database with title counts as interactive buttons
 */
export async function sendAllYearsMenu(
  token: string,
  chatId: number | string,
  store: any,
  fromName: string,
  triggerQuery: string,
  replyToMessageId?: number,
  messageThreadId?: number
) {
  const availableYears = getAvailableYears(store.movies);
  const yearButtons: Array<Array<{ text: string; callback_data: string }>> = [];

  for (let i = 0; i < availableYears.length; i += 2) {
    const row = [
      { text: `📅 ${availableYears[i].year} (${availableYears[i].count})`, callback_data: `year_${availableYears[i].year}` }
    ];
    if (availableYears[i + 1]) {
      row.push({
        text: `📅 ${availableYears[i + 1].year} (${availableYears[i + 1].count})`,
        callback_data: `year_${availableYears[i + 1].year}`
      });
    }
    yearButtons.push(row);
  }

  yearButtons.push([
    { text: '📂 Categories', callback_data: 'cat_back' }
  ]);

  const yearsMenuText = store.config?.yearsListMessage || '📅 <b>Browse By Release Year:</b>\n\nNeeche diye gaye kisi bhi saal (Year) par click karein aur us saal ki sabhi Movies, Series, Anime aur Drama ek click me dekhein:';

  const menuParams: any = {
    chat_id: chatId,
    text: yearsMenuText,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: yearButtons }
  };
  if (replyToMessageId) menuParams.reply_to_message_id = replyToMessageId;
  if (messageThreadId) menuParams.message_thread_id = messageThreadId;

  try {
    await callTelegramApi(token, 'sendMessage', menuParams);
  } catch (_) {
    delete menuParams.reply_to_message_id;
    await callTelegramApi(token, 'sendMessage', menuParams);
  }

  addLog({
    type: 'outgoing',
    chatId,
    userName: fromName,
    query: triggerQuery,
    response: `Sent list of ${availableYears.length} release years`,
    status: 'success'
  });
}

/**
 * Sends all movies, anime, drama and series for a specific category with interactive title buttons
 */
export async function sendCategoryTitlesResponse(
  token: string,
  chatId: number | string,
  categoryType: 'anime' | 'kdrama' | 'jdrama' | 'cdrama' | 'drama' | 'series' | 'movie',
  store: any,
  fromName: string,
  triggerQuery: string,
  replyToMessageId?: number,
  messageThreadId?: number
) {
  let matched: any[] = [];
  let headerTitle = '';
  let emoji = '';
  let emptyMsg = '';

  if (categoryType === 'anime') {
    emoji = '⛩️';
    headerTitle = 'DETFLIX Anime';
    matched = store.movies.filter((m: any) => m.type === 'anime');
    emptyMsg = 'Abhi anime titles add kiye ja rahe hain.';
  } else if (categoryType === 'kdrama') {
    emoji = '🇰🇷';
    headerTitle = 'DETFLIX K-Drama (Korean Drama)';
    matched = store.movies.filter((m: any) => m.type === 'kdrama');
    emptyMsg = 'Abhi K-Drama titles update ho rahe hain.';
  } else if (categoryType === 'jdrama') {
    emoji = '🇯🇵';
    headerTitle = 'DETFLIX J-Drama (Japanese Drama)';
    matched = store.movies.filter((m: any) => m.type === 'jdrama');
    emptyMsg = 'Abhi J-Drama titles update ho rahe hain.';
  } else if (categoryType === 'cdrama') {
    emoji = '🇨🇳';
    headerTitle = 'DETFLIX C-Drama (Chinese Drama)';
    matched = store.movies.filter((m: any) => m.type === 'cdrama');
    emptyMsg = 'Abhi C-Drama titles update ho rahe hain.';
  } else if (categoryType === 'drama') {
    emoji = '🎭';
    headerTitle = 'DETFLIX J, K, C Asian Dramas';
    matched = store.movies.filter((m: any) => m.type === 'kdrama' || m.type === 'jdrama' || m.type === 'cdrama');
    emptyMsg = 'Abhi Asian Drama titles update ho rahe hain.';
  } else if (categoryType === 'series') {
    emoji = '📺';
    headerTitle = 'DETFLIX Web Series';
    matched = store.movies.filter((m: any) => m.type === 'series');
    emptyMsg = 'Abhi Web Series titles update ho rahe hain.';
  } else {
    emoji = '🎬';
    headerTitle = 'DETFLIX Movies';
    matched = store.movies.filter((m: any) => m.type === 'movie' || (!m.type && (!m.episodes || m.episodes.length === 0)));
    emptyMsg = 'Abhi Movie titles update ho rahe hain.';
  }

  const categoryNavigation = [
    [
      { text: '🎬 Movies', callback_data: 'cat_movie' },
      { text: '📺 Web Series', callback_data: 'cat_series' }
    ],
    [
      { text: '⛩️ Anime', callback_data: 'cat_anime' },
      { text: '🇰🇷 K-Drama', callback_data: 'cat_kdrama' }
    ],
    [
      { text: '🇯🇵 J-Drama', callback_data: 'cat_jdrama' },
      { text: '🇨🇳 C-Drama', callback_data: 'cat_cdrama' }
    ],
    [
      { text: '🎭 All J, K, C Dramas', callback_data: 'cat_drama' },
      { text: '🔙 Categories', callback_data: 'cat_back' }
    ]
  ];

  if (matched.length === 0) {
    const emptyParams: any = {
      chat_id: chatId,
      text: `${emoji} <b>${headerTitle} Catalog:</b>\n\n${emptyMsg} Kripya baaki categories browse karein:`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: categoryNavigation }
    };
    if (replyToMessageId) emptyParams.reply_to_message_id = replyToMessageId;
    if (messageThreadId) emptyParams.message_thread_id = messageThreadId;

    try {
      await callTelegramApi(token, 'sendMessage', emptyParams);
    } catch (_) {
      delete emptyParams.reply_to_message_id;
      await callTelegramApi(token, 'sendMessage', emptyParams);
    }
    return;
  }

  const keyboardRows: Array<Array<{ text: string; callback_data: string }>> = matched.map((m: any) => [
    { text: `${emoji} ${m.title}${m.year ? ` (${m.year})` : ''}`, callback_data: `movie_${m.id}` }
  ]);
  keyboardRows.push([
    { text: '📅 By Year', callback_data: 'cat_years' },
    { text: '🔙 Categories', callback_data: 'cat_back' }
  ]);

  const catParams: any = {
    chat_id: chatId,
    text: `${emoji} <b>${headerTitle} (${matched.length} Titles):</b>\n\nDirect download links paane ke liye kisi bhi title par click karein:`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: keyboardRows }
  };
  if (replyToMessageId) catParams.reply_to_message_id = replyToMessageId;
  if (messageThreadId) catParams.message_thread_id = messageThreadId;

  try {
    await callTelegramApi(token, 'sendMessage', catParams);
  } catch (_) {
    delete catParams.reply_to_message_id;
    await callTelegramApi(token, 'sendMessage', catParams);
  }

  addLog({
    type: 'outgoing',
    chatId,
    userName: fromName,
    query: triggerQuery,
    response: `Sent ${matched.length} titles for category ${headerTitle}`,
    status: 'success'
  });
}

export async function processTelegramMessage(token: string, message: TelegramMessage, alreadyClaimedUpdate = false) {
  const chatId = message.chat.id;
  const isGroup = message.chat.type === 'group' || message.chat.type === 'supergroup' || Number(chatId) < 0 || String(chatId).startsWith('-');
  const fromName = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ') || (isGroup ? 'Group Member' : 'Subscriber');
  const username = message.from?.username;
  const rawText = (message.text || (message as any).caption || '').trim();

  // If this is an empty service message (e.g. member joined/left, pin) with no text and no files, ignore gracefully
  if (!rawText && !message.document && !message.video && !message.photo) {
    return;
  }

  // Deduplication Check 1: Fast in-memory check + avoid redundant 2nd Firestore RTT when update was just claimed
  if (message.message_id) {
    const msgKey = `${chatId}:${message.message_id}`;
    if (processedMessageKeys.has(msgKey)) {
      console.log(`[Telegram Bot] Deduplication: Message #${message.message_id} from chat ${chatId} already handled locally. Dropping duplicate.`);
      return;
    }
    processedMessageKeys.add(msgKey);

    if (!alreadyClaimedUpdate) {
      const claimedMsg = await claimTelegramMessageInFirebase(chatId, message.message_id);
      if (!claimedMsg) {
        console.log(`[Telegram Bot] Deduplication: Message #${message.message_id} in chat ${chatId} claimed by another instance. Dropping duplicate.`);
        return;
      }
    }
  }

  // Deduplication Check 2: Lock concurrent in-flight handling of the exact same query
  const cleanQuery = rawText.toLowerCase().trim();
  const senderIdForLock = message.from?.id || 'anon';
  const queryInFlightKey = `${chatId}:${senderIdForLock}:${cleanQuery}`;
  if (cleanQuery && inFlightQueryKeys.has(queryInFlightKey)) {
    console.log(`[Telegram Bot] Deduplication: Query "${cleanQuery}" is currently in-flight for chat ${chatId}. Dropping redundant trigger.`);
    return;
  }
  if (cleanQuery) {
    inFlightQueryKeys.add(queryInFlightKey);
  }

  try {
    // 1. Sync config rapidly (0ms if cached <5s, max 300ms RTT) so Forward ON/OFF is always fresh
    await Promise.race([getFreshConfig(), new Promise((r) => setTimeout(r, 300))]).catch(() => {});

    const store = getStore();
    const senderUserId = message.from && message.from.id ? message.from.id : undefined;

    // 2. IMMEDIATE BLOCKED GUARD:
    // If this chat or sender is blocked by admin:
    // STRICTLY REFUSE: Do not execute commands, do not send movies, do not register as active subscriber, do not unblock!
    // ONLY send the blocked notice with owner contact buttons.
    if (isChatBlocked(chatId, senderUserId)) {
      console.log(`[Telegram Bot] BLOCKED user/chat (${chatId} / ${senderUserId}) sent: "${rawText}". Refusing service & sending owner unblock notice.`);
      const blockedNotice = store.config?.blockedMessage ||
        `🚫 <b>Aapka account block kar diya gaya hai!</b>\n\n<b>Unblock premium</b>\n10rs - 1.month\n20rs - 2.month\n50rs - 6.month\n100rs - 1.year-1month free\n\n🔓 <b>Unblock karwane ke liye owner se contact karein:</b>\n👤 <b>Owner:</b> @movie8u\n👤 <b>Owner / Admin:</b> @DETFLIX_Tv`;

      const blockedParams: any = {
        chat_id: chatId,
        text: blockedNotice,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '👤 Contact @movie8u', url: 'https://t.me/movie8u' },
              { text: '👤 Contact @DETFLIX_Tv', url: 'https://t.me/DETFLIX_Tv' }
            ]
          ]
        }
      };
      if (message.message_id) blockedParams.reply_to_message_id = message.message_id;
      if (message.message_thread_id) blockedParams.message_thread_id = message.message_thread_id;

      try {
        await callTelegramApi(token, 'sendMessage', blockedParams);
      } catch (_) {
        delete blockedParams.reply_to_message_id;
        await callTelegramApi(token, 'sendMessage', blockedParams).catch(() => {});
      }

      addLog({
        type: 'outgoing',
        chatId,
        chatType: message.chat?.type as any,
        chatTitle: message.chat?.title,
        messageId: message.message_id,
        messageThreadId: message.message_thread_id,
        senderUserId,
        senderUserName: fromName,
        userName: fromName,
        query: rawText || 'Blocked query',
        response: '🚫 Blocked account: Sent unblock notice with owner contacts (@movie8u, @DETFLIX_Tv)',
        status: 'error'
      });

      if (cleanQuery) {
        inFlightQueryKeys.delete(queryInFlightKey);
      }
      return;
    }

    // 3. Register human sender as a subscriber ONLY IF NOT BLOCKED
    const senderId = message.from && !message.from.is_bot && message.from.id > 0 ? message.from.id : (isGroup ? null : chatId);
    if (senderId) {
      registerOrUpdateSubscriber(senderId, fromName, username);
      getUserProfilePhotoUrl(token, senderId)
        .then((pUrl) => {
          if (pUrl) registerOrUpdateSubscriber(senderId, fromName, username, pUrl);
        })
        .catch(() => {});
    }

    // 4. Keep group info updated
    if (isGroup) {
      if (!store.config.defaultGroupId || store.config.defaultGroupId !== Number(chatId)) {
        store.config.defaultGroupId = Number(chatId);
      }
      if (message.chat.title) {
        store.config.defaultGroupTitle = message.chat.title;
      }
    }

    // Check if user or admin sent a document or video directly to the bot
    const doc = message.document;
    const vid = message.video;
    if (doc || vid) {
      const file = doc || vid;
      const fileId = file?.file_id;
      const fileName = doc?.file_name || (vid ? 'Video file' : 'Document');
      const sizeMb = file?.file_size ? (file.file_size / (1024 * 1024)).toFixed(1) + ' MB' : '';

      if (fileId) {
        const typeNote = vid
          ? '✅ <i>Video File ID detected — Movie card ka poster thumbnail automatically video par dikhega!</i>'
          : '📄 <i>Document File ID detected — Note: Telegram video player thumbnail/cover sirf Video format me dikhta hai (Document format me nahi).</i>';
        const fileMsgParams: any = {
          chat_id: chatId,
          text: `📁 <b>Telegram File Received!</b>\n\n📄 <b>Name:</b> ${escapeHtml(fileName)}\n📦 <b>Size:</b> ${sizeMb}\n\n🔑 <b>Telegram File ID:</b>\n<code>${fileId}</code>\n\n${typeNote}\n\n💡 <b>Yeh Kaise Kaam Karta Hai?</b>\nAap is File ID ko web panel me movie ki quality (480p / 720p / 1080p) ke <b>Download URL</b> me paste kar sakte hain. Jab koi bhi user 480p button par click karega, to bot automatically usi chat me ye direct file bhej dega!`,
          parse_mode: 'HTML'
        };
        if (message.message_id) fileMsgParams.reply_to_message_id = message.message_id;
        if (message.message_thread_id) fileMsgParams.message_thread_id = message.message_thread_id;

        try {
          await callTelegramApi(token, 'sendMessage', fileMsgParams);
        } catch (_) {
          delete fileMsgParams.reply_to_message_id;
          await callTelegramApi(token, 'sendMessage', fileMsgParams);
        }

        addLog({
          type: 'incoming',
          chatId,
          chatType: message.chat?.type as any,
          chatTitle: message.chat?.title,
          messageId: message.message_id,
          messageThreadId: message.message_thread_id,
          senderUserId: message.from?.id,
          senderUserName: fromName,
          userName: fromName,
          query: `File Upload: ${fileName}`,
          response: `Captured File ID: ${fileId.slice(0, 15)}...`,
          status: 'success'
        });
        return;
      }
    }

    // Check if user or admin sent a photo directly to the bot
    const photoArr = message.photo;
    if (photoArr && photoArr.length > 0) {
      const largestPhoto = photoArr[photoArr.length - 1];
      const fileId = largestPhoto.file_id;

      const photoMsgParams: any = {
        chat_id: chatId,
        text: `🖼️ <b>Telegram Photo Received!</b>\n\n🔑 <b>Photo File ID:</b>\n<code>${fileId}</code>\n\n💡 <b>Yeh Kaise Kaam Karta Hai?</b>\nAap is Photo File ID ko web panel me movie ke <b>Poster Image URL</b> me paste kar sakte hain. Jab bhi koi user movie search karega, bot yahi photo poster ke roop me bhejega!`,
        parse_mode: 'HTML'
      };
      if (message.message_id) photoMsgParams.reply_to_message_id = message.message_id;
      if (message.message_thread_id) photoMsgParams.message_thread_id = message.message_thread_id;

      try {
        await callTelegramApi(token, 'sendMessage', photoMsgParams);
      } catch (_) {
        delete photoMsgParams.reply_to_message_id;
        await callTelegramApi(token, 'sendMessage', photoMsgParams);
      }

      addLog({
        type: 'incoming',
        chatId,
        chatType: message.chat?.type as any,
        chatTitle: message.chat?.title,
        messageId: message.message_id,
        messageThreadId: message.message_thread_id,
        senderUserId: message.from?.id,
        senderUserName: fromName,
        userName: fromName,
        query: `Photo Upload (${largestPhoto.width}x${largestPhoto.height})`,
        response: `Captured Photo ID: ${fileId.slice(0, 15)}...`,
        status: 'success'
      });
      return;
    }

  // 1. /start command (supports /start, /start 2026, /start year_2026, /start years, /start movie_id)
  const startMatch = rawText.match(/^\/start(?:@\w+)?(?:\s+(.+))?$/i);
  if (startMatch) {
    const startParam = (startMatch[1] || '').trim();

    if (startParam) {
      // Check if start param is a 4-digit release year e.g. "2026", "year_2026", "year2026", "2025"
      const paramYearMatch = startParam.match(/^(?:year_?|y)?(19\d{2}|20\d{2})$/i);
      if (paramYearMatch) {
        const year = parseInt(paramYearMatch[1], 10);
        await sendYearMoviesResponse(token, chatId, year, 1, store, fromName, rawText, message.message_id, message.message_thread_id);
        return;
      }

      // Check if start param is "years" or "all_years"
      if (/^(?:years|all_years|by_year)$/i.test(startParam)) {
        await sendAllYearsMenu(token, chatId, store, fromName, rawText, message.message_id, message.message_thread_id);
        return;
      }

      // Check if start param is a movie code (e.g. from https://t.me/Allmovie8u_bot?start=CODE) or movie ID
      const cleanParam = startParam.startsWith('movie_') ? startParam.replace('movie_', '') : startParam;
      const movie = store.movies.find(m =>
        (m.code && m.code.toLowerCase() === cleanParam.toLowerCase()) ||
        m.id.toLowerCase() === cleanParam.toLowerCase() ||
        m.id.replace(/^m-/, '').toLowerCase() === cleanParam.toLowerCase() ||
        (m.id === 'm-' + cleanParam) ||
        (m.aliases && m.aliases.some(a => a.toLowerCase() === cleanParam.toLowerCase())) ||
        m.title.toLowerCase() === cleanParam.toLowerCase()
      );
      if (movie) {
        const senderLockKey = message.from?.id || 'anon';
        const startMovieKey = `${chatId}:${senderLockKey}:startmovie:${movie.id}`;
        if (Date.now() - (recentDeliveries.get(startMovieKey) || 0) < 15000) {
          console.log(`[Telegram Bot] Deduplication: /start deep-link for "${movie.title}" already sent recently. Skipping.`);
          return;
        }
        recentDeliveries.set(startMovieKey, Date.now());

        movie.downloadsCount = (movie.downloadsCount || 0) + 1;
        saveData(store);
        const formatted = formatMovieTelegramResponse(movie);
        let sentSuccessfully = false;
        if (movie.poster) {
          const photoParams: any = {
            chat_id: chatId,
            caption: formatted.caption,
            parse_mode: 'HTML',
            reply_markup: formatted.reply_markup
          };
          if (message.message_id) photoParams.reply_to_message_id = message.message_id;
          if (message.message_thread_id) photoParams.message_thread_id = message.message_thread_id;
          const pRes = await sendMoviePosterPhoto(token, movie.poster, photoParams, 3500).catch(() => null);
          if (pRes) {
            sentSuccessfully = true;
          }
        }
        if (!sentSuccessfully) {
          const txtParams: any = {
            chat_id: chatId,
            text: formatted.text,
            parse_mode: 'HTML',
            reply_markup: formatted.reply_markup
          };
          if (message.message_id) txtParams.reply_to_message_id = message.message_id;
          if (message.message_thread_id) txtParams.message_thread_id = message.message_thread_id;
          try {
            await callTelegramApi(token, 'sendMessage', txtParams);
          } catch (_) {
            delete txtParams.reply_to_message_id;
            await callTelegramApi(token, 'sendMessage', txtParams);
          }
        }
        addLog({
          type: 'outgoing',
          chatId,
          chatType: message.chat?.type as any,
          chatTitle: message.chat?.title,
          messageId: message.message_id,
          messageThreadId: message.message_thread_id,
          senderUserId: message.from?.id,
          senderUserName: fromName,
          userName: fromName,
          query: rawText,
          matchedTitle: movie.title,
          response: `Delivered movie card for "${movie.title}" via /start deep-link`,
          status: 'success'
        });
        return;
      }
    }

    // Default /start welcome message with categories & year browsing
    const welcomeText = store.config.welcomeMessage || '🎬 <b>Welcome to DETFLIX!</b>\n\n🍿 Yahan aapko sabhi latest Movies, Web Series, J, K, C Drama aur Anime ke direct download links milenge.\n\n🔍 <i>Bas kisi bhi movie ya series ka naam likhkar bhejein!</i>\n\n📅 <i>Aap saal ke hisaab se bhi khoj sakte hain: /2026, /2025 ya /years</i>';

    const inlineKeyboard: Array<Array<{ text: string; callback_data?: string; url?: string }>> = [
      [
        { text: '🎬 Movies', callback_data: 'cat_movie' },
        { text: '📺 Web Series', callback_data: 'cat_series' }
      ],
      [
        { text: '⛩️ Anime', callback_data: 'cat_anime' },
        { text: '🇰🇷 K-Drama', callback_data: 'cat_kdrama' }
      ],
      [
        { text: '🇯🇵 J-Drama', callback_data: 'cat_jdrama' },
        { text: '🇨🇳 C-Drama', callback_data: 'cat_cdrama' }
      ],
      [
        { text: '🎭 All J, K, C Dramas', callback_data: 'cat_drama' },
        { text: '📅 Browse By Year', callback_data: 'cat_years' }
      ]
    ];

    if ((store.config as any).channelUrl) {
      inlineKeyboard.push([
        { text: '📢 Official Channel', url: ensureValidUrl((store.config as any).channelUrl) }
      ]);
    }

    try {
      const startParams: any = {
        chat_id: chatId,
        text: welcomeText,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: inlineKeyboard }
      };
      if (message.message_id) startParams.reply_to_message_id = message.message_id;
      if (message.message_thread_id) startParams.message_thread_id = message.message_thread_id;
      try {
        await callTelegramApi(token, 'sendMessage', startParams);
      } catch (_) {
        delete startParams.reply_to_message_id;
        await callTelegramApi(token, 'sendMessage', startParams);
      }
      addLog({
        type: 'outgoing',
        chatId,
        chatType: message.chat?.type as any,
        chatTitle: message.chat?.title,
        messageId: message.message_id,
        messageThreadId: message.message_thread_id,
        senderUserId: message.from?.id,
        senderUserName: fromName,
        userName: fromName,
        query: '/start',
        response: 'Sent DETFLIX welcome message with categories & year options',
        status: 'success'
      });
    } catch (e: any) {
      console.error('Error sending /start:', e);
    }
    return;
  }

  // 2. Direct slash year command e.g. /2026, /2025, /2024, /year2026, /year_2026, /y2026
  const slashYearMatch = rawText.match(/^\/(?:year_?|y)?(19\d{2}|20\d{2})(?:@\w+)?$/i);
  if (slashYearMatch) {
    const year = parseInt(slashYearMatch[1], 10);
    await sendYearMoviesResponse(token, chatId, year, 1, store, fromName, rawText, message.message_id, message.message_thread_id);
    return;
  }

  // 3. /year or /years command (e.g. "/years", "/year", "/year 2026", "/years 2025")
  const yearCmdMatch = rawText.match(/^\/(?:years?)(?:@\w+)?(?:\s+(.+))?$/i);
  if (yearCmdMatch) {
    const arg = (yearCmdMatch[1] || '').trim();
    if (arg) {
      const parsedYear = parseInt(arg.replace(/[^\d]/g, ''), 10);
      if (parsedYear >= 1900 && parsedYear <= 2100) {
        await sendYearMoviesResponse(token, chatId, parsedYear, 1, store, fromName, rawText, message.message_id, message.message_thread_id);
        return;
      }
    }
    await sendAllYearsMenu(token, chatId, store, fromName, rawText, message.message_id, message.message_thread_id);
    return;
  }

  // 4. Plain text year query e.g. "2026", "2025", "year 2026"
  const plainYearMatch = rawText.match(/^(?:year\s+)?(19\d{2}|20\d{2})$/i);
  if (plainYearMatch) {
    const year = parseInt(plainYearMatch[1], 10);
    await sendYearMoviesResponse(token, chatId, year, 1, store, fromName, rawText, message.message_id, message.message_thread_id);
    return;
  }

  // 5. /help command
  if (/^\/help(?:@\w+)?$/i.test(rawText)) {
    const helpMsg = store.config?.helpMessage || 'ℹ️ <b>Movie & J, K, C Drama Bot Help Guide</b>\n\n1. <b>Direct Search:</b> Bas kisi bhi movie, series ya drama ka naam likhkar bhejein (e.g. <code>Pushpa 2</code>, <code>Stranger Things</code>).\n\n2. <b>Year-wise Browse:</b> Saal ke hisaab se sabhi titles dekhne ke liye command bhejein:\n• <code>/start 2026</code> ya <code>/2026</code>\n• <code>/start 2025</code> ya <code>/2025</code>\n• <code>/years</code> - Sabhi available release years list\n\n3. <b>Categories:</b> Catalog se Movies, Web Series, J, K, C Drama aur Anime browse karein.\n\n4. <b>Not Found:</b> Agar koi title na mile, to request admin tak pahunch jati hai ya owner (@movie8u) se contact karein.';
    const helpParams: any = {
      chat_id: chatId,
      text: helpMsg,
      parse_mode: 'HTML'
    };
    if (message.message_id) helpParams.reply_to_message_id = message.message_id;
    if (message.message_thread_id) helpParams.message_thread_id = message.message_thread_id;
    try {
      await callTelegramApi(token, 'sendMessage', helpParams);
    } catch (_) {
      delete helpParams.reply_to_message_id;
      await callTelegramApi(token, 'sendMessage', helpParams);
    }
    addLog({
      type: 'outgoing',
      chatId,
      chatType: message.chat?.type as any,
      chatTitle: message.chat?.title,
      messageId: message.message_id,
      messageThreadId: message.message_thread_id,
      senderUserId: message.from?.id,
      senderUserName: fromName,
      userName: fromName,
      query: rawText,
      response: 'Sent /help guidance message',
      status: 'success'
    });
    return;
  }

  // 6. /trending command
  if (/^\/trending(?:@\w+)?$/i.test(rawText)) {
    const trending = store.movies.slice(0, 5);
    let trendingMsg = store.config?.trendingMessage || '🔥 <b>Today\'s Trending Movies & Series:</b>\n\n';
    if (!trendingMsg.endsWith('\n\n')) trendingMsg += '\n\n';
    const keyboardRows: Array<Array<{ text: string; callback_data: string }>> = [];

    trending.forEach((m: any, idx: number) => {
      trendingMsg += `${idx + 1}. <b>${m.title}</b> (${m.year}) - ⭐ ${m.rating}\n`;
      keyboardRows.push([{ text: `📥 ${m.title}`, callback_data: `movie_${m.id}` }]);
    });

    const trendingParams: any = {
      chat_id: chatId,
      text: trendingMsg,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: keyboardRows }
    };
    if (message.message_id) trendingParams.reply_to_message_id = message.message_id;
    if (message.message_thread_id) trendingParams.message_thread_id = message.message_thread_id;
    try {
      await callTelegramApi(token, 'sendMessage', trendingParams);
    } catch (_) {
      delete trendingParams.reply_to_message_id;
      await callTelegramApi(token, 'sendMessage', trendingParams);
    }
    addLog({
      type: 'outgoing',
      chatId,
      chatType: message.chat?.type as any,
      chatTitle: message.chat?.title,
      messageId: message.message_id,
      messageThreadId: message.message_thread_id,
      senderUserId: message.from?.id,
      senderUserName: fromName,
      userName: fromName,
      query: rawText,
      response: `Sent /trending top ${trending.length} titles`,
      status: 'success'
    });
    return;
  }

  // 7. Category direct commands (/anime, /kdrama, /jdrama, /cdrama, /drama, /movies, /series)
  if (/^\/anime(?:@\w+)?$/i.test(rawText)) {
    await sendCategoryTitlesResponse(token, chatId, 'anime', store, fromName, rawText, message.message_id, message.message_thread_id);
    return;
  }
  if (/^\/kdrama(?:@\w+)?$/i.test(rawText)) {
    await sendCategoryTitlesResponse(token, chatId, 'kdrama', store, fromName, rawText, message.message_id, message.message_thread_id);
    return;
  }
  if (/^\/jdrama(?:@\w+)?$/i.test(rawText)) {
    await sendCategoryTitlesResponse(token, chatId, 'jdrama', store, fromName, rawText, message.message_id, message.message_thread_id);
    return;
  }
  if (/^\/cdrama(?:@\w+)?$/i.test(rawText)) {
    await sendCategoryTitlesResponse(token, chatId, 'cdrama', store, fromName, rawText, message.message_id, message.message_thread_id);
    return;
  }
  if (/^\/(?:drama|dramas|asiandrama)(?:@\w+)?$/i.test(rawText)) {
    await sendCategoryTitlesResponse(token, chatId, 'drama', store, fromName, rawText, message.message_id, message.message_thread_id);
    return;
  }
  if (/^\/(?:movies?|films?)(?:@\w+)?$/i.test(rawText)) {
    await sendCategoryTitlesResponse(token, chatId, 'movie', store, fromName, rawText, message.message_id, message.message_thread_id);
    return;
  }
  if (/^\/(?:series|webseries)(?:@\w+)?$/i.test(rawText)) {
    await sendCategoryTitlesResponse(token, chatId, 'series', store, fromName, rawText, message.message_id, message.message_thread_id);
    return;
  }

  // 8. Custom commands configured by admin (e.g. /rules, /group, /contact, etc.)
  if (Array.isArray(store.config?.customCommands) && store.config.customCommands.length > 0) {
    const cmdMatch = rawText.match(/^\/([a-zA-Z0-9_]+)(?:@\w+)?$/);
    if (cmdMatch) {
      const commandName = cmdMatch[1].toLowerCase();
      const matched = store.config.customCommands.find((c: any) => c.command.toLowerCase() === commandName);
      if (matched) {
        const customParams: any = {
          chat_id: chatId,
          text: matched.response,
          parse_mode: 'HTML'
        };
        if (message.message_id) customParams.reply_to_message_id = message.message_id;
        if (message.message_thread_id) customParams.message_thread_id = message.message_thread_id;
        try {
          await callTelegramApi(token, 'sendMessage', customParams);
        } catch (_) {
          delete customParams.reply_to_message_id;
          await callTelegramApi(token, 'sendMessage', customParams);
        }
        addLog({
          type: 'outgoing',
          chatId,
          chatType: message.chat?.type as any,
          chatTitle: message.chat?.title,
          messageId: message.message_id,
          messageThreadId: message.message_thread_id,
          senderUserId: message.from?.id,
          senderUserName: fromName,
          userName: fromName,
          query: rawText,
          response: `Replied to custom command /${matched.command}`,
          status: 'success'
        });
        return;
      }
    }
  }

  // Movie or drama search query!
  // Send "typing" action in background without blocking response
  const actionPayload: any = {
    chat_id: chatId,
    action: 'typing'
  };
  if (message.message_thread_id) {
    actionPayload.message_thread_id = message.message_thread_id;
  }
  callTelegramApi(token, 'sendChatAction', actionPayload).catch(() => {});

  // Clean rawText of bot mentions (@allmovie8u_bot) and slash prefixes
  const sanitizedQuery = rawText
    .replace(/@\w+/gi, '')
    .replace(/^\/(?:search|find|movie|m|get|download)\s+/i, '')
    .trim();

  // 1. Instant local movie search + regex episode parsing FIRST (0ms - never stall normal movie queries on AI)
  let episodeReq = parseEpisodeQuery(sanitizedQuery || rawText);
  const preSearch = searchMovies(sanitizedQuery || rawText, store.movies);

  // Only invoke Gemini AI parser if regex didn't match, no exact title matched, AND query actually uses explicit episode tokens
  if (
    !episodeReq.isEpisodeRequest &&
    !preSearch.exact &&
    /(?:\b(?:episode|episodes|eps|ep|bhag|part)\b|\b(?:ep|s)\d+\b)/i.test(rawText)
  ) {
    const aiParsed = await parseQueryWithAI(rawText, store.movies.map(m => m.title));
    if (aiParsed && aiParsed.isEpisodeRequest) {
      episodeReq = aiParsed;
    }
  }

  if (episodeReq.isEpisodeRequest && episodeReq.episodes.length > 0 && episodeReq.title) {
    // Find matching movie with fuzzy search
    let targetMovie: MovieItem | undefined;
    const searchRes = searchMovies(episodeReq.title, store.movies);
    if (searchRes.exact) {
      targetMovie = searchRes.exact;
    } else if (searchRes.matches.length > 0) {
      targetMovie = searchRes.matches[0];
    }

    if (targetMovie) {
      const senderLockKey = message.from?.id || 'anon';
      const epDeliveryKey = `${chatId}:${senderLockKey}:ep:${targetMovie.id}:${episodeReq.season}:${episodeReq.episodes.join(',')}`;
      if (Date.now() - (recentDeliveries.get(epDeliveryKey) || 0) < 15000) {
        console.log(`[Telegram Bot] Deduplication: Episodes for "${targetMovie.title}" already delivered recently. Skipping duplicate.`);
        return;
      }
      recentDeliveries.set(epDeliveryKey, Date.now());

      // Find matching quality (e.g. 720p, 480p, 1080p)
      const qList = targetMovie.qualities || [];
      let qIdx = 0;
      if (episodeReq.quality) {
        const foundIdx = qList.findIndex(q =>
          q.label.toLowerCase().includes(episodeReq.quality!.toLowerCase()) ||
          episodeReq.quality!.toLowerCase().includes(q.label.toLowerCase())
        );
        if (foundIdx !== -1) {
          qIdx = foundIdx;
        }
      }

      // Deliver requested episodes in sequential order
      let deliveredCount = 0;
      const notFoundEps: number[] = [];

      for (let i = 0; i < episodeReq.episodes.length; i++) {
        const epNum = episodeReq.episodes[i];
        const res = await deliverSingleEpisode(
          token,
          chatId,
          targetMovie,
          episodeReq.season,
          qIdx,
          epNum,
          fromName,
          message.message_id,
          message.message_thread_id,
          i === 0
        );
        if (res.success) {
          deliveredCount++;
          if (episodeReq.episodes.length > 1) {
            await new Promise(r => setTimeout(r, 350));
          }
        } else {
          notFoundEps.push(epNum);
        }
      }

      if (notFoundEps.length > 0 && deliveredCount === 0) {
        await callTelegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `⚠️ <b>${escapeHtml(targetMovie.title)}</b> me Episode ${notFoundEps.join(', ')} abhi upload nahi hua hai!`,
          parse_mode: 'HTML'
        });
      }

      if (deliveredCount > 0) {
        return; // Successfully delivered requested episodes directly to user!
      }
    }
  }

  const { exact, matches } = preSearch;

  if (exact) {
    // Deduplication Layer 3: Ensure this movie is sent strictly ONCE per user (15s window)
    const senderLockKey = message.from?.id || 'anon';
    const movieDeliveryKey = `${chatId}:${senderLockKey}:movie:${exact.id}`;
    const lastSentTime = recentDeliveries.get(movieDeliveryKey) || 0;
    if (Date.now() - lastSentTime < 15000) {
      console.log(`[Telegram Bot] Deduplication: Movie "${exact.title}" already sent to user in chat ${chatId} recently. Skipping duplicate.`);
      return;
    }
    recentDeliveries.set(movieDeliveryKey, Date.now());
    recentDeliveries.set(`${chatId}:${senderLockKey}:query:${cleanQuery}`, Date.now());

    // Increment download/view count
    exact.downloadsCount = (exact.downloadsCount || 0) + 1;
    saveData(store);

    const formatted = formatMovieTelegramResponse(exact);

    try {
      let sentSuccessfully = false;
      if (exact.poster) {
        const pRes = await sendMoviePosterPhoto(
          token,
          exact.poster,
          {
            chat_id: chatId,
            caption: formatted.caption,
            parse_mode: 'HTML',
            reply_to_message_id: message.message_id,
            message_thread_id: message.message_thread_id,
            reply_markup: formatted.reply_markup
          },
          3500
        ).catch(() => null);
        if (pRes) {
          sentSuccessfully = true;
        }
      }

      if (!sentSuccessfully) {
        try {
          await callTelegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: formatted.text,
            parse_mode: 'HTML',
            reply_to_message_id: message.message_id,
            message_thread_id: message.message_thread_id,
            reply_markup: formatted.reply_markup
          });
          sentSuccessfully = true;
        } catch (htmlErr: any) {
          console.warn('[Telegram Bot] HTML sendMessage with reply_to failed:', htmlErr.message);
          try {
            await callTelegramApi(token, 'sendMessage', {
              chat_id: chatId,
              text: formatted.text,
              parse_mode: 'HTML',
              message_thread_id: message.message_thread_id,
              reply_markup: formatted.reply_markup
            });
            sentSuccessfully = true;
          } catch (retryErr: any) {
            // Plain text fallback
            const plainMsg = `🎬 ${exact.title} (${exact.year})\n\n⭐ Rating: ${exact.rating}/10\n🎭 Genres: ${(exact.genres || []).join(', ')}\n\n📥 Download Links:\n` +
              (exact.qualities || []).map(q => `• ${q.label}: ${q.url}`).join('\n');
            await callTelegramApi(token, 'sendMessage', {
              chat_id: chatId,
              text: plainMsg,
              reply_to_message_id: message.message_id,
              message_thread_id: message.message_thread_id
            });
            sentSuccessfully = true;
          }
        }
      }

      addLog({
        type: 'outgoing',
        chatId,
        chatType: message.chat?.type as any,
        chatTitle: message.chat?.title,
        messageId: message.message_id,
        messageThreadId: message.message_thread_id,
        senderUserId: message.from?.id,
        senderUserName: fromName,
        userName: fromName,
        query: rawText,
        matchedTitle: exact.title,
        response: `Sent download links for "${exact.title}"`,
        status: 'success'
      });
    } catch (err: any) {
      console.error('[Telegram Bot] Error sending movie reply:', err);
      addLog({
        type: 'outgoing',
        chatId,
        chatType: message.chat?.type as any,
        chatTitle: message.chat?.title,
        messageId: message.message_id,
        messageThreadId: message.message_thread_id,
        senderUserId: message.from?.id,
        senderUserName: fromName,
        userName: fromName,
        query: rawText,
        matchedTitle: exact.title,
        response: `Failed to deliver reply: ${err.message}`,
        status: 'error'
      });
    }
  } else if (matches.length > 0) {
    const senderLockKey = message.from?.id || 'anon';
    const matchesDeliveryKey = `${chatId}:${senderLockKey}:matches:${cleanQuery}`;
    if (Date.now() - (recentDeliveries.get(matchesDeliveryKey) || 0) < 15000) {
      console.log(`[Telegram Bot] Deduplication: Matches suggestions already sent to chat ${chatId}. Skipping duplicate.`);
      return;
    }
    recentDeliveries.set(matchesDeliveryKey, Date.now());

    // Multiple close matches
    let reply = `🔍 <b>Multiple results found for "${escapeHtml(sanitizedQuery || rawText)}". Select one:</b>\n\n`;
    const keyboardRows: Array<Array<{ text: string; callback_data: string }>> = [];

    matches.slice(0, 8).forEach((m) => {
      const typeLabel = m.type === 'kdrama' ? '🎭 J, K, C Drama' : m.type === 'series' ? '📺 Web Series' : m.type === 'anime' ? '⛩️ Anime' : '🎬 Movie';
      reply += `• <b>${escapeHtml(m.title)}</b> (${m.year || 'Latest'}) - ${typeLabel}\n`;
      keyboardRows.push([{ text: `📥 ${m.title}`, callback_data: `movie_${m.id}` }]);
    });

    try {
      await callTelegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: reply,
        parse_mode: 'HTML',
        reply_to_message_id: message.message_id,
        message_thread_id: message.message_thread_id,
        reply_markup: { inline_keyboard: keyboardRows }
      });
    } catch (_) {
      await callTelegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: reply,
        parse_mode: 'HTML',
        message_thread_id: message.message_thread_id,
        reply_markup: { inline_keyboard: keyboardRows }
      });
    }

    addLog({
      type: 'outgoing',
      chatId,
      chatType: message.chat?.type as any,
      chatTitle: message.chat?.title,
      messageId: message.message_id,
      messageThreadId: message.message_thread_id,
      senderUserId: message.from?.id,
      senderUserName: fromName,
      userName: fromName,
      query: rawText,
      response: `Sent ${matches.length} matching suggestions`,
      status: 'success'
    });
  } else {
    // User requested: "not found remove a bot me a movie nahi hai to massage nahi he"
    // If movie/drama is not found in catalog, do NOT send any message to chat! Keep completely silent.
    const isGreetingOrTag = /^(?:hi|hello|hey|start|namaste|salam)$/i.test(sanitizedQuery.toLowerCase());
    if (isGreetingOrTag) {
      const welcomeText = store.config.welcomeMessage || `👋 <b>Hello ${escapeHtml(fromName)}! Welcome to DETFLIX!</b>\n\n🍿 Yahan aapko sabhi latest Movies, Web Series, J, K, C Drama aur Anime milenge.\n\n🔍 <i>Bas kisi bhi movie ya drama ka naam likhkar bhejein, bot direct download link de dega!</i>`;
      try {
        await callTelegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: welcomeText,
          parse_mode: 'HTML',
          reply_to_message_id: message.message_id,
          message_thread_id: message.message_thread_id
        });
      } catch (_) {}
    } else {
      console.log(`[Telegram Bot] Title "${rawText}" not in catalog. Silent mode: sending NO message.`);
    }

    addLog({
      type: 'incoming',
      chatId,
      chatType: message.chat?.type as any,
      chatTitle: message.chat?.title,
      messageId: message.message_id,
      messageThreadId: message.message_thread_id,
      senderUserId: message.from?.id,
      senderUserName: fromName,
      userName: fromName,
      query: rawText,
      response: 'Title not found in catalog (Logged for Admin Reply)',
      status: 'not_found'
    });
  }
} finally {
  if (cleanQuery) {
    inFlightQueryKeys.delete(queryInFlightKey);
  }
}
}

export async function processCallbackQuery(token: string, cbQuery: NonNullable<TelegramUpdate['callback_query']>) {
  if (cbQuery.id) {
    if (processedCallbackQueryIds.has(cbQuery.id)) {
      console.log(`[Telegram Bot] Deduplication: Callback query #${cbQuery.id} already processed. Skipping.`);
      return;
    }
    processedCallbackQueryIds.add(cbQuery.id);
  }

  const data = cbQuery.data || '';
  const chatId = cbQuery.message?.chat.id || cbQuery.from.id;

  // Instantly acknowledge callback query to stop Telegram button spinner (< 50ms)
  callTelegramApi(token, 'answerCallbackQuery', {
    callback_query_id: cbQuery.id
  }).catch(() => {});

  // Fast config sync (0ms if cached <5s, max 300ms RTT) so Forward ON/OFF applies immediately
  await Promise.race([getFreshConfig(), new Promise((r) => setTimeout(r, 300))]).catch(() => {});
  const store = getStore();
  const mustProtectAndUpgrade =
    isForwardDisabledForChat(chatId, cbQuery.from?.id) &&
    Boolean(cbQuery.message) &&
    !(cbQuery.message as any)?.has_protected_content;

  // If user or chat is blocked, show alert and reject
  if (isChatBlocked(chatId, cbQuery.from?.id)) {
    callTelegramApi(token, 'answerCallbackQuery', {
      callback_query_id: cbQuery.id,
      text: '🚫 Aapka account block hai! Unblock karwane ke liye owner se contact karein: @movie8u, @DETFLIX_Tv',
      show_alert: true
    }).catch(() => {});
    return;
  }

  // No-op for page indicator button
  if (data === 'noop_page') {
    return;
  }

  // Interactive Poll Voting: pollvote_{broadcastId}_{optionIndex}
  if (data.startsWith('pollvote_')) {
    const parts = data.split('_'); // ['pollvote', broadcastId, optionIndex]
    const broadcastId = parts[1];
    const optionIdx = parseInt(parts[2], 10);

    const broadcast = store.broadcasts.find(b => b.id === broadcastId);
    if (!broadcast || !broadcast.pollOptions || optionIdx >= broadcast.pollOptions.length) {
      callTelegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cbQuery.id,
        text: '⚠️ Yeh poll expire ya remove ho chuka hai.',
        show_alert: true
      }).catch(() => {});
      return;
    }

    if (!Array.isArray(broadcast.pollVotes)) {
      broadcast.pollVotes = [];
    }

    const voterChatId = String(chatId);
    const firstName = cbQuery.from.first_name || '';
    const lastName = cbQuery.from.last_name || '';
    const voterName = [firstName, lastName].filter(Boolean).join(' ') || 'User';
    const voterUsername = cbQuery.from.username ? `@${cbQuery.from.username}` : undefined;
    const chosenOption = broadcast.pollOptions[optionIdx];

    const existingVoteIndex = broadcast.pollVotes.findIndex(v => String(v.chatId) === voterChatId);
    const isChangeVote = existingVoteIndex !== -1;

    if (isChangeVote) {
      broadcast.pollVotes[existingVoteIndex] = {
        chatId: voterChatId,
        userName: voterName,
        username: voterUsername,
        optionIndex: optionIdx,
        optionText: chosenOption,
        votedAt: new Date().toISOString()
      };
    } else {
      broadcast.pollVotes.push({
        chatId: voterChatId,
        userName: voterName,
        username: voterUsername,
        optionIndex: optionIdx,
        optionText: chosenOption,
        votedAt: new Date().toISOString()
      });
    }

    saveData(store);
    saveBroadcastToFirebase(broadcast).catch(() => {});

    addLog({
      type: 'incoming',
      chatId,
      userName: voterName,
      query: `Poll Vote: ${chosenOption}`,
      response: `Recorded vote for poll "${broadcast.title}"`,
      status: 'success'
    });

    const confirmationText = isChangeVote
      ? `🔄 Vote badal kar "${chosenOption}" kar diya gaya!`
      : `✅ Aapka vote darj ho gaya: "${chosenOption}"! Shukriya!`;

    callTelegramApi(token, 'answerCallbackQuery', {
      callback_query_id: cbQuery.id,
      text: confirmationText,
      show_alert: false
    }).catch(() => {});

    // Update message buttons with live vote counts & selection mark (No 1, 2 numbers)
    try {
      const messageId = cbQuery.message?.message_id;
      if (messageId) {
        const newKeyboard: Array<Array<{ text: string; callback_data?: string; url?: string }>> = broadcast.pollOptions.map((optText, idx) => {
          const optVotes = broadcast.pollVotes!.filter(v => v.optionIndex === idx).length;
          const isSelected = idx === optionIdx;
          const prefix = isSelected ? '✅ ' : '';
          return [{
            text: optVotes > 0 ? `${prefix}${optText} (${optVotes})` : `${prefix}${optText}`,
            callback_data: `pollvote_${broadcast.id}_${idx}`
          }];
        });

        if (broadcast.buttonText && broadcast.buttonUrl) {
          newKeyboard.push([{ text: broadcast.buttonText, url: ensureValidUrl(broadcast.buttonUrl) }]);
        }

        await callTelegramApi(token, 'editMessageReplyMarkup', {
          chat_id: chatId,
          message_id: messageId,
          reply_markup: { inline_keyboard: newKeyboard }
        });
      }
    } catch (_) {}

    return;
  }

  // Step 1 -> Step 2: Season Selected -> Show Qualities Menu: ser_s_{movieId}_{season}
  if (data.startsWith('ser_s_')) {
    const parts = data.split('_'); // ['ser', 's', movieId, season]
    const movieId = parts[2];
    const season = parseInt(parts[3], 10) || 1;
    const messageId = mustProtectAndUpgrade ? undefined : cbQuery.message?.message_id;

    await sendSeriesQualitiesMenu(
      token,
      chatId,
      movieId,
      season,
      cbQuery.id,
      messageId
    );
    return;
  }

  // Step 2 -> Step 3: Quality Selected for Season -> Show Episodes Menu: ser_q_{movieId}_s{season}_{qIdx}
  if (data.startsWith('ser_q_')) {
    const match = data.match(/^ser_q_(.+)_s(\d+)_(\d+)$/);
    if (match) {
      const movieId = match[1];
      const season = parseInt(match[2], 10) || 1;
      const qIdx = parseInt(match[3], 10) || 0;
      const messageId = mustProtectAndUpgrade ? undefined : cbQuery.message?.message_id;
      const isPhotoMessage = Boolean((cbQuery.message as any)?.photo && (cbQuery.message as any)?.photo.length > 0);

      await sendSeriesEpisodesMenu(
        token,
        chatId,
        movieId,
        qIdx,
        season,
        1,
        cbQuery.id,
        messageId,
        isPhotoMessage
      );
      return;
    }
  }

  // Series/Drama/Anime Season Menu (Legacy): serseason_{movieId}_{qIdx}
  if (data.startsWith('serseason_')) {
    const parts = data.split('_'); // ['serseason', movieId, qIdx]
    const movieId = parts[1];
    const qIdx = parseInt(parts[2], 10) || 0;
    const messageId = mustProtectAndUpgrade ? undefined : cbQuery.message?.message_id;

    await sendSeriesSeasonsMenu(
      token,
      chatId,
      movieId,
      qIdx,
      cbQuery.id,
      messageId
    );
    return;
  }

  // Series/Drama/Anime Episodes Menu pagination: serep_{movieId}_{qIdx}_s{season}_p{page} or serep_{movieId}_{qIdx}_p{page}
  if (data.startsWith('serep_')) {
    const parts = data.split('_');
    const movieId = parts[1];
    const qIdx = parseInt(parts[2], 10) || 0;
    let season = 1;
    let page = 1;
    if (parts.length >= 5 && parts[3].startsWith('s')) {
      season = parseInt(parts[3].replace(/^s/, ''), 10) || 1;
      page = parseInt((parts[4] || 'p1').replace(/^p/, ''), 10) || 1;
    } else {
      const pageStr = parts[3] || 'p1';
      page = parseInt(pageStr.replace(/^p/, ''), 10) || 1;
    }
    const messageId = mustProtectAndUpgrade ? undefined : cbQuery.message?.message_id;
    const isPhotoMessage = Boolean((cbQuery.message as any)?.photo && (cbQuery.message as any)?.photo.length > 0);

    await sendSeriesEpisodesMenu(
      token,
      chatId,
      movieId,
      qIdx,
      season,
      page,
      cbQuery.id,
      messageId,
      isPhotoMessage
    );
    return;
  }

  // Back to Seasons / Back to Qualities: edit the EXACT SAME message in-place (or send fresh protected message if upgrading)
  if (data.startsWith('backtoseasons_') || data.startsWith('backtoqualities_')) {
    const movieId = data.replace('backtoseasons_', '').replace('backtoqualities_', '');
    const movie = store.movies.find(m => m.id === movieId);
    const messageId = cbQuery.message?.message_id;

    if (movie && mustProtectAndUpgrade) {
      const formatted = formatMovieTelegramResponse(movie);
      await callTelegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: formatted.text,
        parse_mode: 'HTML',
        reply_markup: formatted.reply_markup
      });
      return;
    }

    if (movie && messageId) {
      const formatted = formatMovieTelegramResponse(movie);

      // 1. Try editMessageCaption (for photo message)
      try {
        await callTelegramApi(token, 'editMessageCaption', {
          chat_id: chatId,
          message_id: messageId,
          caption: formatted.caption,
          parse_mode: 'HTML',
          reply_markup: formatted.reply_markup
        });
        return;
      } catch (err: any) {
        if (err?.message?.includes('message is not modified')) return;
      }

      // 2. Try editMessageText (for text message)
      try {
        await callTelegramApi(token, 'editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: formatted.text,
          parse_mode: 'HTML',
          reply_markup: formatted.reply_markup
        });
        return;
      } catch (err: any) {
        if (err?.message?.includes('message is not modified')) return;
      }

      // 3. Try editMessageReplyMarkup
      try {
        await callTelegramApi(token, 'editMessageReplyMarkup', {
          chat_id: chatId,
          message_id: messageId,
          reply_markup: formatted.reply_markup
        });
        return;
      } catch (_) {}
    }
    return;
  }

  // Send single episode file or link: sendep_{movieId}_{qIdx}_s{seasonNum}_{epNum} or sendep_{movieId}_{qIdx}_{epNum}
  if (data.startsWith('sendep_')) {
    const parts = data.split('_');
    const movieId = parts[1];
    const qIdx = parseInt(parts[2], 10) || 0;
    let seasonNum = 1;
    let epNum = 1;
    if (parts.length >= 5 && parts[3].startsWith('s')) {
      seasonNum = parseInt(parts[3].replace(/^s/, ''), 10) || 1;
      epNum = parseInt(parts[4], 10) || 1;
    } else {
      epNum = parseInt(parts[3], 10) || 1;
    }
    const movie = store.movies.find(m => m.id === movieId);
    const q = movie?.qualities?.[qIdx] || movie?.qualities?.[0];

    if (movie) {
      const res = await deliverSingleEpisode(
        token,
        chatId,
        movie,
        seasonNum,
        qIdx,
        epNum,
        cbQuery.from.first_name || 'Subscriber'
      );

      if (!res.success) {
        callTelegramApi(token, 'answerCallbackQuery', {
          callback_query_id: cbQuery.id,
          text: res.error || `Episode ${epNum} abhi upload nahi hua hai!`,
          show_alert: true
        }).catch(() => {});
        return;
      }
      if (cbQuery.id) {
        callTelegramApi(token, 'answerCallbackQuery', { callback_query_id: cbQuery.id }).catch(() => {});
      }
    }
    return;
  }

  if (data.startsWith('sendfile_')) {
    const parts = data.split('_'); // ['sendfile', movieId, qIdx]
    const movieId = parts[1];
    const qIdx = parseInt(parts[2], 10);
    const movie = store.movies.find(m => m.id === movieId);
    const q = movie?.qualities?.[qIdx];

    if (movie && q) {
      const trimmedUrl = (q.url || '').trim();
      if (!isTelegramFileId(trimmedUrl) && (trimmedUrl.startsWith('http://') || trimmedUrl.startsWith('https://') || trimmedUrl.startsWith('tg://') || trimmedUrl)) {
        await callTelegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `🎬 <b>${escapeHtml(movie.title)}</b>\n📁 <b>Quality:</b> ${escapeHtml(q.label || 'HD')}${q.size ? ` (${escapeHtml(q.size)})` : ''}\n\n🔗 <b>Download Link:</b>\n${ensureValidUrl(trimmedUrl)}\n\njoin - @DETFLIX_H`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: `📥 Open / Download ${q.label || 'HD'}`, url: ensureValidUrl(trimmedUrl) }],
              [{ text: '📢 Join @DETFLIX_H', url: 'https://t.me/DETFLIX_H' }]
            ]
          }
        });
        if (cbQuery.id) {
          callTelegramApi(token, 'answerCallbackQuery', { callback_query_id: cbQuery.id }).catch(() => {});
        }
        return;
      }

      const fileId = trimmedUrl.replace(/^(tgfile:|file_id:)/i, '').trim();
      const movieCaptionLines = [
        `🎬 <b>${escapeHtml(movie.title)}</b>`,
        `📁 <b>Quality:</b> ${escapeHtml(q.label || 'HD')}`,
        q.size ? `📦 <b>Size:</b> ${escapeHtml(q.size)}` : '',
        `⚡ <i>Enjoy your watch/download!</i>`,
        `join - @DETFLIX_H`
      ].filter(Boolean);
      const movieCaption = movieCaptionLines.join('\n');

      const joinMarkup = {
        inline_keyboard: [
          [{ text: '📢 Join @DETFLIX_H', url: 'https://t.me/DETFLIX_H' }]
        ]
      };

      callTelegramApi(token, 'sendChatAction', {
        chat_id: chatId,
        action: /^BQA/i.test(fileId) ? 'upload_document' : 'upload_video'
      }).catch(() => {});

      try {
        const sent = await sendTelegramFileWithCover(token, chatId, fileId, movie.poster, {
          caption: movieCaption,
          parseMode: 'HTML',
          replyMarkup: joinMarkup
        });

        addLog({
          type: 'outgoing',
          chatId,
          userName: cbQuery.from.first_name || 'Subscriber',
          query: `Button: ${q.label}`,
          matchedTitle: movie.title,
          response: `Sent direct ${sent.method === 'sendVideo' ? 'video' : 'file'} (${q.label}) for "${movie.title}"`,
          status: 'success'
        });
      } catch (fileErr: any) {
        console.error('[Telegram Bot] Direct file send error:', fileErr);
        await callTelegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: `⚠️ <b>File send nahi ho saki:</b>\n${escapeHtml(fileErr?.message)}\n\nAap is movie ke doosre download link ya channel link ka upyog kar sakte hain.`,
          parse_mode: 'HTML'
        }).catch(() => {});
      }
      if (cbQuery.id) {
        callTelegramApi(token, 'answerCallbackQuery', { callback_query_id: cbQuery.id }).catch(() => {});
      }
    }
    return;
  }

  if (data.startsWith('year_')) {
    // Format: "year_2026" or "year_2026_p2"
    const parts = data.replace('year_', '').split('_p');
    const year = parseInt(parts[0], 10);
    const page = parts[1] ? parseInt(parts[1], 10) : 1;
    if (!isNaN(year)) {
      await sendYearMoviesResponse(token, chatId, year, page, store, cbQuery.from.first_name || 'Subscriber', `Callback: ${data}`);
      return;
    }
  } else if (data === 'cat_years' || data === 'all_years') {
    await sendAllYearsMenu(token, chatId, store, cbQuery.from.first_name || 'Subscriber', 'Callback: cat_years');
    return;
  }

  if (data.startsWith('movie_')) {
    const movieId = data.replace('movie_', '');
    const movie = store.movies.find(m => m.id === movieId);
    if (movie) {
      movie.downloadsCount = (movie.downloadsCount || 0) + 1;
      saveData(store);
      const formatted = formatMovieTelegramResponse(movie);

      const posterUrl = (movie.poster || '').trim() || 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&q=80';
      const messageId = cbQuery.message?.message_id;
      const isPhotoMessage = Boolean((cbQuery.message as any)?.photo && (cbQuery.message as any)?.photo.length > 0);

      let sentSuccessfully = false;

      // If the existing message is already a photo message (e.g. going back from episode menu), update photo caption
      if (messageId && isPhotoMessage) {
        try {
          await callTelegramApi(token, 'editMessageCaption', {
            chat_id: chatId,
            message_id: messageId,
            caption: formatted.caption,
            parse_mode: 'HTML',
            reply_markup: formatted.reply_markup
          });
          return;
        } catch (err: any) {
          if (err?.message?.includes('message is not modified')) return;
        }
      }

      // If not already a photo message (e.g. clicked from categories, /start, year list, or search text results):
      // ALWAYS send the movie PHOTO poster!
      if (!sentSuccessfully) {
        callTelegramApi(token, 'sendChatAction', {
          chat_id: chatId,
          action: 'upload_photo'
        }).catch(() => {});

        if (posterUrl) {
          const pRes = await sendMoviePosterPhoto(
            token,
            posterUrl,
            {
              chat_id: chatId,
              caption: formatted.caption,
              parse_mode: 'HTML',
              reply_markup: formatted.reply_markup
            },
            4000
          ).catch(() => null);
          if (pRes) {
            sentSuccessfully = true;
          } else {
            try {
              await callTelegramApi(token, 'sendPhoto', {
                chat_id: chatId,
                photo: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&q=80',
                caption: formatted.caption,
                parse_mode: 'HTML',
                reply_markup: formatted.reply_markup
              });
              sentSuccessfully = true;
            } catch (_) {}
          }
        }

        if (!sentSuccessfully) {
          await callTelegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: formatted.text,
            parse_mode: 'HTML',
            reply_markup: formatted.reply_markup
          });
        }
      }

      addLog({
        type: 'outgoing',
        chatId,
        userName: cbQuery.from.first_name || 'Subscriber',
        query: `Button: ${movie.title}`,
        matchedTitle: movie.title,
        response: `Delivered download card for "${movie.title}"`,
        status: 'success'
      });
    }
    return;
  } else if (data === 'cat_anime') {
    await sendCategoryTitlesResponse(token, chatId, 'anime', store, cbQuery.from.first_name || 'Subscriber', 'Callback: cat_anime');
    return;
  } else if (data === 'cat_kdrama') {
    await sendCategoryTitlesResponse(token, chatId, 'kdrama', store, cbQuery.from.first_name || 'Subscriber', 'Callback: cat_kdrama');
    return;
  } else if (data === 'cat_jdrama') {
    await sendCategoryTitlesResponse(token, chatId, 'jdrama', store, cbQuery.from.first_name || 'Subscriber', 'Callback: cat_jdrama');
    return;
  } else if (data === 'cat_cdrama') {
    await sendCategoryTitlesResponse(token, chatId, 'cdrama', store, cbQuery.from.first_name || 'Subscriber', 'Callback: cat_cdrama');
    return;
  } else if (data === 'cat_drama') {
    await sendCategoryTitlesResponse(token, chatId, 'drama', store, cbQuery.from.first_name || 'Subscriber', 'Callback: cat_drama');
    return;
  } else if (data === 'cat_series') {
    await sendCategoryTitlesResponse(token, chatId, 'series', store, cbQuery.from.first_name || 'Subscriber', 'Callback: cat_series');
    return;
  } else if (data === 'cat_movie') {
    await sendCategoryTitlesResponse(token, chatId, 'movie', store, cbQuery.from.first_name || 'Subscriber', 'Callback: cat_movie');
    return;
  } else if (data === 'cat_back') {
    const categoryKeyboard = [
      [
        { text: '🎬 Movies', callback_data: 'cat_movie' },
        { text: '📺 Web Series', callback_data: 'cat_series' }
      ],
      [
        { text: '⛩️ Anime', callback_data: 'cat_anime' },
        { text: '🇰🇷 K-Drama', callback_data: 'cat_kdrama' }
      ],
      [
        { text: '🇯🇵 J-Drama', callback_data: 'cat_jdrama' },
        { text: '🇨🇳 C-Drama', callback_data: 'cat_cdrama' }
      ],
      [
        { text: '🎭 All J, K, C Dramas', callback_data: 'cat_drama' },
        { text: '📅 Browse By Year', callback_data: 'cat_years' }
      ],
      [
        { text: '💬 Contact Owner (@movie8u)', url: 'https://t.me/movie8u' }
      ]
    ];

    await callTelegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📂 <b>Categories:</b>\nKripya neeche se category chun kar hamare catalog ke titles browse karein:',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: categoryKeyboard }
    });
  } else if (data === 'trending') {
    const trending = store.movies.slice(0, 5);
    const keyboardRows = trending.map(m => [{ text: `📥 ${m.title}`, callback_data: `movie_${m.id}` }]);
    await callTelegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '🔥 <b>Top Trending Movies & Series:</b>',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: keyboardRows }
    });
  } else if (data === 'series') {
    const series = store.movies.filter(m => m.type === 'series' || m.type === 'kdrama');
    const keyboardRows = series.map(m => [{ text: `📺 ${m.title}`, callback_data: `movie_${m.id}` }]);
    await callTelegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '📺 <b>Top J, K, C Drama & Web Series:</b>',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: keyboardRows }
    });
  } else if (data === 'help') {
    await callTelegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: '💡 <b>Direct Search Tip:</b>\nBas koi bhi movie ya series ka naam likhkar message send karein!',
      parse_mode: 'HTML'
    });
  }
}

const GOOGLE_SHEET_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbybFjuOxh7yfTVLUjM_1wIGwXjOVCTrHZX-Il_yXmDB_t-Pf9HRXbR8iijE8BXIf5ONOg/exec';
const SYNC_CHANNEL_ID = -1004322998603;

async function syncChannelPostToSheet(msg: TelegramMessage) {
  if (!msg || !msg.chat || Number(msg.chat.id) !== SYNC_CHANNEL_ID) return;

  const text = msg.text || msg.caption || '';
  if (!text) return;

  const movieTitle = text.split('\n')[0].trim();
  if (!movieTitle) return;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    await fetch(GOOGLE_SHEET_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: movieTitle,
        source: 'channel',
        category: 'movies'
      }),
      signal: controller.signal
    });
    console.log(`[Google Sheet Sync] Synced channel post title: "${movieTitle}"`);
  } catch (err) {
    console.error('Sync error:', err);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Unified update dispatcher with bulletproof deduplication.
 * Ensures an update_id is processed EXACTLY ONCE across both polling and webhook channels.
 */
export async function handleIncomingTelegramUpdate(token: string, update: TelegramUpdate) {
  if (!update || !update.update_id) return;

  // Deduplication check for update_id (in-memory)
  if (processedUpdateIds.has(update.update_id)) {
    console.log(`[Telegram Bot] Deduplication: Update #${update.update_id} already processed. Skipping.`);
    return;
  }
  processedUpdateIds.add(update.update_id);

  if (update.update_id > lastUpdateId) {
    lastUpdateId = update.update_id;
    setLastUpdateId(lastUpdateId);
  }

  // Single-leader polling already guarantees only one active poller + in-memory dedup;
  // only hit Firestore update-claim transactions in non-leader / webhook mode to conserve quota.
  const isLeaderPolling = getIsLeader() && !getStore().config.isWebhookEnabled;
  if (!isLeaderPolling) {
    const claimedUpdate = await claimTelegramUpdateInFirebase(update.update_id);
    if (!claimedUpdate) {
      console.log(`[Telegram Bot] Deduplication: Update #${update.update_id} already claimed by another instance. Skipping.`);
      return;
    }
  }

  try {
    if (update.message) {
      await activeTelegramContext.run(
        { chatId: update.message.chat.id, senderUserId: update.message.from?.id },
        () => processTelegramMessage(token, update.message!, true)
      );
    } else if (update.channel_post) {
      await syncChannelPostToSheet(update.channel_post);
    } else if (update.callback_query) {
      const cbChatId = update.callback_query.message?.chat.id || update.callback_query.from.id;
      await activeTelegramContext.run(
        { chatId: cbChatId, senderUserId: update.callback_query.from?.id },
        () => processCallbackQuery(token, update.callback_query!)
      );
    }
  } catch (err: any) {
    console.error(`[Telegram Bot] Error processing update #${update.update_id}:`, err?.message);
  }
}

let pollingActive = false;
let pollingAbortController: AbortController | null = null;
let lastPollTimestamp = 0;
let supervisorTimer: NodeJS.Timeout | null = null;
let currentPollingRunId = 0;

/**
 * Synchronize / register all commands (built-in + custom) with Telegram API
 */
export async function syncBotCommandsWithTelegram(token?: string): Promise<{ success: boolean; message: string }> {
  const store = getStore();
  const botToken = token || store.config.token;
  if (!botToken) {
    return { success: false, message: 'Bot token not configured.' };
  }

  const baseCommands = [
    { command: 'start', description: '🎬 Start bot & Welcome message' },
    { command: 'anime', description: '⛩️ Japanese Anime Series & Movies' },
    { command: 'kdrama', description: '🇰🇷 Korean Drama Series' },
    { command: 'jdrama', description: '🇯🇵 Japanese Drama Series' },
    { command: 'cdrama', description: '🇨🇳 Chinese Drama Series' },
    { command: 'drama', description: '🎭 All J, K, C Asian Dramas' },
    { command: 'movies', description: '🎬 All Bollywood & Hollywood Movies' },
    { command: 'series', description: '📺 All Web Series' },
    { command: '2026', description: '📅 All 2026 Releases' },
    { command: '2025', description: '📅 All 2025 Releases' },
    { command: 'years', description: '📅 Browse catalog by Release Year' },
    { command: 'trending', description: '🔥 Today\'s Trending Titles' },
    { command: 'help', description: 'ℹ️ Search & download instructions' }
  ];

  const customList = (store.config.customCommands || []).map((c: any) => ({
    command: c.command.toLowerCase().replace(/[^a-z0-9_]/g, ''),
    description: (c.description || `Command /${c.command}`).slice(0, 256)
  }));

  const allCommands = [...baseCommands, ...customList];

  try {
    await callTelegramApi(botToken, 'setMyCommands', { commands: allCommands });
    console.log(`[Telegram Bot] Successfully synced ${allCommands.length} commands with Telegram API`);
    return { success: true, message: `Successfully registered ${allCommands.length} commands with Telegram menu!` };
  } catch (err: any) {
    console.warn('[Telegram Bot] setMyCommands error:', err.message);
    return { success: false, message: err.message || 'Failed to sync with Telegram' };
  }
}

export function startPolling() {
  const store = getStore();
  const token = store.config.token;
  if (!token) {
    console.log('[Telegram Bot] No token set, polling not started.');
    return;
  }

  // If Webhook mode is enabled, NEVER start polling (Telegram prohibits both at once)
  const currentStore = getStore();
  const isAisDevOrLocal = Boolean(
    currentStore.config.webhookUrl && (
      currentStore.config.webhookUrl.includes('ais-dev-') ||
      currentStore.config.webhookUrl.includes('localhost') ||
      currentStore.config.webhookUrl.includes('ais-pre-') ||
      currentStore.config.webhookUrl.includes('127.0.0.1')
    )
  );

  if (currentStore.config.isWebhookEnabled && !isAisDevOrLocal && currentStore.config.webhookUrl) {
    console.log('[Telegram Bot] Production Webhook mode is enabled. Polling loop is disabled.');
    return;
  }

  if (!getIsLeader()) {
    console.log('[Telegram Bot] Standby instance will not start polling without leader lock.');
    return;
  }

  // Restore latest update offset from store and Firestore leader state
  const storedLastId = Math.max(getLastUpdateId(), getRemoteLastUpdateId());
  if (storedLastId > lastUpdateId) {
    lastUpdateId = storedLastId;
  }

  // If already actively polling and heartbeat is fresh within 30s, do not duplicate
  if (pollingActive && lastPollTimestamp > 0 && Date.now() - lastPollTimestamp < 30000) {
    return;
  }

  // Stop any lingering previous loop
  if (pollingAbortController) {
    try {
      pollingAbortController.abort();
    } catch (_) {}
  }

  pollingActive = true;
  lastPollTimestamp = Date.now();
  currentPollingRunId++;
  const runId = currentPollingRunId;
  pollingAbortController = new AbortController();
  console.log(`[Telegram Bot] Starting 24/7 single-leader polling loop (run #${runId}, offset #${lastUpdateId + 1})...`);

  (async () => {
    // Only delete webhook if webhook mode is NOT enabled
    if (!getStore().config.isWebhookEnabled || isAisDevOrLocal) {
      try {
        await deleteBotWebhook(token, false);
      } catch (_) {}
    }

    // Synchronize bot commands in Telegram menu in background (never delay polling startup)
    syncBotCommandsWithTelegram(token).catch((cmdErr: any) => {
      console.warn('[Telegram Bot] syncBotCommandsWithTelegram warning:', cmdErr?.message);
    });

    while (pollingActive && currentPollingRunId === runId) {
      if (!getIsLeader()) {
        console.log('[Telegram Bot] Lost leader lease mid-loop. Stopping polling.');
        pollingActive = false;
        break;
      }

      if (getStore().config.isWebhookEnabled && !isAisDevOrLocal) {
        console.log('[Telegram Bot] Webhook mode activated mid-loop. Terminating polling loop.');
        pollingActive = false;
        break;
      }

      try {
        lastPollTimestamp = Date.now();
        const updates: TelegramUpdate[] = await callTelegramApi(
          token,
          'getUpdates',
          {
            offset: lastUpdateId + 1,
            timeout: 15,
            allowed_updates: ['message', 'callback_query', 'channel_post']
          },
          pollingAbortController?.signal
        );

        lastPollTimestamp = Date.now();

        if (Array.isArray(updates) && updates.length > 0) {
          await Promise.allSettled(
            updates.map((update) => {
              if (!pollingActive || currentPollingRunId !== runId || !getIsLeader()) {
                return Promise.resolve();
              }
              return handleIncomingTelegramUpdate(token, update).catch((e) => {
                console.error('[Telegram Bot] Error processing update:', e?.message);
              });
            })
          );
        }
      } catch (err: any) {
        if (!pollingActive || currentPollingRunId !== runId) break;

        // Only exit if polling was explicitly stopped/superseded; socket timeouts should continue polling
        if (err.name === 'AbortError') {
          if (!pollingActive || currentPollingRunId !== runId || pollingAbortController?.signal.aborted) {
            break;
          }
          continue;
        }

        const msg = String(err.message || '');
        console.warn(`[Telegram Polling Notice] ${msg}`);

        // If conflict error due to active webhook
        if (msg.toLowerCase().includes('webhook') || msg.includes('409') || msg.includes('Conflict')) {
          if (getStore().config.isWebhookEnabled && !isAisDevOrLocal) {
            console.log('[Telegram Polling] Webhook is active. Gracefully stopping polling loop.');
            pollingActive = false;
            break;
          }
          console.log('[Telegram Polling] Webhook or 409 conflict detected. Resetting webhook now...');
          try {
            await deleteBotWebhook(token, false);
          } catch (_) {}
          await new Promise((r) => setTimeout(r, 2000));
        } else if (msg.includes('429') || msg.toLowerCase().includes('too many requests')) {
          console.log('[Telegram Polling] Rate limited (429), waiting 4 seconds...');
          await new Promise((r) => setTimeout(r, 4000));
        } else {
          // Temporary network issue: wait 2 seconds and continue polling
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }
  })().finally(() => {
    if (currentPollingRunId === runId) {
      pollingActive = false;
    }
  });
}

export function stopPolling() {
  pollingActive = false;
  currentPollingRunId++;
  if (pollingAbortController) {
    try {
      pollingAbortController.abort();
    } catch (_) {}
    pollingAbortController = null;
  }
  console.log('[Telegram Bot] Polling stopped.');
}

export function isPollingRunning() {
  return pollingActive;
}

let lastWebhookCheckAt = 0;

export async function ensureBotAlwaysLive() {
  const store = getStore();
  const token = store.config.token;
  if (!token) return;

  const isAisDevOrLocal = Boolean(
    store.config.webhookUrl && (
      store.config.webhookUrl.includes('ais-dev-') ||
      store.config.webhookUrl.includes('ais-pre-') ||
      store.config.webhookUrl.includes('localhost') ||
      store.config.webhookUrl.includes('127.0.0.1')
    )
  );

  // If production Webhook mode is enabled with a real public URL (e.g. Render, Railway, Koyeb, VPS)
  if (store.config.isWebhookEnabled && !isAisDevOrLocal && store.config.webhookUrl) {
    if (pollingActive) {
      stopPolling();
    }
    if (Date.now() - lastWebhookCheckAt > 60000) {
      lastWebhookCheckAt = Date.now();
      getBotWebhookInfo(token).then((wh) => {
        if (!wh.url && store.config.token && store.config.webhookUrl) {
          console.log('[Telegram Watchdog] Restoring webhook on web server:', store.config.webhookUrl);
          setBotWebhook(store.config.token, store.config.webhookUrl).catch(() => {});
        }
      }).catch(() => {});
    }
    return;
  }

  // Enforce strict single-leader lock in Firestore across all polling instances
  const tokenFingerprint = crypto.createHash('sha256').update(token).digest('hex').slice(0, 12);
  let isLeader = getIsLeader();
  try {
    isLeader = await checkOrRenewLeaderLock(lastUpdateId, tokenFingerprint);
  } catch (_) {}

  const remoteId = getRemoteLastUpdateId();
  if (remoteId > lastUpdateId) {
    lastUpdateId = remoteId;
    setLastUpdateId(lastUpdateId);
  }

  if (!isLeader) {
    if (pollingActive) {
      console.log('[Telegram Bot Watchdog] Another instance is active leader. Stopping standby polling loop.');
      stopPolling();
    }
    return;
  }

  // If webhook was enabled with an unreachable dev/local URL or no valid webhook, disable webhook and run 24/7 Long Polling!
  if (store.config.isWebhookEnabled && isAisDevOrLocal) {
    store.config.isWebhookEnabled = false;
    store.config.isPolling = true;
    saveData(store);
    deleteBotWebhook(token, false).catch(() => {});
  }

  // Always keep polling active for the single active leader
  const isStalled = pollingActive && lastPollTimestamp > 0 && Date.now() - lastPollTimestamp > 45000;
  if (!pollingActive || isStalled) {
    if (isStalled) {
      console.log('[Telegram Bot Watchdog] Polling idle > 45s. Reconnecting polling loop for 24/7 continuous uptime...');
      stopPolling();
    }
    startPolling();
  }
}

/**
 * Starts continuous supervisor that checks bot health and single-poller election every 6 seconds.
 */
export function initBotSupervisor() {
  if (supervisorTimer) return;
  ensureBotAlwaysLive().catch(() => {});

  supervisorTimer = setInterval(() => {
    try {
      ensureBotAlwaysLive().catch(() => {});
    } catch (err: any) {
      console.warn('[Telegram Bot Supervisor Error]', err.message);
    }
  }, 6000);
  console.log('[Telegram Bot Watchdog] 24/7 Keep-Alive & Single-Leader Supervisor initialized.');
}

export async function sendDirectTestMessage(token: string, chatId: string | number, customText?: string) {
  const text = customText || '👋 <b>Bot Test Message: Success!</b>\n\nAapka Telegram bot sahi se connect ho gaya hai aur reply dene ke liye taiyar hai.\n\nKisi bhi movie ya J, K, C drama ka naam likhkar bhejein (e.g. <code>Stree 2</code> ya <code>Squid Game</code>).';
  return await callTelegramApi(token, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML'
  });
}

export async function sendDirectMessageToUser(
  chatId: string | number,
  message: string,
  options?: {
    photoUrl?: string;
    fileId?: string;
    buttonText?: string;
    buttonUrl?: string;
    replyToMessageId?: number;
    messageThreadId?: number;
  }
) {
  const store = getStore();
  const token = store.config.token;
  if (!token) {
    throw new Error('Telegram Bot token is not configured. Please enter your Bot Token in Bot Settings.');
  }

  // Format chatId properly (preserve negative for groups: -100...)
  const targetChatId = typeof chatId === 'string' && /^-?\d+$/.test(chatId.trim())
    ? Number(chatId.trim())
    : chatId;

  const replyMarkup = (options?.buttonText && options?.buttonUrl)
    ? {
        inline_keyboard: [
          [{ text: options.buttonText, url: ensureValidUrl(options.buttonUrl) }]
        ]
      }
    : undefined;

  // Base parameters for Telegram message
  const baseParams: any = {
    chat_id: targetChatId
  };
  if (options?.replyToMessageId) {
    baseParams.reply_to_message_id = options.replyToMessageId;
  }
  if (options?.messageThreadId) {
    baseParams.message_thread_id = options.messageThreadId;
  }

  const trimmedMessage = (message || '').trim();
  const cleanFileId = (options?.fileId || '').replace(/^(tgfile:|file_id:)/i, '').trim();

  // If Telegram File ID is provided, send file directly (video with cover -> document -> audio -> photo)
  if (cleanFileId) {
    try {
      const sent = await sendTelegramFileWithCover(token, targetChatId, cleanFileId, options?.photoUrl, {
        caption: trimmedMessage || undefined,
        parseMode: trimmedMessage ? 'HTML' : undefined,
        replyMarkup,
        replyToMessageId: options?.replyToMessageId,
        messageThreadId: options?.messageThreadId,
        allowAudioPhotoFallback: true
      });
      return sent.result;
    } catch (fileErr: any) {
      throw new Error(fileErr?.message || 'Invalid Telegram File ID or unable to deliver file');
    }
  }

  // If photo is provided, attempt photo first
  if (options?.photoUrl && options.photoUrl.trim().startsWith('http')) {
    try {
      return await callTelegramApi(token, 'sendPhoto', {
        ...baseParams,
        photo: options.photoUrl.trim(),
        caption: trimmedMessage || undefined,
        parse_mode: trimmedMessage ? 'HTML' : undefined,
        reply_markup: replyMarkup
      });
    } catch (photoErr: any) {
      console.warn('[sendDirectMessageToUser] sendPhoto failed:', photoErr.message);
      // If photo failed due to reply_to_message_id, try photo without reply_to_message_id
      if (baseParams.reply_to_message_id && /reply|message to be replied/i.test(photoErr.message)) {
        delete baseParams.reply_to_message_id;
        try {
          return await callTelegramApi(token, 'sendPhoto', {
            ...baseParams,
            photo: options.photoUrl.trim(),
            caption: trimmedMessage || undefined,
            parse_mode: trimmedMessage ? 'HTML' : undefined,
            reply_markup: replyMarkup
          });
        } catch (photoRetryErr: any) {
          console.warn('[sendDirectMessageToUser] sendPhoto retry failed, falling to sendMessage:', photoRetryErr.message);
        }
      }
    }
  }

  // Multi-tier fallback strategy for text delivery:
  // Tier 1: HTML formatted with reply_to and reply_markup
  try {
    return await callTelegramApi(token, 'sendMessage', {
      ...baseParams,
      text: message,
      parse_mode: 'HTML',
      reply_markup: replyMarkup
    });
  } catch (err1: any) {
    console.warn('[sendDirectMessageToUser] Tier 1 sendMessage failed:', err1.message);

    // If failed because reply_to_message_id was not found (message deleted or cross-chat), drop reply_to_message_id and retry HTML
    if (baseParams.reply_to_message_id && /reply|message to be replied/i.test(err1.message)) {
      delete baseParams.reply_to_message_id;
      try {
        return await callTelegramApi(token, 'sendMessage', {
          ...baseParams,
          text: message,
          parse_mode: 'HTML',
          reply_markup: replyMarkup
        });
      } catch (errRetryReply: any) {
        console.warn('[sendDirectMessageToUser] Retry without reply_to failed:', errRetryReply.message);
      }
    }

    // Tier 2: Try plain text without parse_mode (in case of HTML entity or formatting error)
    try {
      return await callTelegramApi(token, 'sendMessage', {
        ...baseParams,
        text: message.replace(/<[^>]+>/g, ''), // strip HTML tags
        reply_markup: replyMarkup
      });
    } catch (err2: any) {
      console.warn('[sendDirectMessageToUser] Tier 2 plain text failed:', err2.message);

      // Tier 3: If buttons failed (e.g. group restriction), try simple plain message to chat_id
      try {
        const fallbackParams: any = {
          chat_id: targetChatId,
          text: message.replace(/<[^>]+>/g, '')
        };
        if (options?.messageThreadId) {
          fallbackParams.message_thread_id = options.messageThreadId;
        }
        return await callTelegramApi(token, 'sendMessage', fallbackParams);
      } catch (err3: any) {
        console.error('[sendDirectMessageToUser] All tiers failed:', err3.message);
        throw new Error(err3.message || err2.message || err1.message || 'Failed to deliver message to Telegram group/chat');
      }
    }
  }
}

export async function sendBroadcast(
  title: string,
  message: string,
  photoUrl?: string,
  buttonText?: string,
  buttonUrl?: string,
  fileId?: string,
  isPoll?: boolean,
  pollOptions?: string[]
) {
  const store = getStore();
  const token = store.config.token;

  let recipients = store.subscribers.filter(s => s.status === 'active');
  let successCount = 0;
  let failedCount = 0;

  const broadcastId = 'bc-' + Date.now();

  // Build inline keyboard
  const inlineKeyboard: Array<Array<{ text: string; url?: string; callback_data?: string }>> = [];

  // If this is an interactive poll, add poll option buttons (Clean text without 1, 2 numbers)
  if (isPoll && Array.isArray(pollOptions) && pollOptions.length > 0) {
    pollOptions.forEach((optText, idx) => {
      inlineKeyboard.push([
        {
          text: optText,
          callback_data: `pollvote_${broadcastId}_${idx}`
        }
      ]);
    });
  }

  // Add optional external CTA button if provided
  if (buttonText && buttonUrl) {
    inlineKeyboard.push([{ text: buttonText, url: ensureValidUrl(buttonUrl) }]);
  }

  const replyMarkup = inlineKeyboard.length > 0 ? { inline_keyboard: inlineKeyboard } : undefined;
  const broadcastBody = `📢 <b>${title}</b>\n\n${message}`;

  for (const sub of recipients) {
    try {
      if (token) {
        const cleanFileId = (fileId || '').replace(/^(tgfile:|file_id:)/i, '').trim();

        // 1. If File ID is provided, send Video (with cover) or Document directly to all users
        if (cleanFileId) {
          try {
            await sendTelegramFileWithCover(token, sub.chatId, cleanFileId, photoUrl, {
              caption: broadcastBody,
              parseMode: 'HTML',
              replyMarkup
            });
          } catch (_) {
            // Fallback to text message
            await callTelegramApi(token, 'sendMessage', {
              chat_id: sub.chatId,
              text: broadcastBody,
              parse_mode: 'HTML',
              reply_markup: replyMarkup
            });
          }
        } else if (photoUrl && photoUrl.startsWith('http')) {
          // 2. Photo Broadcast
          await callTelegramApi(token, 'sendPhoto', {
            chat_id: sub.chatId,
            photo: photoUrl,
            caption: broadcastBody,
            parse_mode: 'HTML',
            reply_markup: replyMarkup
          });
        } else {
          // 3. Text / Poll Broadcast
          await callTelegramApi(token, 'sendMessage', {
            chat_id: sub.chatId,
            text: broadcastBody,
            parse_mode: 'HTML',
            reply_markup: replyMarkup
          });
        }
      }
      successCount++;
    } catch (err) {
      console.error(`Failed to send broadcast to ${sub.chatId}:`, err);
      failedCount++;
    }
  }

  // Record broadcast in history
  const broadcastRecord: BroadcastNotification = {
    id: broadcastId,
    title,
    message,
    photoUrl: photoUrl?.trim() || undefined,
    fileId: fileId?.trim() || undefined,
    buttonText: buttonText?.trim() || undefined,
    buttonUrl: buttonUrl?.trim() || undefined,
    isPoll: Boolean(isPoll),
    pollOptions: isPoll && Array.isArray(pollOptions) && pollOptions.length > 0 ? pollOptions : undefined,
    pollVotes: isPoll ? [] : undefined,
    sentAt: new Date().toISOString(),
    recipientCount: recipients.length,
    successCount,
    failedCount,
    status: (failedCount === recipients.length && recipients.length > 0 ? 'failed' : 'sent')
  };

  store.broadcasts.unshift(broadcastRecord);
  addLog({
    type: 'broadcast',
    query: title,
    response: isPoll
      ? `Poll broadcast sent to ${successCount}/${recipients.length} subscribers (${pollOptions?.length || 0} options)`
      : fileId
      ? `File broadcast sent to ${successCount}/${recipients.length} subscribers (File ID: ${fileId})`
      : `Broadcast sent to ${successCount}/${recipients.length} subscribers (${failedCount} failed)`,
    status: successCount > 0 ? 'success' : 'error'
  });

  saveData(store);
  saveBroadcastToFirebase(broadcastRecord).catch(() => {});
  return broadcastRecord;
}
