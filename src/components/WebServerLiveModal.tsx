import React, { useState, useEffect } from 'react';
import {
  X,
  Globe,
  Server,
  Cloud,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Zap,
  Power,
  ExternalLink,
  Laptop,
  Check,
  Copy,
  Terminal,
  ShieldCheck,
  Radio,
  Send
} from 'lucide-react';
import { BotConfig } from '../types';

interface WebServerLiveModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: BotConfig | null;
  onRefreshStatus?: () => void;
}

export const WebServerLiveModal: React.FC<WebServerLiveModalProps> = ({
  isOpen,
  onClose,
  config,
  onRefreshStatus
}) => {
  const [webhookStatus, setWebhookStatus] = useState<{
    configured: boolean;
    isWebhookEnabled: boolean;
    webhookUrl: string;
    detectedUrl: string;
    telegramInfo: {
      url: string;
      hasCustomCertificate: boolean;
      pendingUpdateCount: number;
      lastErrorDate?: number;
      lastErrorMessage?: string;
    } | null;
    isPolling: boolean;
    isLiveOnWeb: boolean;
    isHostedCloud?: boolean;
    isPreviewBlocked?: boolean;
  } | null>(null);

  const [customUrl, setCustomUrl] = useState('');
  const [isActivating, setIsActivating] = useState(false);
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [activeTab, setActiveTab] = useState<'status' | 'guide'>('status');

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/bot/webhook/status');
      if (res.ok) {
        const data = await res.json();
        setWebhookStatus(data);
        if (data.webhookUrl) {
          setCustomUrl(data.webhookUrl);
        } else if (data.isHostedCloud && data.detectedUrl) {
          setCustomUrl(data.detectedUrl);
        } else {
          setCustomUrl('');
        }
      }
    } catch (err: any) {
      console.error('Failed to fetch webhook status:', err);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchStatus();
      setFeedback(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isLive = Boolean(webhookStatus?.isLiveOnWeb && webhookStatus?.telegramInfo?.url);

  const handleActivateWebhook = async () => {
    setIsActivating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/webhook/enable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: customUrl.trim() || undefined
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.isDevFallback || data.isPreviewBlocked) {
          setFeedback({
            type: 'warning',
            text: data.message || 'AI Studio preview login-protected hai. Laptop off hone par 24/7 chalane ke liye Render/Railway par deploy karein aur uski public URL yahan daalein.'
          });
          setActiveTab('guide');
        } else {
          setFeedback({
            type: 'success',
            text: '🎉 24/7 Webhook Live ho gaya! Ab laptop band karne par bhi bot Telegram par reply karega.'
          });
        }
        await fetchStatus();
        if (onRefreshStatus) onRefreshStatus();
      } else {
        setFeedback({
          type: 'error',
          text: data.error || 'Failed to activate webhook on Telegram'
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.message || 'Network error occurred while enabling webhook'
      });
    } finally {
      setIsActivating(false);
    }
  };

  const handleDeactivateWebhook = async () => {
    setIsDeactivating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/webhook/disable', {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          text: 'Webhook disabled. Switched back to active polling loop.'
        });
        await fetchStatus();
        if (onRefreshStatus) onRefreshStatus();
      } else {
        setFeedback({
          type: 'error',
          text: data.error || 'Failed to disable webhook'
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.message || 'Error disabling webhook'
      });
    } finally {
      setIsDeactivating(false);
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  return (
    <div
      id="web-server-live-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-2xl w-full flex flex-col shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shadow-inner">
              <Cloud className="w-6 h-6 text-indigo-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white leading-tight">
                  24/7 Web Server Live (Laptop Off Mode)
                </h2>
                {isLive ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                    24/7 Live Webhook
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    Local Polling Active
                  </span>
                )}
              </div>
              <p className="text-xs text-indigo-200/80 mt-0.5">
                Laptop band ya shutdown hone par bhi Telegram bot cloud server par 24/7 chalta rahega
              </p>
            </div>
          </div>

          <button
            id="close-web-server-modal-btn"
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-6 pt-2">
          <button
            type="button"
            onClick={() => setActiveTab('status')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 cursor-pointer transition-all flex items-center gap-1.5 ${
              activeTab === 'status'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Server Webhook Status</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('guide')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 cursor-pointer transition-all flex items-center gap-1.5 ${
              activeTab === 'guide'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span>24/7 Free Hosting (Render / Railway)</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {feedback && (
            <div
              className={`p-3 rounded-2xl text-xs flex items-center gap-2 border animate-in fade-in duration-150 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  : feedback.type === 'warning'
                  ? 'bg-amber-50 text-amber-900 border-amber-200'
                  : 'bg-rose-50 text-rose-900 border-rose-200'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className={`w-4 h-4 shrink-0 ${feedback.type === 'warning' ? 'text-amber-600' : 'text-rose-600'}`} />
              )}
              <span className="font-semibold">{feedback.text}</span>
            </div>
          )}

          {activeTab === 'status' && (
            <div className="space-y-4">
              {/* Primary Status Card */}
              <div className={`p-4 rounded-2xl border ${
                isLive
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-amber-50/70 border-amber-200'
              }`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 ${
                      isLive ? 'bg-emerald-600' : 'bg-amber-600'
                    }`}>
                      {isLive ? <Globe className="w-5 h-5" /> : <Laptop className="w-5 h-5" />}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {isLive
                          ? '✅ Bot Cloud Server Par 24/7 Live Hai (Laptop Off Safe)!'
                          : webhookStatus?.isPreviewBlocked
                          ? '⚠️ AI Studio Preview Laptop Off Hone Par Sleep Ho Jata Hai'
                          : '⚠️ Bot Abhi Polling Mode Me Hai (24/7 Webhook Chalu Karein)'}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {isLive
                          ? 'Telegram Webhook public server par active hai. Laptop band ya shutdown hone par bhi bot Telegram par 24/7 reply karega!'
                          : webhookStatus?.isPreviewBlocked
                          ? 'AI Studio ka dev/preview server tabhi tak chalta hai jab tak browser/laptop chalu hai. Laptop off hone ke baad bhi 24/7 reply ke liye is project ko Render / Railway (Free) par deploy karein — wahan deploy hote hi webhook apne aap activate ho jayega!'
                          : 'Agar aap laptop band karenge to polling band ho jayegi. 24/7 live karne ke liye neeche webhook button dabayein.'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={fetchStatus}
                    className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-white/80 cursor-pointer transition-colors"
                    title="Refresh status from Telegram"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>

                {isLive && webhookStatus?.telegramInfo && (
                  <div className="mt-3 pt-3 border-t border-emerald-200/80 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500 block">Telegram Connection:</span>
                      <span className="font-bold text-emerald-800">Connected & Verified</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Pending Queue:</span>
                      <span className="font-bold text-slate-800">{webhookStatus.telegramInfo.pendingUpdateCount} updates</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Laptop Off Safe:</span>
                      <span className="font-bold text-emerald-700">✅ 100% Active</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Webhook URL Config */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <label htmlFor="webhook-url-input" className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Public Server Webhook URL</span>
                  </label>
                  <span className="text-[10px] text-slate-500">Must be public HTTPS</span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    id="webhook-url-input"
                    type="url"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="https://.../api/telegram/webhook"
                    className="flex-1 px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy(customUrl)}
                    className="p-2 text-slate-600 hover:text-slate-900 bg-white rounded-xl border border-slate-300 cursor-pointer shadow-2xs"
                    title="Copy Webhook URL"
                  >
                    {copiedUrl ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>

                <div className="flex items-center gap-2 flex-wrap pt-1">
                  <button
                    type="button"
                    id="enable-247-webhook-btn"
                    onClick={handleActivateWebhook}
                    disabled={isActivating || !customUrl.trim()}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-xs cursor-pointer transition-all disabled:opacity-50"
                  >
                    {isActivating ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Activating Webhook...</span>
                      </>
                    ) : (
                      <>
                        <Zap className="w-3.5 h-3.5 text-amber-300" />
                        <span>{isLive ? 'Update Webhook URL' : 'Make Server Live (Laptop Off)'}</span>
                      </>
                    )}
                  </button>

                  {isLive && (
                    <button
                      type="button"
                      id="disable-webhook-btn"
                      onClick={handleDeactivateWebhook}
                      disabled={isDeactivating}
                      className="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 border border-slate-200 cursor-pointer transition-all"
                    >
                      <Power className="w-3.5 h-3.5 text-slate-400" />
                      <span>Switch to Local Polling</span>
                    </button>
                  )}
                </div>
              </div>

              {/* How it works explanation */}
              <div className="p-4 rounded-2xl bg-indigo-50/50 border border-indigo-100 text-xs space-y-2">
                <h4 className="font-bold text-indigo-950 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  <span>Yeh Kaise Kaam Karta Hai? (How it works)</span>
                </h4>
                <ul className="space-y-1.5 text-indigo-900/90 text-[11px] leading-relaxed list-disc list-inside">
                  <li>
                    <b>Webhook Mode:</b> Telegram ke official servers sidhe aapke web server par real-time HTTPS request bhejte hain.
                  </li>
                  <li>
                    <b>Laptop Off Safe:</b> Server web par live hone se aapka laptop chalna zaroori nahi hai. Bot bina kisi laptop ke 24 ghante chalega.
                  </li>
                  <li>
                    <b>Firebase Synced:</b> Sabhi Movies, Series, Subscribers aur Download links Firebase Firestore me store hain, isliye data hamesha surakshit rehta hai.
                  </li>
                </ul>
              </div>
            </div>
          )}

          {activeTab === 'guide' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 text-xs">
                <h3 className="font-bold text-sky-950 text-sm mb-1">
                  🚀 Permanent 24/7 Free Cloud Hosting (Render / Railway)
                </h3>
                <p className="text-sky-800 text-[11px] leading-relaxed">
                  Agar aap bot ko mahino tak 100% uninterrupted 24/7 chalana chahte hain, to aap is project ko <b>Render.com</b> ya <b>Railway.app</b> par 2 minute me free deploy kar sakte hain:
                </p>
              </div>

              <div className="space-y-3">
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-xs text-slate-900">Step 1: Render.com (100% Free Hosting)</span>
                    <a
                      href="https://render.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-bold text-indigo-600 hover:underline flex items-center gap-1"
                    >
                      <span>Open Render</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    1. Render.com par sign in karein aur <b>New +</b> &gt; <b>Web Service</b> chunein.<br />
                    2. Build Command: <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-[10px]">npm install && npm run build</code><br />
                    3. Start Command: <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-[10px]">npm start</code><br />
                    4. Environment Variable me <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-[10px]">TELEGRAM_BOT_TOKEN</code> daal dein.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-xs text-slate-900">Step 2: Pre-configured Files Ready!</span>
                    <span className="text-[10px] font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">Pre-created</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Hamne aapke project me <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-[10px]">render.yaml</code>, <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-[10px]">Procfile</code> aur <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-[10px]">Dockerfile</code> add kar di hain. Render aur Railway isko automatically detect kar lenge!
                  </p>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-xs text-slate-900">Step 3: Automatic 24/7 Webhook Activation</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Render ya Railway par deploy hote hi server automatically <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-[10px]">/api/telegram/webhook</code> ko Telegram se connect kar leta hai (aur aap Status tab me apni Render URL daal kar manual verify bhi kar sakte hain). Uske baad laptop band hone par bhi bot 24/7 online rahega!
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-slate-500 text-[11px]">
            <Cloud className="w-3.5 h-3.5 text-indigo-500" />
            <span>Database: Firebase Firestore Synced</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 font-bold text-slate-700 hover:text-slate-900 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
