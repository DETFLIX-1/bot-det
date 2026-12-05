import React, { useState, useEffect } from 'react';
import { X, Key, CheckCircle, AlertTriangle, Play, Pause, ExternalLink, Sparkles, HelpCircle, ShieldCheck, RefreshCw, Send, Radio, MessageSquareText, Bot } from 'lucide-react';
import { BotConfig } from '../types';

interface BotConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: BotConfig | null;
  onSaveToken: (token: string) => Promise<boolean>;
  onTogglePolling: (active: boolean) => Promise<void>;
  onSaveSettings: (settings: { welcomeMessage: string; notFoundMessage: string; autoNotifyOnNewContent: boolean; aiChatEnabled?: boolean; geminiApiKey?: string }) => Promise<void>;
  onOpenEditStart?: () => void;
}

export const BotConfigModal: React.FC<BotConfigModalProps> = ({
  isOpen,
  onClose,
  config,
  onSaveToken,
  onTogglePolling,
  onSaveSettings,
  onOpenEditStart
}) => {
  const [tokenInput, setTokenInput] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [notFoundMessage, setNotFoundMessage] = useState('');
  const [autoNotify, setAutoNotify] = useState(true);
  const [aiChatEnabled, setAiChatEnabled] = useState(true);
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  // Diagnostics & Webhook state
  const [webhookInfo, setWebhookInfo] = useState<{ url: string; hasConflict: boolean; pendingUpdates: number } | null>(null);
  const [isCheckingWebhook, setIsCheckingWebhook] = useState(false);
  const [isClearingWebhook, setIsClearingWebhook] = useState(false);
  const [webhookStatusMsg, setWebhookStatusMsg] = useState<string | null>(null);

  // Direct test message state
  const [testChatId, setTestChatId] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  const checkWebhookStatus = async () => {
    setIsCheckingWebhook(true);
    try {
      const res = await fetch('/api/bot/webhook-status');
      if (res.ok) {
        const data = await res.json();
        setWebhookInfo({
          url: data.webhookUrl || '',
          hasConflict: Boolean(data.hasConflict),
          pendingUpdates: data.pendingUpdates || 0
        });
      }
    } catch (err) {
      console.error('Error checking webhook status:', err);
    } finally {
      setIsCheckingWebhook(false);
    }
  };

  const handleClearWebhook = async () => {
    setIsClearingWebhook(true);
    setWebhookStatusMsg(null);
    try {
      const res = await fetch('/api/bot/clear-webhook', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        setWebhookStatusMsg('✅ Conflicting webhook cleared! Polling loop has resumed.');
        await checkWebhookStatus();
        await onTogglePolling(true);
      } else {
        setWebhookStatusMsg(`❌ Failed to clear webhook: ${data.error || 'Unknown error'}`);
      }
    } catch (err: any) {
      setWebhookStatusMsg(`❌ Request error: ${err.message}`);
    } finally {
      setIsClearingWebhook(false);
    }
  };

  const handleSendTestMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testChatId.trim()) return;
    setIsSendingTest(true);
    setTestResult(null);

    try {
      const res = await fetch('/api/bot/test-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: testChatId.trim() })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setTestResult({
          success: true,
          message: 'Message delivered successfully to Telegram! Check your Telegram chat.'
        });
      } else {
        setTestResult({
          success: false,
          message: data.error || 'Failed to send message. Make sure the user has started the bot (/start).'
        });
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        message: err.message || 'Network error when contacting Telegram API.'
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  useEffect(() => {
    if (config) {
      setTokenInput(config.token || '');
      setWelcomeMessage(config.welcomeMessage || '');
      setNotFoundMessage(config.notFoundMessage || '');
      setAutoNotify(config.autoNotifyOnNewContent ?? true);
      setAiChatEnabled(config.aiChatEnabled !== false);
      setGeminiApiKey(config.geminiApiKey || '');
    }
    if (isOpen) {
      checkWebhookStatus();
    }
  }, [config, isOpen]);

  if (!isOpen) return null;

  const handleVerifyToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setTokenError(null);
    setSuccessMessage(null);
    setIsVerifying(true);

    try {
      const ok = await onSaveToken(tokenInput);
      if (ok) {
        setSuccessMessage('Telegram Bot successfully connected & verified!');
        await checkWebhookStatus();
        setTimeout(() => setSuccessMessage(null), 4000);
      } else {
        setTokenError('Invalid Telegram Bot Token or connection failed.');
      }
    } catch (err: any) {
      setTokenError(err.message || 'Verification failed. Please check token.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSaveGeneralSettings = async () => {
    setIsSavingSettings(true);
    try {
      await onSaveSettings({
        welcomeMessage,
        notFoundMessage,
        autoNotifyOnNewContent: autoNotify,
        aiChatEnabled: aiChatEnabled,
        geminiApiKey: geminiApiKey.trim()
      });
      setSuccessMessage('Settings updated successfully!');
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSavingSettings(false);
    }
  };

  const isConnected = Boolean(config?.botInfo);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
              <Key className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Telegram Bot Token & Diagnostics
              </h2>
              <p className="text-xs text-slate-500">
                Configure your Telegram bot token, auto-reply rules & diagnose connection issues
              </p>
            </div>
          </div>
          <button
            id="close-config-modal-btn"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Status Banner */}
          {isConnected ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
              <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-emerald-950">
                    Bot Active: @{config?.botInfo?.username}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                    Verified
                  </span>
                </div>
                <p className="text-xs text-emerald-800 mt-1">
                  Name: <b>{config?.botInfo?.firstName}</b> • ID: {config?.botInfo?.id}
                </p>

                {/* Polling Controller */}
                <div className="mt-3 pt-3 border-t border-emerald-200/60 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-emerald-900">
                      Auto-Responding (Polling):
                    </span>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                      config?.isPolling ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-900'
                    }`}>
                      {config?.isPolling ? '24/7 ALL-TIME LIVE' : 'STOPPED'}
                    </span>
                  </div>

                  <button
                    id="toggle-polling-btn"
                    onClick={() => onTogglePolling(!config?.isPolling)}
                    className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                      config?.isPolling
                        ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                    }`}
                  >
                    {config?.isPolling ? (
                      <>
                        <Pause className="w-3.5 h-3.5" /> Pause Auto-Reply
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" /> Resume 24/7 Live
                      </>
                    )}
                  </button>
                </div>
                <div className="mt-2 text-[11px] text-emerald-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>24/7 Always-Live Watchdog: Bot automatic background reconnect & persistent polling active.</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <h3 className="text-sm font-bold text-amber-950">
                  Bot Token Not Connected
                </h3>
                <p className="text-xs text-amber-800 mt-1">
                  Users ko automatically movie links bhejne aur notifications send karne ke liye niche apna Telegram Bot Token add karein.
                </p>
              </div>
            </div>
          )}

          {/* Webhook & Polling Diagnostics Card */}
          {isConnected && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-sky-600" />
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Connection Health & Webhook Diagnostics
                  </h4>
                </div>
                <button
                  onClick={checkWebhookStatus}
                  disabled={isCheckingWebhook}
                  className="text-xs text-slate-500 hover:text-sky-600 flex items-center gap-1 cursor-pointer"
                  title="Check webhook status"
                >
                  <RefreshCw className={`w-3 h-3 ${isCheckingWebhook ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              {webhookInfo ? (
                webhookInfo.hasConflict ? (
                  <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs space-y-2 text-amber-900">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">⚠️ Conflicting Webhook Detected!</p>
                        <p className="mt-0.5 text-amber-800 break-all font-mono text-[11px]">
                          URL: {webhookInfo.url}
                        </p>
                        <p className="mt-1 text-amber-800">
                          Telegram restricts polling when an external webhook is registered (e.g. from an old service). Click below to clear it so your bot can receive messages immediately.
                        </p>
                      </div>
                    </div>
                    <button
                      id="clear-webhook-btn"
                      onClick={handleClearWebhook}
                      disabled={isClearingWebhook}
                      className="w-full py-1.5 px-3 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      {isClearingWebhook ? (
                        <>
                          <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                          Clearing webhook...
                        </>
                      ) : (
                        '1-Click Fix: Clear Webhook & Enable Auto-Reply'
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50/80 p-2.5 rounded-lg border border-emerald-200">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      <b>Polling channel clear:</b> No conflicting webhook detected. Bot is receiving Telegram messages directly in real-time.
                    </span>
                  </div>
                )
              ) : (
                <div className="text-xs text-slate-500">Checking Telegram connection status...</div>
              )}

              {webhookStatusMsg && (
                <p className="text-xs font-medium text-slate-700">{webhookStatusMsg}</p>
              )}
            </div>
          )}

          {/* Token Form */}
          <form onSubmit={handleVerifyToken} className="space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="telegram-bot-token-input" className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Telegram Bot Token
              </label>
              <button
                type="button"
                onClick={() => setShowGuide(!showGuide)}
                className="text-xs text-sky-600 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                {showGuide ? 'Hide Instructions' : 'How to get token? (टोकन कैसे प्राप्त करें)'}
              </button>
            </div>

            {/* Guide Collapse */}
            {showGuide && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-2">
                <p className="font-bold text-slate-900">
                  3 Simple Steps to get your free Telegram Bot Token:
                </p>
                <ol className="list-decimal pl-4 space-y-1.5 leading-relaxed">
                  <li>
                    Open Telegram and search for <b>@BotFather</b> (official verified bot) or click{' '}
                    <a
                      href="https://t.me/BotFather"
                      target="_blank"
                      rel="noreferrer"
                      className="text-sky-600 font-bold underline inline-flex items-center gap-0.5"
                    >
                      t.me/BotFather <ExternalLink className="w-3 h-3 inline" />
                    </a>
                  </li>
                  <li>
                    Send <code>/newbot</code> and follow prompt: enter your bot name (e.g. <i>My Movie Download Bot</i>) and a username ending in <code>bot</code> (e.g. <i>filmy_hub_bot</i>).
                  </li>
                  <li>
                    BotFather will reply with your <b>HTTP API Token</b> (e.g. <code>1234567890:ABCdef...</code>). Copy that token and paste it in the box below!
                  </li>
                </ol>
              </div>
            )}

            <div className="flex gap-2">
              <input
                id="telegram-bot-token-input"
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste token: 123456789:AAHk..."
                className="flex-1 px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent font-mono"
              />
              <button
                id="verify-token-btn"
                type="submit"
                disabled={isVerifying}
                className="px-5 py-2.5 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl transition-colors shadow-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {isVerifying ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                    Verifying...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    Save & Verify
                  </>
                )}
              </button>
            </div>

            {tokenError && (
              <p className="text-xs text-rose-600 font-medium flex items-center gap-1 mt-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                {tokenError}
              </p>
            )}
            {successMessage && (
              <p className="text-xs text-emerald-600 font-medium flex items-center gap-1 mt-1">
                <CheckCircle className="w-3.5 h-3.5" />
                {successMessage}
              </p>
            )}
          </form>

          {/* Test Message to Live User */}
          {isConnected && (
            <div className="border-t border-slate-200 pt-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Test Live Message Delivery (चेक करें कि बॉट रिप्लाई कर रहा है)
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                Apne Telegram account par test message bhejne ke liye apna Telegram Chat ID daalein. (Bot ko pehle <code>/start</code> bheja hona chahiye).
              </p>

              <form onSubmit={handleSendTestMessage} className="flex gap-2">
                <input
                  id="test-chat-id-input"
                  type="text"
                  value={testChatId}
                  onChange={(e) => setTestChatId(e.target.value)}
                  placeholder="Enter Chat ID (e.g. 849201948 or from Subscribers tab)"
                  className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                />
                <button
                  type="submit"
                  disabled={isSendingTest || !testChatId.trim()}
                  className="px-4 py-2 text-xs font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {isSendingTest ? (
                    <>
                      <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                      Sending...
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      Send Test
                    </>
                  )}
                </button>
              </form>

              {testResult && (
                <div className={`p-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                  testResult.success ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}>
                  {testResult.success ? (
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}
            </div>
          )}

          {/* Automated Behavior Settings */}
          <div className="border-t border-slate-200 pt-5 space-y-4">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Automatic Notification & Response Rules
            </h3>

            {/* Auto-broadcast on new movie toggle */}
            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-50 transition-colors cursor-pointer">
              <input
                id="auto-notify-new-movie-toggle"
                type="checkbox"
                checked={autoNotify}
                onChange={(e) => setAutoNotify(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-sky-600 focus:ring-sky-500 cursor-pointer"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  Auto-Notify on New Movie/Drama Added
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Jab bhi aap naye movie ya drama series add karenge, bot sabhi active subscribers ko automatically instant notification bhej dega.
                </p>
              </div>
            </label>

            {/* AI Baat Cheet / AI Chat Assistant Toggle (Auto button ke neeche) */}
            <label className="flex items-start gap-3 p-3 rounded-xl border border-purple-200 bg-purple-50/40 hover:bg-purple-50/70 transition-colors cursor-pointer">
              <input
                id="ai-chat-toggle"
                type="checkbox"
                checked={aiChatEnabled}
                onChange={(e) => setAiChatEnabled(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-purple-600 focus:ring-purple-500 cursor-pointer"
              />
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5 text-purple-600" />
                    🤖 AI Baat Cheet (Gemini AI Chat Assistant)
                  </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${aiChatEnabled ? 'bg-purple-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                    {aiChatEnabled ? 'AI ON (Baat karega)' : 'AI OFF (Silent)'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Jab ON hoga to bot users ke messages aur sawalon ka AI se friendly Hindi/English me jawab dega. OFF karne par AI bilkul baat nahi karega.
                </p>

                {aiChatEnabled && (
                  <div className="mt-2.5 pt-2 border-t border-purple-200/60" onClick={(e) => e.stopPropagation()}>
                    <label htmlFor="gemini-key-input" className="block text-[11px] font-semibold text-purple-900 mb-1">
                      Gemini API Key (Optional):
                    </label>
                    <input
                      id="gemini-key-input"
                      type="password"
                      placeholder="AI Studio Gemini API Key (e.g. AIzaSy...)"
                      value={geminiApiKey}
                      onChange={(e) => setGeminiApiKey(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-purple-200 bg-white focus:ring-1 focus:ring-purple-500 focus:outline-none"
                    />
                    <p className="text-[10px] text-purple-700/80 mt-1">
                      Agar aapke paas Google AI Studio key hai to yahan daalein. Bina key ke bhi bot ka smart AI engine active rahega.
                    </p>
                  </div>
                )}
              </div>
            </label>

            {/* Welcome Message Customizer */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="welcome-message-input" className="block text-xs font-bold text-slate-700">
                  Welcome Message (/start response)
                </label>
                {onOpenEditStart && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenEditStart();
                    }}
                    className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <MessageSquareText className="w-3 h-3" />
                    Open Visual /start Editor
                  </button>
                )}
              </div>
              <textarea
                id="welcome-message-input"
                rows={3}
                value={welcomeMessage}
                onChange={(e) => setWelcomeMessage(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none"
                placeholder="Namaste! Movie ka naam likhkar bhejein..."
              />
            </div>

            <div className="flex justify-end pt-2">
              <button
                id="save-settings-btn"
                type="button"
                onClick={handleSaveGeneralSettings}
                disabled={isSavingSettings}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              >
                {isSavingSettings ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
