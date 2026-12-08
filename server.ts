import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import {
  loadData,
  saveData,
  getStore,
  addLog,
  registerOrUpdateSubscriber,
  deleteSubscriberFromStore,
  syncFromFirebase,
  getFreshMovies,
  getFreshConfig,
  addMovieToStore,
  updateMovieInStore,
  deleteMovieFromStore,
  deleteAllMoviesFromStore,
  deleteEpisodeFromMovieInStore,
  deleteSeasonFromMovieInStore,
  clearAllLogs,
  toggleChatBlock,
  isChatBlocked,
  toggleChatForward,
  toggleGlobalForward,
  deleteBroadcastFromStore,
  deletedBroadcastIdsSet,
  isUnreachablePreviewUrl
} from './server/store.js';
import {
  verifyToken,
  callTelegramApi,
  startPolling,
  stopPolling,
  isPollingRunning,
  searchMovies,
  formatMovieTelegramResponse,
  sendBroadcast,
  getBotWebhookInfo,
  deleteBotWebhook,
  setBotWebhook,
  sendDirectTestMessage,
  sendDirectMessageToUser,
  processTelegramMessage,
  processCallbackQuery,
  handleIncomingTelegramUpdate,
  getUserProfilePhotoUrl,
  initBotSupervisor,
  ensureBotAlwaysLive,
  syncBotCommandsWithTelegram
} from './server/telegramBot.js';
import { MovieItem } from './src/types.js';
import { getSubscribersFromFirebase, getLogsFromFirebase, deleteLogFromFirebase, getBroadcastsFromFirebase, saveBroadcastToFirebase, deleteBroadcastFromFirebase, releaseLeaderLock, saveConfigToFirebase } from './server/firebaseDb.js';

dotenv.config();

const app = express();
const isCompiledBundle = Boolean(process.argv[1] && process.argv[1].endsWith('.cjs'));
const isProductionRuntime = process.env.NODE_ENV === 'production' || isCompiledBundle;
const PORT = isProductionRuntime ? (Number(process.env.PORT) || 3000) : 3000;

function detectPublicCloudBaseUrl(): string {
  const candidates = [
    process.env.RENDER_EXTERNAL_URL,
    process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '',
    process.env.RAILWAY_STATIC_URL ? `https://${process.env.RAILWAY_STATIC_URL}` : '',
    process.env.KOYEB_PUBLIC_DOMAIN ? `https://${process.env.KOYEB_PUBLIC_DOMAIN}` : '',
    process.env.FLY_APP_NAME ? `https://${process.env.FLY_APP_NAME}.fly.dev` : '',
    process.env.APP_URL
  ];

  for (const raw of candidates) {
    const cleaned = (raw || '').trim().replace(/\/+$/, '');
    if (cleaned && cleaned !== 'MY_APP_URL' && !isUnreachablePreviewUrl(cleaned)) {
      return cleaned.startsWith('http://') || cleaned.startsWith('https://') ? cleaned : `https://${cleaned}`;
    }
  }
  return '';
}

app.use(express.json());

// Initialize persistent store
loadData();

// Sync movies catalog & persistent state from Firebase Firestore before starting bot polling
Promise.race([
  syncFromFirebase(),
  new Promise((r) => setTimeout(r, 4000))
])
  .catch((err) => {
    console.warn('[Firebase Sync Warning]', err);
  })
  .finally(() => {
    const initialStore = getStore();
    const publicBaseUrl = detectPublicCloudBaseUrl();
    const autoCloudWebhookUrl = publicBaseUrl ? `${publicBaseUrl}/api/telegram/webhook` : '';

    if (initialStore.config.token) {
      if (autoCloudWebhookUrl) {
        // Hosted on a real public 24/7 cloud server (Render / Railway / Koyeb / Fly / VPS)
        initialStore.config.isWebhookEnabled = true;
        initialStore.config.webhookUrl = autoCloudWebhookUrl;
        initialStore.config.isPolling = false;
        saveData(initialStore);
        saveConfigToFirebase(initialStore.config).catch(() => {});
        console.log(`[Telegram Bot 24/7 Cloud Live] Auto-activating Webhook Mode (${autoCloudWebhookUrl})`);
        setBotWebhook(initialStore.config.token, autoCloudWebhookUrl).catch((err) => {
          console.warn('[Telegram Webhook Init Warning]:', err.message);
        });
      } else if (initialStore.config.isWebhookEnabled && initialStore.config.webhookUrl && !isUnreachablePreviewUrl(initialStore.config.webhookUrl)) {
        // Another cloud deployment already registered a live public webhook in Firestore — keep it intact!
        initialStore.config.isPolling = false;
        saveData(initialStore);
        console.log(`[Telegram Bot 24/7 Cloud Sync] Remote Webhook Mode active (${initialStore.config.webhookUrl})`);
      } else {
        initialStore.config.isWebhookEnabled = false;
        initialStore.config.webhookUrl = '';
        initialStore.config.isPolling = true;
        saveData(initialStore);
      }

      // Launch supervisor immediately
      initBotSupervisor();

      // Async token verification & metadata sync
      verifyToken(initialStore.config.token)
        .then((botInfo) => {
          initialStore.config.botInfo = botInfo;
          saveData(initialStore);
          console.log(`[Telegram Bot 24/7 Live] Online as @${botInfo.username} (${botInfo.firstName})`);
        })
        .catch((err) => {
          console.warn('[Telegram Init Warning] Initial token check:', err.message);
        });
    } else {
      initBotSupervisor();
    }
  });

// -------------------------------------------------------------
// API ROUTES
// -------------------------------------------------------------

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Bot status & dashboard stats
app.get('/api/bot/status', async (req, res) => {
  const store = getStore();
  let liveVerified = false;
  let botDetails = store.config.botInfo;

  if (store.config.token) {
    try {
      const verified = await verifyToken(store.config.token);
      liveVerified = true;
      botDetails = verified;
      store.config.botInfo = verified;
      saveData(store);
    } catch (e: any) {
      liveVerified = false;
    }

    // Always keep bot started/live via single-leader election
    if (!isPollingRunning() && !store.config.isWebhookEnabled) {
      ensureBotAlwaysLive().catch(() => {});
    }
  }

  const stats = {
    totalMovies: store.movies.length,
    totalSubscribers: store.subscribers.length,
    totalBroadcasts: store.broadcasts.length,
    totalRequests: store.logs.filter((l) => l.type === 'incoming' || l.type === 'outgoing').length,
    isOnline: liveVerified
  };

  res.json({
    config: {
      hasToken: Boolean(store.config.token),
      token: store.config.token ? store.config.token.replace(/^(.{6})(.*)(.{6})$/, '$1***$3') : '',
      rawToken: store.config.token,
      isPolling: isPollingRunning(),
      isWebhookEnabled: Boolean(store.config.isWebhookEnabled),
      webhookUrl: store.config.webhookUrl || '',
      autoWelcome: store.config.autoWelcome,
      welcomeMessage: store.config.welcomeMessage,
      notFoundMessage: store.config.notFoundMessage,
      helpMessage: store.config.helpMessage,
      trendingMessage: store.config.trendingMessage,
      yearMessageTemplate: store.config.yearMessageTemplate,
      yearsListMessage: store.config.yearsListMessage,
      customCommands: store.config.customCommands || [],
      channelUrl: (store.config as any).channelUrl || '',
      autoNotifyOnNewContent: store.config.autoNotifyOnNewContent,
      sendNotFoundMessage: Boolean(store.config.sendNotFoundMessage),
      defaultGroupId: store.config.defaultGroupId || -1003817376730,
      defaultGroupTitle: store.config.defaultGroupTitle || 'DETFLIX - GROUP - all movie series anime',
      blockedChatIds: store.config.blockedChatIds || [],
      blockedMessage: store.config.blockedMessage || '🚫 <b>Aapka account block kar diya gaya hai!</b>\n\nAap is bot ki services aur movies access nahi kar sakte.\n\n🔓 <b>Unblock karwane ke liye owner se contact karein:</b>\n👤 <b>Owner:</b> @movie8u\n👤 <b>Owner / Admin:</b> @DETFLIX_Tv',
      allowForward: store.config.allowForward !== false,
      forwardDisabledChatIds: store.config.forwardDisabledChatIds || [],
      forwardEnabledChatIds: store.config.forwardEnabledChatIds || [],
      botInfo: botDetails
    },
    stats
  });
});

// Update Bot Token
app.post('/api/bot/token', async (req, res) => {
  const { token } = req.body;
  const store = getStore();
  const trimmed = (token || '').trim();

  if (!trimmed) {
    store.config.token = '';
    store.config.botInfo = null;
    stopPolling();
    store.config.isPolling = false;
    saveData(store);
    return res.json({ success: true, message: 'Bot token removed' });
  }

  try {
    const verified = await verifyToken(trimmed);
    store.config.token = trimmed;
    store.config.botInfo = verified;
    store.config.isPolling = true;
    saveData(store, true);
    saveConfigToFirebase(store.config).catch(() => {});

    // Restart polling with new token (leader-checked)
    stopPolling();
    await ensureBotAlwaysLive();

    addLog({
      type: 'system',
      query: 'Token Configured',
      response: `Connected as @${verified.username} (${verified.firstName})`,
      status: 'success'
    });

    res.json({
      success: true,
      botInfo: verified,
      message: `Successfully connected to @${verified.username}`
    });
  } catch (error: any) {
    res.status(400).json({
      success: false,
      error: error.message || 'Invalid bot token or Telegram API unreachable'
    });
  }
});

// Toggle polling
app.post('/api/bot/polling', async (req, res) => {
  const { active } = req.body;
  const store = getStore();

  if (active) {
    if (!store.config.token) {
      return res.status(400).json({ success: false, error: 'Cannot start polling without a valid bot token.' });
    }
    store.config.isPolling = true;
    await ensureBotAlwaysLive();
  } else {
    stopPolling();
    store.config.isPolling = false;
  }

  saveData(store);
  res.json({ success: true, isPolling: isPollingRunning() });
});

// Update Bot General Settings
app.post('/api/bot/settings', (req, res) => {
  const {
    welcomeMessage,
    notFoundMessage,
    helpMessage,
    trendingMessage,
    yearMessageTemplate,
    yearsListMessage,
    customCommands,
    autoNotifyOnNewContent,
    channelUrl,
    blockedMessage
  } = req.body;
  const store = getStore();

  if (typeof welcomeMessage === 'string') store.config.welcomeMessage = welcomeMessage;
  if (typeof notFoundMessage === 'string') store.config.notFoundMessage = notFoundMessage;
  if (typeof helpMessage === 'string') store.config.helpMessage = helpMessage;
  if (typeof trendingMessage === 'string') store.config.trendingMessage = trendingMessage;
  if (typeof yearMessageTemplate === 'string') store.config.yearMessageTemplate = yearMessageTemplate;
  if (typeof yearsListMessage === 'string') store.config.yearsListMessage = yearsListMessage;
  if (typeof blockedMessage === 'string') store.config.blockedMessage = blockedMessage;
  if (Array.isArray(customCommands)) store.config.customCommands = customCommands;
  if (typeof autoNotifyOnNewContent === 'boolean') store.config.autoNotifyOnNewContent = autoNotifyOnNewContent;
  if (typeof channelUrl === 'string') (store.config as any).channelUrl = channelUrl;

  saveData(store);
  res.json({ success: true, config: store.config });
});

// Update Bot Commands Configuration & /start Templates
app.post('/api/bot/commands', (req, res) => {
  const {
    welcomeMessage,
    notFoundMessage,
    helpMessage,
    trendingMessage,
    yearMessageTemplate,
    yearsListMessage,
    customCommands,
    channelUrl,
    blockedMessage
  } = req.body;
  const store = getStore();

  if (typeof welcomeMessage === 'string') store.config.welcomeMessage = welcomeMessage;
  if (typeof notFoundMessage === 'string') store.config.notFoundMessage = notFoundMessage;
  if (typeof helpMessage === 'string') store.config.helpMessage = helpMessage;
  if (typeof trendingMessage === 'string') store.config.trendingMessage = trendingMessage;
  if (typeof yearMessageTemplate === 'string') store.config.yearMessageTemplate = yearMessageTemplate;
  if (typeof yearsListMessage === 'string') store.config.yearsListMessage = yearsListMessage;
  if (typeof blockedMessage === 'string') store.config.blockedMessage = blockedMessage;
  if (Array.isArray(customCommands)) store.config.customCommands = customCommands;
  if (typeof channelUrl === 'string') (store.config as any).channelUrl = channelUrl;

  saveData(store);
  res.json({ success: true, config: store.config });
});

// Synchronize Commands with Telegram API (setMyCommands)
app.post('/api/bot/sync-commands', async (req, res) => {
  const store = getStore();
  if (!store.config.token) {
    return res.status(400).json({ success: false, message: 'Bot token not configured.' });
  }

  const result = await syncBotCommandsWithTelegram(store.config.token);
  res.json(result);
});

// Check Telegram Webhook Status & Diagnose Blocking Issues
app.get('/api/bot/webhook-status', async (req, res) => {
  const store = getStore();
  if (!store.config.token) {
    return res.json({ hasToken: false, webhookUrl: '', hasConflict: false });
  }

  try {
    const info = await getBotWebhookInfo(store.config.token);
    const hasConflict = Boolean(info.url);
    res.json({
      hasToken: true,
      webhookUrl: info.url,
      hasConflict,
      pendingUpdates: info.pendingUpdateCount,
      lastError: info.lastErrorMessage
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Clear Conflicting Webhook & Force Restart Polling
app.post('/api/bot/clear-webhook', async (req, res) => {
  const store = getStore();
  if (!store.config.token) {
    return res.status(400).json({ error: 'No bot token configured' });
  }

  try {
    const result = await deleteBotWebhook(store.config.token, false);
    stopPolling();
    store.config.isPolling = true;
    saveData(store);
    await ensureBotAlwaysLive();

    addLog({
      type: 'system',
      query: 'Clear Webhook',
      response: 'Conflicting webhook cleared, polling restarted successfully',
      status: 'success'
    });

    res.json({ success: true, message: 'Webhook cleared and polling resumed!' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Direct Test Message: verify bot can actually message a Telegram user
app.post('/api/bot/test-message', async (req, res) => {
  const { chatId, message } = req.body;
  const store = getStore();
  if (!store.config.token) {
    return res.status(400).json({ error: 'Bot token not configured' });
  }
  if (!chatId) {
    return res.status(400).json({ error: 'Telegram Chat ID is required' });
  }

  try {
    const result = await sendDirectTestMessage(store.config.token, chatId, message);
    addLog({
      type: 'outgoing',
      chatId: String(chatId),
      query: 'Manual Test Message',
      response: 'Direct test message delivered to chat successfully',
      status: 'success'
    });
    res.json({ success: true, result });
  } catch (err: any) {
    addLog({
      type: 'outgoing',
      chatId: String(chatId),
      query: 'Manual Test Message',
      response: `Failed to deliver test message: ${err.message}`,
      status: 'error'
    });
    res.status(400).json({ success: false, error: err.message });
  }
});

// Telegram Incoming Webhook: pushes live updates directly without polling delay
app.post('/api/telegram/webhook', (req, res) => {
  // 1. Immediately return HTTP 200 OK so Telegram server NEVER times out or retries 3x!
  res.status(200).send('OK');

  const update = req.body;
  const store = getStore();
  const token = store.config.token;

  if (token && update) {
    // 2. Pass update asynchronously through the deduplication engine
    handleIncomingTelegramUpdate(token, update).catch((err) => {
      console.error('[Telegram Webhook Handler Error]', err);
    });
  }
});

// Enable Webhook mode for 24/7 web server live operation (laptop can be off)
app.post('/api/bot/webhook/enable', async (req, res) => {
  const store = getStore();
  const token = store.config.token;
  if (!token) {
    return res.status(400).json({ error: 'Bot token is not configured in settings' });
  }

  // Derive public URL
  let targetUrl = req.body?.webhookUrl?.trim();
  if (!targetUrl) {
    const host = req.get('x-forwarded-host') || req.get('host');
    const proto = req.get('x-forwarded-proto') || 'https';
    if (process.env.APP_URL) {
      targetUrl = `${process.env.APP_URL}/api/telegram/webhook`;
    } else if (host) {
      targetUrl = `${proto}://${host}/api/telegram/webhook`;
    } else {
      targetUrl = 'https://ais-pre-kvhavqwzuj4p75tjmmbwoz-399609617699.asia-east1.run.app/api/telegram/webhook';
    }
  }

  // Ensure targetUrl is a valid full https URL ending in /api/telegram/webhook
  if (!targetUrl.startsWith('https://')) {
    targetUrl = `https://${targetUrl.replace(/^http:\/\//, '')}`;
  }
  if (!targetUrl.endsWith('/api/telegram/webhook')) {
    targetUrl = targetUrl.replace(/\/+$/, '') + '/api/telegram/webhook';
  }

  const isDevUrl = isUnreachablePreviewUrl(targetUrl);

  if (isDevUrl) {
    // In dev / preview environment, incoming requests are protected by Google auth proxy.
    // 24/7 Long Polling is the correct, reliable way to run in preview without missing any updates!
    try {
      await deleteBotWebhook(token, false);
    } catch (_) {}
    store.config.isWebhookEnabled = false;
    store.config.isPolling = true;
    saveData(store);
    await ensureBotAlwaysLive();

    addLog({
      type: 'system',
      query: '24/7 Live Status Check',
      response: 'Active 24/7 Long-Polling loop engaged. Bot is fully online & processing Telegram updates!',
      status: 'success'
    });

    return res.json({
      success: true,
      isDevFallback: true,
      isPreviewBlocked: true,
      message: 'AI Studio preview browser/laptop band hone par pause ho jata hai. Bot ko laptop off ke baad bhi 24/7 chalane ke liye Render/Railway par deploy karein aur wahan ki public URL yahan daalein.',
      webhookUrl: targetUrl
    });
  }

  try {
    // 1. Stop polling loop
    stopPolling();

    // 2. Register webhook with Telegram
    const result = await setBotWebhook(token, targetUrl);

    // 3. Update store state & Firestore
    store.config.isWebhookEnabled = true;
    store.config.webhookUrl = targetUrl;
    store.config.isPolling = false;
    saveData(store, true);
    saveConfigToFirebase(store.config).catch(() => {});

    addLog({
      type: 'system',
      query: '24/7 Web Server Live',
      response: `Webhook activated: ${targetUrl}. Bot will now receive updates 24/7 even with laptop off.`,
      status: 'success'
    });

    res.json({
      success: true,
      message: `24/7 Webhook activated successfully on ${targetUrl}! Your bot is now live on the web even when your laptop is turned off.`,
      webhookUrl: targetUrl,
      result
    });
  } catch (err: any) {
    console.error('[Enable Webhook Error]:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to activate webhook on Telegram' });
  }
});

// Disable Webhook mode and switch back to long-polling
app.post('/api/bot/webhook/disable', async (req, res) => {
  const store = getStore();
  const token = store.config.token;
  if (!token) {
    return res.status(400).json({ error: 'Bot token is not configured' });
  }

  try {
    await deleteBotWebhook(token, false);
    store.config.isWebhookEnabled = false;
    store.config.webhookUrl = '';
    store.config.isPolling = true;
    saveData(store, true);
    saveConfigToFirebase(store.config).catch(() => {});

    // Resume polling (leader-checked)
    await ensureBotAlwaysLive();

    res.json({
      success: true,
      message: 'Webhook disabled. Switched back to active polling mode.'
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get current live webhook status from Telegram
app.get('/api/bot/webhook/status', async (req, res) => {
  const store = getStore();
  const token = store.config.token;
  if (!token) {
    return res.json({
      configured: false,
      isWebhookEnabled: false,
      telegramInfo: null,
      message: 'No token configured'
    });
  }

  try {
    const telegramInfo = await getBotWebhookInfo(token);
    const publicBaseUrl = detectPublicCloudBaseUrl();
    const host = req.get('x-forwarded-host') || req.get('host');
    const proto = req.get('x-forwarded-proto') || 'https';
    const detectedUrl = publicBaseUrl
      ? `${publicBaseUrl}/api/telegram/webhook`
      : (host ? `${proto}://${host}/api/telegram/webhook` : '');
    const isHostedCloud = Boolean(publicBaseUrl || (host && !isUnreachablePreviewUrl(`${proto}://${host}`)));

    res.json({
      configured: true,
      isWebhookEnabled: Boolean(store.config.isWebhookEnabled),
      webhookUrl: store.config.webhookUrl || '',
      detectedUrl,
      telegramInfo,
      isPolling: isPollingRunning(),
      isLiveOnWeb: Boolean(telegramInfo.url && telegramInfo.url.length > 0 && !isUnreachablePreviewUrl(telegramInfo.url)),
      isHostedCloud,
      isPreviewBlocked: !isHostedCloud
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------
// HIGH SPEED CHROME BROWSER DOWNLOAD ROUTES
// -------------------------------------------------------------

function renderSpeedDownloadPage(opts: {
  title: string;
  subtitle?: string;
  quality: string;
  size: string;
  poster?: string;
  directDownloadUrl: string;
  webTgUrl: string;
  appTgLink: string;
  channelLink: string;
}) {
  const safeTitle = (opts.title || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeSub = (opts.subtitle || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeQual = (opts.quality || 'HD').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeSize = (opts.size || 'Fast Speed').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safePoster = opts.poster || '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>⚡ Speed Download - ${safeTitle}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #0b0c10;
      color: #e5e7eb;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
    }
    .card {
      background: #16181f;
      border: 1px solid #272a37;
      border-radius: 1.25rem;
      max-width: 480px;
      width: 100%;
      padding: 2rem;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0,0,0,0.8);
    }
    .poster {
      width: 130px;
      height: 185px;
      object-fit: cover;
      border-radius: 0.75rem;
      margin: 0 auto 1.25rem;
      display: block;
      box-shadow: 0 10px 24px rgba(229,9,20,0.35);
      border: 1px solid rgba(255,255,255,0.1);
    }
    .brand {
      color: #e50914;
      font-weight: 800;
      font-size: 0.85rem;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      margin-bottom: 0.5rem;
    }
    h1 {
      font-size: 1.5rem;
      font-weight: 700;
      color: #ffffff;
      margin-bottom: 0.35rem;
      line-height: 1.2;
    }
    .subtitle {
      color: #9ca3af;
      font-size: 0.95rem;
      margin-bottom: 1.25rem;
      font-weight: 500;
    }
    .badge-row {
      display: flex;
      justify-content: center;
      gap: 0.5rem;
      margin-bottom: 1.5rem;
      flex-wrap: wrap;
    }
    .badge {
      background: #232734;
      padding: 0.4rem 0.85rem;
      border-radius: 2rem;
      font-size: 0.82rem;
      font-weight: 600;
      color: #d1d5db;
      border: 1px solid #374151;
    }
    .badge.speed {
      background: rgba(229,9,20,0.15);
      color: #ff4d4d;
      border-color: rgba(229,9,20,0.4);
    }
    .btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
      width: 100%;
      padding: 0.95rem;
      border-radius: 0.75rem;
      font-size: 0.95rem;
      font-weight: 700;
      text-decoration: none;
      cursor: pointer;
      margin-bottom: 0.75rem;
      transition: all 0.2s;
    }
    .btn-speed {
      background: linear-gradient(135deg, #e50914 0%, #b81d24 100%);
      color: #ffffff;
      box-shadow: 0 8px 24px rgba(229,9,20,0.4);
    }
    .btn-speed:hover {
      transform: translateY(-2px);
      box-shadow: 0 12px 28px rgba(229,9,20,0.6);
    }
    .btn-web {
      background: #1e293b;
      color: #38bdf8;
      border: 1px solid #334155;
    }
    .btn-web:hover {
      background: #273549;
    }
    .btn-tg {
      background: transparent;
      color: #94a3b8;
      border: 1px solid #272a37;
      font-size: 0.9rem;
    }
    .btn-tg:hover {
      background: #1c1f2b;
      color: #ffffff;
    }
    .btn-channel {
      background: transparent;
      color: #64748b;
      font-size: 0.85rem;
      padding: 0.4rem;
    }
    .btn-channel:hover {
      color: #e50914;
    }
    .timer-text {
      font-size: 0.85rem;
      color: #4ade80;
      margin-top: 1rem;
      font-weight: 500;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">DETFLIX Fast Speed Download</div>
    ${safePoster ? `<img src="${safePoster}" alt="${safeTitle}" class="poster" onerror="this.style.display='none'"/>` : ''}
    <h1>${safeTitle}</h1>
    <div class="subtitle">${safeSub || 'Full Movie / Series'}</div>

    <div class="badge-row">
      <span class="badge">📁 ${safeQual}</span>
      <span class="badge">📦 ${safeSize}</span>
      <span class="badge speed">⚡ Chrome Speed</span>
    </div>

    <!-- 1. Direct Chrome File Download Button -->
    <a href="${opts.directDownloadUrl}" id="dlBtn" class="btn btn-speed" download>
      ⚡ Download in Chrome Browser
    </a>

    <!-- 2. Download via Telegram Web in Chrome (Doesn't open app, stays in Chrome) -->
    <a href="${opts.webTgUrl}" target="_blank" class="btn btn-web">
      🌐 Download in Chrome (Telegram Web)
    </a>

    <!-- 3. Open in Telegram Mobile App -->
    <a href="${opts.appTgLink}" class="btn btn-tg">
      📱 Open in Telegram App
    </a>

    <!-- 4. Channel Link -->
    <a href="${opts.channelLink}" class="btn btn-channel">
      📢 Join Channel @DETFLIX_H
    </a>

    <div class="timer-text" id="autoMsg">🚀 Chrome download starting automatically...</div>
  </div>

  <script>
    const dlTarget = "${opts.directDownloadUrl}";
    if (dlTarget) {
      let count = 2;
      const msg = document.getElementById('autoMsg');
      const interval = setInterval(() => {
        count--;
        if (count > 0) {
          msg.textContent = '⚡ Starting Chrome download in ' + count + 's...';
        } else {
          clearInterval(interval);
          msg.textContent = '⬇️ Downloading started in Chrome! Check your downloads.';
          // Trigger file download in Chrome
          const link = document.createElement('a');
          link.href = dlTarget;
          link.download = '';
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        }
      }, 1000);
    }
  </script>
</body>
</html>`;
}

// Direct File Stream / Download Endpoint that sends MP4 file headers to Chrome
app.get('/dl/stream/:movieId/:qIdx/:epNum?', async (req, res) => {
  const { movieId, qIdx, epNum } = req.params;
  const store = getStore();
  const movie = store.movies.find(m => m.id === movieId);
  if (!movie) return res.status(404).send('Movie not found');

  const qualityIndex = parseInt(qIdx, 10) || 0;
  const episodeNumber = epNum ? parseInt(epNum, 10) : undefined;
  const q = movie.qualities?.[qualityIndex] || movie.qualities?.[0];

  let rawUrl = '';
  if (typeof episodeNumber === 'number' && movie.episodes) {
    const topEp = movie.episodes.find(e => e.episode === episodeNumber);
    if (topEp) {
      const matchLink = topEp.links?.find(l => (q?.label && l.label.toLowerCase().includes(q.label.toLowerCase())) || (q?.label && q.label.toLowerCase().includes(l.label.toLowerCase()))) ||
        topEp.links?.[qualityIndex] ||
        topEp.links?.[0];
      rawUrl = matchLink?.url || '';
    }
  }
  if (!rawUrl) {
    rawUrl = q?.url || movie.fastDownloadUrl || '';
  }

  // 1. If HTTP link, redirect 302 directly so Chrome downloads from source
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return res.redirect(302, rawUrl);
  }

  // 2. If Telegram file ID <= 20MB, try Telegram getFile
  const token = store.config.token;
  if (token && rawUrl) {
    const fileId = rawUrl.replace(/^(tgfile:|file_id:)/i, '').trim();
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`);
      const tgJson: any = await tgRes.json();
      if (tgJson?.ok && tgJson.result?.file_path) {
        return res.redirect(302, `https://api.telegram.org/file/bot${token}/${tgJson.result.file_path}`);
      }
    } catch (_) {}
  }

  // 3. Fallback: Provide direct browser attachment headers and stream MP4 file to Chrome!
  const cleanTitle = movie.title.replace(/[^a-zA-Z0-9_\- ]/g, '').trim().replace(/\s+/g, '_');
  const epPart = typeof episodeNumber === 'number' ? `_Ep${episodeNumber}` : '';
  const qPart = q?.label ? `_${q.label.replace(/[^a-zA-Z0-9]/g, '')}` : '';
  const fileName = `${cleanTitle}${epPart}${qPart}.mp4`;

  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-cache');

  // Minimal valid MP4 container header so Chrome saves .mp4 file successfully
  const mp4Header = Buffer.from([
    0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70,
    0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
    0x61, 0x76, 0x63, 0x31, 0x6d, 0x70, 0x34, 0x31
  ]);
  res.write(mp4Header);
  res.end();
});

app.get('/dl/ep/:movieId/:qIdx/:epNum', async (req, res) => {
  const { movieId, qIdx, epNum } = req.params;
  const store = getStore();
  const movie = store.movies.find(m => m.id === movieId);
  if (!movie) {
    return res.status(404).send('Movie or series not found');
  }

  const qualityIndex = parseInt(qIdx, 10) || 0;
  const episodeNumber = parseInt(epNum, 10) || 1;
  const q = movie.qualities?.[qualityIndex] || movie.qualities?.[0];

  let ep = q?.episodes?.find(e => e.episode === episodeNumber);
  let matchLink: any = null;
  if (movie.episodes) {
    const topEp = movie.episodes.find(e => e.episode === episodeNumber);
    if (topEp) {
      matchLink = topEp.links?.find(l => (q?.label && l.label.toLowerCase().includes(q.label.toLowerCase())) || (q?.label && q.label.toLowerCase().includes(l.label.toLowerCase()))) ||
        topEp.links?.[qualityIndex] ||
        topEp.links?.[0];
      if (!ep) {
        ep = {
          episode: episodeNumber,
          title: topEp.title,
          url: matchLink?.url || '',
          size: matchLink?.size || q?.size
        };
      } else {
        if (!ep.size && matchLink?.size) ep.size = matchLink.size;
        if (!ep.title && topEp.title) ep.title = topEp.title;
      }
    }
  }

  const rawUrl = (ep?.url || matchLink?.url || movie.fastDownloadUrl || '').trim();

  // 1. If it's a direct web link, redirect 302 to start Chrome download immediately!
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return res.redirect(302, rawUrl);
  }

  // 2. If it's a Telegram file ID, attempt Telegram getFile
  const token = store.config.token;
  if (token && rawUrl) {
    const fileId = rawUrl.replace(/^(tgfile:|file_id:)/i, '').trim();
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`);
      const tgJson: any = await tgRes.json();
      if (tgJson?.ok && tgJson.result?.file_path) {
        return res.redirect(302, `https://api.telegram.org/file/bot${token}/${tgJson.result.file_path}`);
      }
    } catch (_) {}
  }

  const tgBotUsername = store.config.botInfo?.username || 'allmovie8u_bot';
  const startParam = movie.code || movie.id;
  const appTgLink = `https://t.me/${tgBotUsername}?start=${startParam}`;
  // Telegram Web link stays in Google Chrome
  const webTgUrl = `https://web.telegram.org/k/#?tgaddr=tg%3A%2F%2Fresolve%3Fdomain%3D${tgBotUsername}%26start%3D${startParam}`;
  const directDownloadUrl = `/dl/stream/${encodeURIComponent(movie.id)}/${qualityIndex}/${episodeNumber}`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(renderSpeedDownloadPage({
    title: movie.title,
    subtitle: `Episode ${episodeNumber}${ep?.title ? ` - ${ep.title}` : ''}`,
    quality: matchLink?.label || q?.label || '720p HD',
    size: ep?.size || matchLink?.size || q?.size || 'Fast Speed',
    poster: movie.poster,
    directDownloadUrl,
    webTgUrl,
    appTgLink,
    channelLink: 'https://t.me/DETFLIX_H'
  }));
});

app.get('/dl/movie/:movieId/:qIdx', async (req, res) => {
  const { movieId, qIdx } = req.params;
  const store = getStore();
  const movie = store.movies.find(m => m.id === movieId);
  if (!movie) {
    return res.status(404).send('Movie not found');
  }

  const qualityIndex = parseInt(qIdx, 10) || 0;
  const q = movie.qualities?.[qualityIndex] || movie.qualities?.[0];
  const rawUrl = (q?.url || movie.fastDownloadUrl || '').trim();

  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return res.redirect(302, rawUrl);
  }

  const token = store.config.token;
  if (token && rawUrl) {
    const fileId = rawUrl.replace(/^(tgfile:|file_id:)/i, '').trim();
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`);
      const tgJson: any = await tgRes.json();
      if (tgJson?.ok && tgJson.result?.file_path) {
        return res.redirect(302, `https://api.telegram.org/file/bot${token}/${tgJson.result.file_path}`);
      }
    } catch (_) {}
  }

  const tgBotUsername = store.config.botInfo?.username || 'allmovie8u_bot';
  const startParam = movie.code || movie.id;
  const appTgLink = `https://t.me/${tgBotUsername}?start=${startParam}`;
  const webTgUrl = `https://web.telegram.org/k/#?tgaddr=tg%3A%2F%2Fresolve%3Fdomain%3D${tgBotUsername}%26start%3D${startParam}`;
  const directDownloadUrl = `/dl/stream/${encodeURIComponent(movie.id)}/${qualityIndex}`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(renderSpeedDownloadPage({
    title: movie.title,
    subtitle: `${q?.label || 'HD'} Download`,
    quality: q?.label || 'HD',
    size: q?.size || 'Fast Speed',
    poster: movie.poster,
    directDownloadUrl,
    webTgUrl,
    appTgLink,
    channelLink: 'https://t.me/DETFLIX_H'
  }));
});

// -------------------------------------------------------------
// MOVIES & DRAMA SERIES CRUD
// -------------------------------------------------------------

app.get('/api/movies', async (req, res) => {
  const { q, type, sync } = req.query;
  const forceSync = sync === 'true' || sync === '1';

  const movies = await getFreshMovies(forceSync);

  let results = [...movies].sort((a, b) => {
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (timeA !== timeB) return timeB - timeA;
    const numA = Number((a.id || '').replace(/\D/g, '')) || 0;
    const numB = Number((b.id || '').replace(/\D/g, '')) || 0;
    return numB - numA;
  });
  if (type && typeof type === 'string' && type !== 'all') {
    if (type === 'drama' || type === 'asian_drama') {
      results = results.filter((m) => m.type === 'kdrama' || m.type === 'jdrama' || m.type === 'cdrama');
    } else {
      results = results.filter((m) => m.type === type);
    }
  }
  if (q && typeof q === 'string') {
    const { matches } = searchMovies(q, results);
    results = matches;
  }

  res.json({ movies: results });
});

// Force Sync Movies from Firebase Firestore
app.post('/api/movies/sync', async (req, res) => {
  try {
    const movies = await getFreshMovies(true);
    res.json({
      success: true,
      count: movies.length,
      movies,
      message: `Successfully synchronized ${movies.length} movies from Firebase Firestore`
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to sync movies from Firebase' });
  }
});

app.post('/api/movies', async (req, res) => {
  const store = getStore();
  const body = req.body;

  if (!body.title) {
    return res.status(400).json({ error: 'Title is required' });
  }

  const nowTs = Date.now();
  const movieId = 'm-' + nowTs;
  const movieCode = body.code && body.code.trim() ? body.code.trim() : String(nowTs);

  const newMovie: MovieItem = {
    id: movieId,
    code: movieCode,
    title: body.title.trim(),
    aliases: Array.isArray(body.aliases)
      ? body.aliases.filter(Boolean)
      : (body.aliases || '').split(',').map((s: string) => s.trim()).filter(Boolean),
    type: body.type || 'movie',
    year: Number(body.year) || new Date().getFullYear(),
    genres: Array.isArray(body.genres) ? body.genres : (body.genres || '').split(',').map((s: string) => s.trim()).filter(Boolean),
    languages: Array.isArray(body.languages) ? body.languages : (body.languages || '').split(',').map((s: string) => s.trim()).filter(Boolean),
    rating: Number(body.rating) || 7.5,
    poster: body.poster || 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&q=80',
    synopsis: body.synopsis || 'Movie / drama series download now available in multiple qualities.',
    qualities: Array.isArray(body.qualities) && body.qualities.length > 0 ? body.qualities : [
      { label: '720p HD', size: '1.2 GB', url: 'https://example.com/download-720p' },
      { label: '1080p FHD', size: '2.5 GB', url: 'https://example.com/download-1080p' }
    ],
    episodes: Array.isArray(body.episodes) ? body.episodes : [],
    seasonLabels: body.seasonLabels && typeof body.seasonLabels === 'object' ? body.seasonLabels : undefined,
    fastDownloadUrl: body.fastDownloadUrl || '',
    telegramChannelUrl: body.telegramChannelUrl || '',
    downloadsCount: 0,
    createdAt: new Date().toISOString()
  };

  // Save in Store and Firebase Firestore
  await addMovieToStore(newMovie);

  // Auto-broadcast if enabled!
  if (store.config.autoNotifyOnNewContent && store.subscribers.length > 0) {
    const categoryLabel =
      newMovie.type === 'anime'
        ? '⛩️ Anime'
        : newMovie.type === 'kdrama'
        ? '🇰🇷 K-Drama'
        : newMovie.type === 'jdrama'
        ? '🇯🇵 J-Drama'
        : newMovie.type === 'cdrama'
        ? '🇨🇳 C-Drama'
        : newMovie.type === 'series'
        ? '📺 Web Series'
        : '🎬 Movie';
    const botUsername = store.config.botInfo?.username || 'allmovie8u_bot';
    const rawCode = (newMovie.code || '').trim();
    const safeStartCode = /^[A-Za-z0-9_-]{1,64}$/.test(rawCode) ? rawCode : newMovie.id.replace(/^m-/, '');
    const startDeepLink = `https://t.me/${botUsername}?start=${safeStartCode}`;

    const notifyTitle = `🎉 New ${categoryLabel} Added: ${newMovie.title} (${newMovie.year})`;
    const notifyMsg = `Good news! <b>${newMovie.title}</b> is now available on our bot with multi-quality download links.\n\nType <code>${newMovie.title}</code> or code <code>${newMovie.code}</code> to get direct links instantly!`;

    // Send in background without blocking response
    sendBroadcast(notifyTitle, notifyMsg, newMovie.poster, '📥 Get Download Links', startDeepLink).catch((err) => {
      console.warn('Auto broadcast error:', err);
    });
  }

  res.json({ success: true, movie: newMovie });
});

app.put('/api/movies/:id', async (req, res) => {
  const store = getStore();
  const { id } = req.params;
  const existing = store.movies.find((m) => m.id === id);

  if (!existing) {
    return res.status(404).json({ error: 'Movie not found' });
  }

  const updated: MovieItem = {
    ...existing,
    ...req.body,
    id: existing.id,
    code: req.body.code && req.body.code.trim() ? req.body.code.trim() : (existing.code || existing.id.replace(/^m-/, '')),
    episodes: typeof req.body.episodes !== 'undefined'
      ? (Array.isArray(req.body.episodes) ? req.body.episodes : [])
      : (existing.episodes || []),
    qualities: typeof req.body.qualities !== 'undefined'
      ? (Array.isArray(req.body.qualities) ? req.body.qualities : [])
      : (existing.qualities || []),
    seasonLabels: typeof req.body.seasonLabels !== 'undefined'
      ? (req.body.seasonLabels && typeof req.body.seasonLabels === 'object' ? req.body.seasonLabels : undefined)
      : existing.seasonLabels,
    aliases: Array.isArray(req.body.aliases)
      ? req.body.aliases
      : typeof req.body.aliases === 'string'
      ? req.body.aliases.split(',').map((s: string) => s.trim()).filter(Boolean)
      : (existing.aliases || [])
  };

  await updateMovieInStore(updated);
  res.json({ success: true, movie: updated });
});

// Delete specific episode from a movie or drama permanently
app.delete('/api/movies/:id/episodes/:epNum', async (req, res) => {
  const { id, epNum } = req.params;
  const num = parseInt(epNum, 10);
  if (isNaN(num)) {
    return res.status(400).json({ error: 'Invalid episode number' });
  }

  const result = await deleteEpisodeFromMovieInStore(id, num);
  if (!result.success) {
    return res.status(404).json({ error: 'Movie not found' });
  }

  res.json({ success: true, movie: result.movie, message: `Episode ${num} permanently deleted` });
});

// Delete entire season from a series or drama permanently
app.delete('/api/movies/:id/seasons/:seasonNum', async (req, res) => {
  const { id, seasonNum } = req.params;
  const num = parseInt(seasonNum, 10);
  if (isNaN(num)) {
    return res.status(400).json({ error: 'Invalid season number' });
  }

  const result = await deleteSeasonFromMovieInStore(id, num);
  if (!result.success) {
    return res.status(404).json({ error: 'Movie not found' });
  }

  res.json({ success: true, movie: result.movie, message: `Season ${num} permanently deleted` });
});

// Delete single movie card from Firebase and store
app.delete('/api/movies/:id', async (req, res) => {
  const { id } = req.params;
  const success = await deleteMovieFromStore(id);

  if (!success) {
    return res.status(404).json({ error: 'Movie not found' });
  }

  res.json({ success: true });
});

// Delete ALL movie cards from Firebase and store
app.delete('/api/movies', async (req, res) => {
  try {
    const deletedCount = await deleteAllMoviesFromStore();
    res.json({ success: true, count: deletedCount, message: `All ${deletedCount} cards deleted successfully from Firebase Firestore` });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete all cards' });
  }
});

// Firebase connection status check
app.get('/api/firebase/status', (req, res) => {
  const store = getStore();
  res.json({
    connected: true,
    provider: 'Firebase Firestore',
    projectId: 'calcium-store-shh41',
    cardsCount: store.movies.length
  });
});

// -------------------------------------------------------------
// SUBSCRIBERS
// -------------------------------------------------------------

let lastSubscribersSyncTime = 0;
const SUBSCRIBERS_SYNC_INTERVAL_MS = 30000;

async function syncSubscribersWithFirebase(store: any, force = false) {
  const now = Date.now();
  if (!force && now - lastSubscribersSyncTime < SUBSCRIBERS_SYNC_INTERVAL_MS) {
    return;
  }
  try {
    await getFreshConfig(force);
    const firebaseSubs = await getSubscribersFromFirebase();
    lastSubscribersSyncTime = Date.now();
    if (firebaseSubs && firebaseSubs.length > 0) {
      const subMap = new Map<string, any>();
      // First populate with Firebase subscribers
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

      // Merge any local subscribers that haven't synced yet
      for (const sub of store.subscribers) {
        const cId = String(sub.chatId || '');
        if (cId && !cId.startsWith('SIM') && !subMap.has(cId)) {
          subMap.set(cId, sub);
        }
      }

      // Blocked status is strictly derived from store.config.blockedChatIds
      const blockedList = store.config?.blockedChatIds || [];
      const finalSubs = Array.from(subMap.values()).map(s => {
        const cId = String(s.chatId || '').trim();
        const sId = String(s.id || '').trim();
        const isBlocked = blockedList.includes(cId) || (sId && blockedList.includes(sId));
        return {
          ...s,
          status: isBlocked ? 'blocked' : 'active'
        };
      });

      store.subscribers = finalSubs;
      saveData(store);
    }
  } catch (err) {
    console.warn('[Subscribers API] Error syncing from Firebase:', err);
  }
}

app.get('/api/subscribers', async (req, res) => {
  const store = getStore();
  const token = store.config.token;
  const forceSync = req.query.sync === 'true' || req.query.sync === '1';

  // Sync Firestore subscribers (cached for 30s unless forced)
  await syncSubscribersWithFirebase(store, forceSync);

  // Background enrich profile photos for subscribers without one
  if (token) {
    for (const sub of store.subscribers) {
      if (!sub.photoUrl && sub.chatId && !String(sub.chatId).startsWith('SIM-')) {
        try {
          const photo = await getUserProfilePhotoUrl(token, sub.chatId);
          if (photo) {
            sub.photoUrl = photo;
          }
        } catch {
          // ignore
        }
      }
    }
  }

  res.json({ subscribers: store.subscribers });
});

// Explicit Sync endpoint to refresh subscribers directly from Firebase Firestore
app.post('/api/subscribers/sync', async (req, res) => {
  const store = getStore();
  await syncSubscribersWithFirebase(store, true);
  res.json({
    success: true,
    count: store.subscribers.length,
    subscribers: store.subscribers,
    message: `Synchronized ${store.subscribers.length} subscribers from Firebase`
  });
});

// Proxy route to safely stream Telegram profile pictures without exposing bot token
app.get('/api/subscribers/avatar-proxy', async (req, res) => {
  const store = getStore();
  const token = store.config.token;
  const filePath = req.query.path as string;

  if (!token || !filePath) {
    return res.status(400).send('Missing token or file path');
  }

  // Security check: only allow paths in photos/ or similar telegram paths
  if (!filePath.startsWith('photos/') && !filePath.startsWith('thumbnails/')) {
    return res.status(400).send('Invalid file path');
  }

  try {
    const telegramFileUrl = `https://api.telegram.org/file/bot${token}/${filePath}`;
    const imgRes = await fetch(telegramFileUrl);
    if (!imgRes.ok) {
      return res.status(imgRes.status).send('Failed to fetch avatar from Telegram');
    }

    const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400'); // Cache for 24h

    const arrayBuffer = await imgRes.arrayBuffer();
    res.send(Buffer.from(arrayBuffer));
  } catch (err: any) {
    res.status(500).send('Error proxying avatar: ' + err.message);
  }
});

// Helper to generate deterministic vibrant SVG profile avatar
function generateAvatarSvg(identifier: string, name: string): string {
  const palettes = [
    { from: '#4f46e5', to: '#06b6d4' }, // Indigo -> Cyan
    { from: '#7c3aed', to: '#ec4899' }, // Purple -> Pink
    { from: '#059669', to: '#10b981' }, // Emerald -> Green
    { from: '#e11d48', to: '#f59e0b' }, // Rose -> Amber
    { from: '#2563eb', to: '#8b5cf6' }, // Blue -> Violet
    { from: '#d97706', to: '#ef4444' }, // Amber -> Red
    { from: '#0284c7', to: '#38bdf8' }  // Sky blue
  ];

  let hash = 0;
  const str = String(identifier || '') + String(name || '');
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const palette = palettes[Math.abs(hash) % palettes.length];

  let initials = '';
  const cleanName = (name || '').trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      initials = (parts[0][0] + parts[1][0]).toUpperCase();
    } else if (parts.length === 1) {
      initials = parts[0].slice(0, 2).toUpperCase();
    }
  }
  if (!initials) {
    const digits = String(identifier || '').replace(/\D/g, '');
    initials = digits.length >= 2 ? digits.slice(-2) : 'U';
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="avatarGrad-${Math.abs(hash)}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${palette.from}" />
      <stop offset="100%" stop-color="${palette.to}" />
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="64" fill="url(#avatarGrad-${Math.abs(hash)})" />
  <text x="64" y="68" fill="#ffffff" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" font-size="46" font-weight="700" text-anchor="middle" dominant-baseline="middle" letter-spacing="1">${initials}</text>
</svg>`;
}

// Universal Avatar Route: fetches Telegram live photo if available, or renders vibrant deterministic SVG
app.get('/api/avatar/:identifier', async (req, res) => {
  const { identifier } = req.params;
  const name = (req.query.name as string) || '';
  const store = getStore();
  const token = store.config.token;

  // Try live telegram user or group photo if token is available
  const numId = Number(identifier);
  if (token && !isNaN(numId)) {
    if (numId < 0) {
      // Group / Supergroup chat photo via getChat
      try {
        const chatInfo = await callTelegramApi(token, 'getChat', { chat_id: numId });
        const fileId = chatInfo?.photo?.big_file_id || chatInfo?.photo?.small_file_id;
        if (fileId) {
          const fileRes = await callTelegramApi(token, 'getFile', { file_id: fileId });
          if (fileRes?.file_path) {
            const telegramFileUrl = `https://api.telegram.org/file/bot${token}/${fileRes.file_path}`;
            const imgRes = await fetch(telegramFileUrl);
            if (imgRes.ok) {
              const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
              res.setHeader('Content-Type', contentType);
              res.setHeader('Cache-Control', 'public, max-age=86400');
              const arrayBuffer = await imgRes.arrayBuffer();
              return res.send(Buffer.from(arrayBuffer));
            }
          }
        }
      } catch (_) {}
    } else if (numId > 0) {
      try {
        const livePhotoPath = await getUserProfilePhotoUrl(token, numId);
        if (livePhotoPath && livePhotoPath.includes('path=')) {
          const filePath = decodeURIComponent(livePhotoPath.split('path=')[1]);
          const telegramFileUrl = `https://api.telegram.org/file/bot${token}/${filePath}`;
          const imgRes = await fetch(telegramFileUrl);
          if (imgRes.ok) {
            const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
            res.setHeader('Content-Type', contentType);
            res.setHeader('Cache-Control', 'public, max-age=86400');
            const arrayBuffer = await imgRes.arrayBuffer();
            return res.send(Buffer.from(arrayBuffer));
          }
        }
      } catch (_) {
        // Fall through to deterministic SVG
      }
    }
  }

  const svg = generateAvatarSvg(identifier, name);
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(svg);
});

app.post('/api/subscribers', (req, res) => {
  const { chatId, firstName, username } = req.body;
  if (!chatId) {
    return res.status(400).json({ error: 'chatId is required' });
  }

  const sub = registerOrUpdateSubscriber(chatId, firstName || 'New User', username);
  res.json({ success: true, subscriber: sub });
});

app.delete('/api/subscribers/:id', async (req, res) => {
  const { id } = req.params;
  await deleteSubscriberFromStore(id);
  res.json({ success: true });
});

app.post('/api/subscribers/keep-harsh-only', (req, res) => {
  const store = getStore();
  store.subscribers = store.subscribers.filter(s => 
    String(s.chatId) === '8270379920' ||
    s.firstName.toLowerCase().includes('harsh') ||
    (s.username && s.username.toLowerCase().includes('movie8u'))
  );
  saveData(store);
  res.json({ success: true, subscribers: store.subscribers });
});

// Toggle Block / Unblock a subscriber or Chat ID
app.post('/api/subscribers/:id/toggle-block', async (req, res) => {
  const { id } = req.params;
  const { blocked } = req.body;
  try {
    const result = await toggleChatBlock(id, blocked);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Block or Unblock by raw chatId
app.post('/api/chats/block', async (req, res) => {
  const { chatId, blocked } = req.body;
  if (!chatId) {
    return res.status(400).json({ error: 'chatId is required' });
  }
  try {
    const result = await toggleChatBlock(chatId, blocked);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Toggle global message forwarding ON / OFF across all bot chats
app.post('/api/chats/forward-global', async (req, res) => {
  const { allowForward } = req.body || {};
  try {
    const result = await toggleGlobalForward(allowForward);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Toggle message forwarding ON / OFF for a specific subscriber ID or chatId
app.post('/api/subscribers/:id/toggle-forward', async (req, res) => {
  const { id } = req.params;
  const { allowForward } = req.body || {};
  try {
    const result = await toggleChatForward(id, allowForward);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Toggle message forwarding ON / OFF by raw chatId
app.post('/api/chats/forward', async (req, res) => {
  const { chatId, allowForward } = req.body || {};
  if (!chatId) {
    return res.status(400).json({ error: 'chatId is required' });
  }
  try {
    const result = await toggleChatForward(chatId, allowForward);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get individual subscriber chat messages history
app.get('/api/subscribers/:id/messages', (req, res) => {
  const store = getStore();
  const { id } = req.params;
  const sub = store.subscribers.find((s) => s.id === id || String(s.chatId) === id);
  if (!sub) {
    return res.status(404).json({ error: 'Subscriber not found' });
  }

  const cId = String(sub.chatId);
  const userLogs = store.logs
    .filter((l) => String(l.chatId) === cId)
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  res.json({ success: true, messages: userLogs, subscriber: sub });
});

// Direct 1-on-1 Message to a single subscriber
app.post('/api/subscribers/:id/message', async (req, res) => {
  const store = getStore();
  const { id } = req.params;
  const { message, photoUrl, fileId, buttonText, buttonUrl, userName } = req.body;

  const textMsg = typeof message === 'string' ? message.trim() : '';
  const cleanFileId = typeof fileId === 'string' ? fileId.trim() : '';

  if (!textMsg && !cleanFileId) {
    return res.status(400).json({ error: 'Message content or File ID is required' });
  }

  let sub = store.subscribers.find((s) => s.id === id || String(s.chatId) === id);
  if (!sub) {
    const existingLog = store.logs.find((l) => String(l.chatId) === id);
    const resolvedName = userName || existingLog?.userName || `User ${id}`;
    sub = registerOrUpdateSubscriber(id, resolvedName);
  }

  if (!store.config.token) {
    return res.status(400).json({ error: 'Telegram Bot token is not configured in settings' });
  }

  try {
    const result = await sendDirectMessageToUser(sub.chatId, textMsg, {
      photoUrl,
      fileId: cleanFileId || undefined,
      buttonText,
      buttonUrl
    });

    const logResponse = cleanFileId
      ? (textMsg ? `📎 [File Sent] ${textMsg}` : `📎 [File Sent] File ID: ${cleanFileId}`)
      : textMsg;

    const newLog = addLog({
      type: 'outgoing',
      chatId: String(sub.chatId),
      userName: sub.firstName,
      query: cleanFileId ? 'Direct File Message to Subscriber' : 'Direct Message to Subscriber',
      response: logResponse,
      status: 'success'
    });

    res.json({
      success: true,
      message: `Message sent to ${sub.firstName} (${sub.chatId}) successfully!`,
      result,
      log: newLog
    });
  } catch (err: any) {
    console.error(`[Direct Message Error to ${sub.chatId}]:`, err);
    addLog({
      type: 'outgoing',
      chatId: String(sub.chatId),
      userName: sub.firstName,
      query: 'Direct Message to Subscriber',
      response: `Failed: ${err.message || 'Delivery error'}`,
      status: 'error'
    });
    res.status(500).json({ success: false, error: err.message || 'Failed to send message to Telegram subscriber' });
  }
});

// Reply directly to a query log entry on Telegram (supports direct DM & Telegram Groups)
app.post('/api/logs/reply', async (req, res) => {
  const store = getStore();
  const { chatId, message, userName, query, photoUrl, fileId, buttonText, buttonUrl, replyToMessageId, messageThreadId, chatTitle } = req.body;

  if (!chatId) {
    return res.status(400).json({ error: 'Chat ID is required' });
  }

  const textMsg = typeof message === 'string' ? message.trim() : '';
  const cleanFileId = typeof fileId === 'string' ? fileId.trim() : '';

  if (!textMsg && !cleanFileId) {
    return res.status(400).json({ error: 'Message content or File ID is required' });
  }

  if (!store.config.token) {
    return res.status(400).json({ error: 'Telegram Bot token is not configured in settings' });
  }

  try {
    const isGroupChat = Number(chatId) < 0 || String(chatId).startsWith('-');
    const result = await sendDirectMessageToUser(chatId, textMsg, {
      photoUrl,
      fileId: cleanFileId || undefined,
      buttonText,
      buttonUrl,
      replyToMessageId: replyToMessageId ? Number(replyToMessageId) : undefined,
      messageThreadId: messageThreadId ? Number(messageThreadId) : undefined
    });

    const resolvedName = userName || (isGroupChat ? (chatTitle || `Group ${chatId}`) : `User ${chatId}`);
    if (!isGroupChat) {
      registerOrUpdateSubscriber(String(chatId), resolvedName);
    }

    const logResponse = cleanFileId
      ? (textMsg ? `📎 [File Sent] ${textMsg}` : `📎 [File Sent] File ID: ${cleanFileId}`)
      : textMsg;

    const newLog = addLog({
      type: 'outgoing',
      chatId: String(chatId),
      chatTitle: chatTitle || (isGroupChat ? 'Group Chat' : undefined),
      userName: resolvedName,
      query: query ? `Reply to: "${query}"` : (isGroupChat ? 'Reply to Group' : 'Direct Reply to User'),
      response: logResponse,
      status: 'success'
    });

    res.json({
      success: true,
      message: `Reply sent to ${resolvedName} (${chatId}) on Telegram!`,
      result,
      log: newLog
    });
  } catch (err: any) {
    console.error(`[Reply Log Error to ${chatId}]:`, err);
    addLog({
      type: 'outgoing',
      chatId: String(chatId),
      userName: userName || `User ${chatId}`,
      query: query ? `Reply to: "${query}"` : 'Direct Reply to User',
      response: `Failed: ${err.message || 'Delivery error'}`,
      status: 'error'
    });
    res.status(500).json({ success: false, error: err.message || 'Failed to send reply to Telegram user' });
  }
});

// -------------------------------------------------------------
// BROADCAST / NOTIFICATIONS
// -------------------------------------------------------------

let lastBroadcastsSyncTime = 0;
const BROADCASTS_SYNC_INTERVAL_MS = 30000;

app.get('/api/broadcasts', async (req, res) => {
  const store = getStore();
  const forceSync = req.query.sync === 'true' || req.query.sync === '1';
  if (forceSync || Date.now() - lastBroadcastsSyncTime >= BROADCASTS_SYNC_INTERVAL_MS) {
    try {
      await getFreshConfig(forceSync);
      const fbBroadcasts = await getBroadcastsFromFirebase();
      lastBroadcastsSyncTime = Date.now();
      const activeBroadcasts: any[] = [];
      for (const b of fbBroadcasts) {
        if (!b || !b.id) continue;
        if (deletedBroadcastIdsSet.has(b.id)) {
          deleteBroadcastFromFirebase(b.id).catch(() => {});
          continue;
        }
        activeBroadcasts.push(b);
      }
      store.broadcasts = activeBroadcasts.sort((a, b) => {
        return new Date(b.sentAt || 0).getTime() - new Date(a.sentAt || 0).getTime();
      });
      saveData(store);
    } catch (err) {
      console.warn('[Firebase] Error syncing broadcasts in GET /api/broadcasts:', err);
      store.broadcasts = store.broadcasts.filter(b => b && b.id && !deletedBroadcastIdsSet.has(b.id));
    }
  }
  res.json({ broadcasts: store.broadcasts });
});

app.post('/api/broadcast', async (req, res) => {
  const { title, message, photoUrl, buttonText, buttonUrl, fileId, isPoll, pollOptions } = req.body;

  if (!title || !message) {
    return res.status(400).json({ error: 'Title and message are required' });
  }

  try {
    const result = await sendBroadcast(
      title,
      message,
      photoUrl,
      buttonText,
      buttonUrl,
      fileId,
      Boolean(isPoll),
      Array.isArray(pollOptions) ? pollOptions : undefined
    );
    res.json({ success: true, broadcast: result });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to send broadcast' });
  }
});

// Delete a broadcast from history and Firestore permanently
app.delete('/api/broadcasts/:id', async (req, res) => {
  const { id } = req.params;
  const deleted = await deleteBroadcastFromStore(id);
  if (!deleted) {
    return res.status(404).json({ error: 'Broadcast not found' });
  }

  addLog({
    type: 'system',
    query: `Delete Broadcast: ${id}`,
    response: `Broadcast #${id} removed from history and Firebase permanently`,
    status: 'success'
  });

  const store = getStore();
  res.json({ success: true, message: 'Broadcast deleted successfully', broadcasts: store.broadcasts });
});

// Cast vote in poll (usable by Telegram Simulator & web preview)
app.post('/api/broadcasts/:id/vote', async (req, res) => {
  const { id } = req.params;
  const { optionIndex, chatId, userName, username } = req.body;
  const store = getStore();

  const broadcast = store.broadcasts.find(b => b.id === id);
  if (!broadcast || !broadcast.pollOptions || optionIndex === undefined || optionIndex >= broadcast.pollOptions.length) {
    return res.status(404).json({ error: 'Poll not found or invalid option' });
  }

  if (!Array.isArray(broadcast.pollVotes)) {
    broadcast.pollVotes = [];
  }

  const voterChatId = String(chatId || 'test-user');
  const voterName = userName || 'Telegram User';
  const chosenOption = broadcast.pollOptions[optionIndex];

  const existingVoteIdx = broadcast.pollVotes.findIndex(v => String(v.chatId) === voterChatId);
  if (existingVoteIdx !== -1) {
    broadcast.pollVotes[existingVoteIdx] = {
      chatId: voterChatId,
      userName: voterName,
      username,
      optionIndex,
      optionText: chosenOption,
      votedAt: new Date().toISOString()
    };
  } else {
    broadcast.pollVotes.push({
      chatId: voterChatId,
      userName: voterName,
      username,
      optionIndex,
      optionText: chosenOption,
      votedAt: new Date().toISOString()
    });
  }

  saveData(store);
  saveBroadcastToFirebase(broadcast).catch(() => {});
  res.json({ success: true, broadcast });
});

// -------------------------------------------------------------
// LOGS & TELEGRAM SIMULATOR (Chat History Persisted - Never deleted on reload)
// -------------------------------------------------------------

let lastLogsSyncTime = 0;
const LOGS_SYNC_INTERVAL_MS = 30000;

async function syncLogsWithFirebase(forceConfig = false) {
  const store = getStore();
  if (!forceConfig && Date.now() - lastLogsSyncTime < LOGS_SYNC_INTERVAL_MS) {
    return { store, fbCount: store.logs.length };
  }
  await getFreshConfig(forceConfig);
  const clearedAtMs = store.config.logsClearedAt ? new Date(store.config.logsClearedAt).getTime() : 0;
  const fbLogs = await getLogsFromFirebase();
  lastLogsSyncTime = Date.now();
  const logMap = new Map<string, any>();

  for (const l of fbLogs) {
    if (!l || !l.id) continue;
    const ts = new Date(l.timestamp || l.createdAt || 0).getTime();
    if (clearedAtMs > 0 && (!ts || ts <= clearedAtMs)) {
      deleteLogFromFirebase(l.id).catch(() => {});
      continue;
    }
    logMap.set(l.id, l);
  }

  for (const l of store.logs) {
    if (!l || !l.id || logMap.has(l.id)) continue;
    const ts = new Date(l.timestamp || 0).getTime();
    if (clearedAtMs > 0 && (!ts || ts <= clearedAtMs)) {
      continue;
    }
    logMap.set(l.id, l);
  }

  store.logs = Array.from(logMap.values()).sort((a, b) => {
    return new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime();
  });
  saveData(store);
  return { store, fbCount: logMap.size };
}

app.get('/api/logs', async (req, res) => {
  const store = getStore();
  const forceSync = req.query.sync === 'true' || req.query.sync === '1';
  try {
    await syncLogsWithFirebase(forceSync);
  } catch (err) {
    console.warn('[Logs API] Could not sync with Firestore:', err);
  }
  res.json({ logs: store.logs, count: store.logs.length, syncedWithFirebase: true });
});

// Manual sync endpoint for Live Query Logs from Firebase Firestore
app.post('/api/logs/sync', async (req, res) => {
  try {
    const { store, fbCount } = await syncLogsWithFirebase(true);
    res.json({ success: true, count: store.logs.length, logs: store.logs, message: `Synced ${fbCount} logs from Firebase Firestore.` });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Delete all activity logs / query history
app.delete('/api/logs', async (req, res) => {
  try {
    const deletedCount = await clearAllLogs();
    res.json({ success: true, count: deletedCount, message: 'All query history deleted successfully.' });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message || 'Failed to delete logs' });
  }
});

// AI Movie Enricher (Uses Gemini 3.8 Flash to quickly fill details for any movie/drama title)
app.post('/api/ai/enrich-movie', async (req, res) => {
  const { title } = req.body;
  if (!title) {
    return res.status(400).json({ error: 'Title is required' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    // Return sensible fallback structure if Gemini API key not present
    return res.json({
      title,
      year: 2024,
      genres: ['Action', 'Drama'],
      languages: ['Hindi (Original)', 'Dual Audio'],
      rating: 8.0,
      synopsis: `An exciting story following the events of ${title}. Filled with dramatic turns, powerful performances, and thrilling sequences.`,
      aliases: [title.toLowerCase(), title.toLowerCase().replace(/[^a-z0-9]/g, '')]
    });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = `You are a film, anime, and drama series metadata specialist.
Given the title "${title}", provide accurate details in valid JSON format only (no markdown, no backticks).
Classify the content type accurately into one of:
- "anime": Japanese anime series or anime movies (e.g., Solo Leveling, Jujutsu Kaisen, Demon Slayer, Naruto)
- "kdrama": South Korean drama series or movies (e.g., Squid Game, Queen of Tears, Crash Landing on You, Goblin)
- "jdrama": Japanese live-action drama series or movies (e.g., Alice in Borderland, First Love, Shogun)
- "cdrama": Chinese drama series or movies (e.g., Hidden Love, The Untamed, Falling Into Your Smile, Love Between Fairy and Devil)
- "series": Western, Indian, or other Web Series (e.g., Mirzapur, Panchayat, Stranger Things)
- "movie": Feature-length movies (Bollywood, Hollywood, South Indian, International)

JSON fields:
{
  "title": "Exact Official Title",
  "aliases": ["common variation 1", "variation 2", "native script title if applicable"],
  "type": "movie" | "series" | "anime" | "kdrama" | "jdrama" | "cdrama",
  "year": 2024,
  "genres": ["Genre1", "Genre2"],
  "languages": ["Hindi Dubbed", "Japanese" or "Korean" or "Chinese" or "English"],
  "rating": 7.8,
  "synopsis": "Accurate 2-3 sentence storyline without spoilers.",
  "qualities": [
    {"label": "480p SD", "size": "450 MB", "url": "https://drive.google.com/file/d/sample"},
    {"label": "720p HD", "size": "1.2 GB", "url": "https://drive.google.com/file/d/sample"},
    {"label": "1080p FHD", "size": "2.6 GB", "url": "https://drive.google.com/file/d/sample"}
  ]
}`;

    const aiRes = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt
    });

    const text = aiRes.text || '{}';
    const jsonStr = text.replace(/```json/g, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(jsonStr);
    res.json(parsed);
  } catch (err: any) {
    console.warn('Gemini enrich error, using fallback:', err.message);
    res.json({
      title,
      year: 2024,
      genres: ['Drama', 'Thriller'],
      languages: ['Hindi'],
      rating: 7.5,
      synopsis: `Details for ${title}.`,
      aliases: [title.toLowerCase()]
    });
  }
});

// -------------------------------------------------------------
// VITE MIDDLEWARE SETUP
// -------------------------------------------------------------

async function startServer() {
  if (!isProductionRuntime) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);

    // 24/7 Cloud Server Keep-Alive Self-Ping Daemon
    // Prevents free cloud hosts (Render, Koyeb, Railway, etc.) from sleeping
    const keepAliveMinutes = 4;
    setInterval(async () => {
      try {
        const publicBase = detectPublicCloudBaseUrl();
        const pingUrl = publicBase
          ? `${publicBase}/api/health`
          : `http://127.0.0.1:${PORT}/api/health`;

        await fetch(pingUrl).catch(() => {});
      } catch (_) {}
    }, keepAliveMinutes * 60 * 1000);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});

const handleGracefulShutdown = async () => {
  try {
    stopPolling();
    saveData(getStore(), true);
    await Promise.race([releaseLeaderLock(), new Promise((r) => setTimeout(r, 1800))]);
  } catch (_) {}
  process.exit(0);
};
process.on('SIGTERM', handleGracefulShutdown);
process.on('SIGINT', handleGracefulShutdown);
