import React, { useState, useEffect } from 'react';
import { X, MessageSquare, Sparkles, Send, CheckCircle, AlertTriangle, Eye, ArrowRight, ExternalLink } from 'lucide-react';
import { BotConfig } from '../types';

interface EditStartMessageDialogProps {
  isOpen: boolean;
  onClose: () => void;
  config: BotConfig | null;
  onSaveSettings: (settings: {
    welcomeMessage: string;
    notFoundMessage: string;
    autoNotifyOnNewContent: boolean;
    aiChatEnabled?: boolean;
    channelUrl?: string;
  }) => Promise<void>;
  onTestInSimulator?: () => void;
}

export const EditStartMessageDialog: React.FC<EditStartMessageDialogProps> = ({
  isOpen,
  onClose,
  config,
  onSaveSettings,
  onTestInSimulator
}) => {
  const [welcomeText, setWelcomeText] = useState('');
  const [channelUrl, setChannelUrl] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [sendTestChatId, setSendTestChatId] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  useEffect(() => {
    if (config) {
      setWelcomeText(
        config.welcomeMessage ||
        '🎬 <b>Welcome to DETFLIX!</b>\n\n🍿 Yahan aapko sabhi latest Movies, Web Series, Drama aur Anime ke direct download links milenge.\n\n🔍 <i>Bas kisi bhi movie ya series ka naam likhkar bhejein!</i>'
      );
      setChannelUrl(config.channelUrl || '');
    }
  }, [config, isOpen]);

  if (!isOpen) return null;

  const insertTag = (tagOpen: string, tagClose: string) => {
    const textarea = document.getElementById('start-welcome-textarea') as HTMLTextAreaElement | null;
    if (!textarea) {
      setWelcomeText((prev) => prev + `${tagOpen}text${tagClose}`);
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const current = welcomeText;
    const selected = current.substring(start, end) || 'text';
    const updated = current.substring(0, start) + `${tagOpen}${selected}${tagClose}` + current.substring(end);
    setWelcomeText(updated);
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + tagOpen.length, start + tagOpen.length + selected.length);
    }, 50);
  };

  const insertEmoji = (emoji: string) => {
    setWelcomeText((prev) => prev + emoji);
  };

  const applyTemplate = (type: 'hindi' | 'fast' | 'channel') => {
    if (type === 'hindi') {
      setWelcomeText(
        '🎬 <b>Welcome to DETFLIX!</b>\n\n🍿 Yahan aapko sabhi latest Bollywood, South, Hollywood movies, Series aur J, K, C Dramas milenge.\n\n🔍 <i>Seedha kisi bhi movie ya web series ka naam likhkar bhejein!</i>'
      );
    } else if (type === 'fast') {
      setWelcomeText(
        '⚡ <b>Welcome to DETFLIX Direct Download!</b>\n\n📥 Direct high-speed download links (480p SD, 720p HD, 1080p FHD, 4K).\n\n👉 <i>Type any movie name to get instant download files.</i>'
      );
    } else if (type === 'channel') {
      setWelcomeText(
        '👋 <b>Welcome to DETFLIX Official Hub!</b>\n\n📢 Naye releases aur fast updates ke liye hamara official channel zaroor join karein.\n\n🔍 <i>Film ka naam search karein aur direct files payein!</i>'
      );
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSavedSuccess(false);
    try {
      await onSaveSettings({
        welcomeMessage: welcomeText.trim(),
        notFoundMessage: config?.notFoundMessage || 'owner ke pass milega :- @movie8u\n\nAapki request admin tak bhej di gayi hai.',
        autoNotifyOnNewContent: config?.autoNotifyOnNewContent ?? true,
        aiChatEnabled: config?.aiChatEnabled ?? true,
        channelUrl: channelUrl.trim()
      });
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3500);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendLiveTest = async () => {
    if (!sendTestChatId.trim()) return;
    setIsSendingTest(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/bot/test-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: sendTestChatId.trim(),
          message: welcomeText
        })
      });
      const data = await res.json();
      if (data.success) {
        setTestResult({
          success: true,
          message: '✅ Telegram par /start test message bhej diya gaya!'
        });
      } else {
        setTestResult({
          success: false,
          message: `⚠️ Error: ${data.error || 'Nahi bhej sake'}`
        });
      }
    } catch (err: any) {
      setTestResult({ success: false, message: err.message });
    } finally {
      setIsSendingTest(false);
    }
  };

  // Convert HTML markup to simple React nodes for preview
  const renderFormattedPreview = (html: string) => {
    return (
      <div
        className="text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-wrap break-words space-y-1"
        dangerouslySetInnerHTML={{
          __html: html
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/&lt;b&gt;/g, '<b>')
            .replace(/&lt;\/b&gt;/g, '</b>')
            .replace(/&lt;i&gt;/g, '<i>')
            .replace(/&lt;\/i&gt;/g, '</i>')
            .replace(/&lt;code&gt;/g, '<code class="bg-sky-100 text-sky-900 px-1 py-0.5 rounded font-mono text-[11px]">')
            .replace(/&lt;\/code&gt;/g, '</code>')
            .replace(/\n/g, '<br/>')
        }}
      />
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200 flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                Edit /start Welcome Message
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                  Telegram Greeting
                </span>
              </h2>
              <p className="text-xs text-slate-500">
                Telegram me bot ko <code>/start</code> bhejne par aane wala message aur buttons customize karein
              </p>
            </div>
          </div>
          <button
            id="close-edit-start-dialog"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body: Two columns on medium screens */}
        <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Editor & Controls */}
          <div className="lg:col-span-7 space-y-4">
            {/* Quick Preset Templates */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                Quick Message Templates (1-Click Fill)
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => applyTemplate('hindi')}
                  className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-left transition-colors cursor-pointer"
                >
                  🇮🇳 Hindi / Hinglish
                </button>
                <button
                  type="button"
                  onClick={() => applyTemplate('fast')}
                  className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-left transition-colors cursor-pointer"
                >
                  ⚡ Fast Download
                </button>
                <button
                  type="button"
                  onClick={() => applyTemplate('channel')}
                  className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-left transition-colors cursor-pointer"
                >
                  📢 Channel Growth
                </button>
              </div>
            </div>

            {/* Formatting Toolbar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="start-welcome-textarea" className="text-xs font-bold text-slate-700">
                  Welcome Text Message (/start Response)
                </label>
                <span className="text-[11px] text-slate-400 font-mono">
                  {welcomeText.length} characters
                </span>
              </div>

              {/* Formatting Helper Buttons */}
              <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-lg bg-slate-100 border border-slate-200">
                <span className="text-[11px] font-bold text-slate-500 px-1">Tags:</span>
                <button
                  type="button"
                  onClick={() => insertTag('<b>', '</b>')}
                  className="px-2 py-0.5 text-xs font-bold rounded bg-white hover:bg-slate-200 text-slate-800 shadow-2xs cursor-pointer border border-slate-200"
                  title="Bold Text"
                >
                  <b>B</b>
                </button>
                <button
                  type="button"
                  onClick={() => insertTag('<i>', '</i>')}
                  className="px-2 py-0.5 text-xs italic rounded bg-white hover:bg-slate-200 text-slate-800 shadow-2xs cursor-pointer border border-slate-200"
                  title="Italic Text"
                >
                  <i>I</i>
                </button>
                <button
                  type="button"
                  onClick={() => insertTag('<code>', '</code>')}
                  className="px-2 py-0.5 text-xs font-mono rounded bg-white hover:bg-slate-200 text-slate-800 shadow-2xs cursor-pointer border border-slate-200"
                  title="Code / Monospace Text"
                >
                  {'</>'}
                </button>

                <div className="h-4 w-px bg-slate-300 mx-1"></div>
                <span className="text-[11px] font-bold text-slate-500 px-1">Emojis:</span>
                {['🎬', '🍿', '🔥', '📺', '📥', '⚡', '✨', '👋', '🔍', '👇'].map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => insertEmoji(emoji)}
                    className="px-1.5 py-0.5 text-xs rounded hover:bg-white cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              <textarea
                id="start-welcome-textarea"
                rows={7}
                value={welcomeText}
                onChange={(e) => setWelcomeText(e.target.value)}
                placeholder="Namaste! Movie ka naam likhkar bhejein..."
                className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent font-sans leading-relaxed"
              />
            </div>

            {/* Optional Official Channel Link for /start Button */}
            <div className="space-y-1">
              <label htmlFor="start-channel-url-input" className="block text-xs font-bold text-slate-700">
                📢 Official Telegram Channel Link (Shown under /start)
              </label>
              <input
                id="start-channel-url-input"
                type="text"
                value={channelUrl}
                onChange={(e) => setChannelUrl(e.target.value)}
                placeholder="https://t.me/your_official_channel"
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-emerald-500 font-mono"
              />
              <p className="text-[11px] text-slate-400">
                Agar aap link daalte hain to Telegram bot &apos;/start&apos; message ke neeche &quot;📢 Official Channel&quot; ka button automatically add kar dega.
              </p>
            </div>

            {/* Quick Live Test on Telegram */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Send className="w-3.5 h-3.5 text-sky-600" />
                Send Live Test /start to My Phone (Live Telegram)
              </span>
              <div className="flex gap-2">
                <input
                  id="test-start-chat-id"
                  type="text"
                  value={sendTestChatId}
                  onChange={(e) => setSendTestChatId(e.target.value)}
                  placeholder="Enter your Chat ID (e.g. 8270379920)"
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 font-mono"
                />
                <button
                  type="button"
                  onClick={handleSendLiveTest}
                  disabled={isSendingTest || !sendTestChatId.trim()}
                  className="px-3 py-1.5 text-xs font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-lg transition-colors flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                >
                  {isSendingTest ? 'Sending...' : 'Send Live'}
                </button>
              </div>
              {testResult && (
                <p className={`text-xs font-medium ${testResult.success ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {testResult.message}
                </p>
              )}
            </div>
          </div>

          {/* Right Column: Live Telegram Phone Mockup Preview */}
          <div className="lg:col-span-5 flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
                <Eye className="w-3.5 h-3.5 text-sky-600" />
                Live Telegram User Preview
              </span>
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                Real-time
              </span>
            </div>

            {/* Phone Screen Container */}
            <div className="flex-1 bg-gradient-to-b from-[#87A8C2] to-[#65879F] p-3 sm:p-4 rounded-2xl shadow-inner flex flex-col justify-between border border-slate-300 min-h-[360px]">
              {/* Top Chat Bar */}
              <div className="bg-[#517DA2] text-white px-3 py-2 rounded-xl shadow-xs flex items-center gap-2 mb-3">
                <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center font-bold text-xs">
                  🎬
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold truncate">
                    {config?.botInfo?.firstName || 'Movie & Drama Bot'}
                  </p>
                  <p className="text-[10px] text-sky-200">bot</p>
                </div>
              </div>

              {/* Chat Message Bubble */}
              <div className="space-y-2 flex-1">
                {/* User /start command */}
                <div className="flex justify-end">
                  <div className="bg-[#EFFDDE] text-slate-900 text-xs px-3 py-1.5 rounded-2xl rounded-tr-xs shadow-xs font-mono max-w-[80%]">
                    /start
                  </div>
                </div>

                {/* Bot Greeting Bubble */}
                <div className="flex justify-start">
                  <div className="bg-white text-slate-900 p-3.5 rounded-2xl rounded-tl-xs shadow-md max-w-[95%] space-y-2.5">
                    {renderFormattedPreview(welcomeText)}

                    {/* Telegram Inline Category Keyboard Buttons */}
                    <div className="pt-2 border-t border-slate-100 space-y-1">
                      <div className="grid grid-cols-2 gap-1">
                        <div className="px-2 py-1 bg-sky-50 text-sky-800 text-[10px] font-bold rounded-lg border border-sky-200 text-center">
                          🎬 Movies
                        </div>
                        <div className="px-2 py-1 bg-sky-50 text-sky-800 text-[10px] font-bold rounded-lg border border-sky-200 text-center">
                          📺 Web Series
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <div className="px-2 py-1 bg-purple-50 text-purple-800 text-[10px] font-bold rounded-lg border border-purple-200 text-center">
                          ⛩️ Anime
                        </div>
                        <div className="px-2 py-1 bg-rose-50 text-rose-800 text-[10px] font-bold rounded-lg border border-rose-200 text-center">
                          🇰🇷 K-Drama
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <div className="px-2 py-1 bg-emerald-50 text-emerald-800 text-[10px] font-bold rounded-lg border border-emerald-200 text-center">
                          🇯🇵 J-Drama
                        </div>
                        <div className="px-2 py-1 bg-amber-50 text-amber-800 text-[10px] font-bold rounded-lg border border-amber-200 text-center">
                          🇨🇳 C-Drama
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <div className="px-2 py-1 bg-indigo-50 text-indigo-800 text-[10px] font-bold rounded-lg border border-indigo-200 text-center">
                          🎭 All Dramas
                        </div>
                        <div className="px-2 py-1 bg-slate-100 text-slate-800 text-[10px] font-bold rounded-lg border border-slate-200 text-center">
                          📅 By Year
                        </div>
                      </div>

                      {channelUrl.trim() && (
                        <div className="pt-0.5">
                          <button
                            type="button"
                            className="w-full px-2 py-1 bg-amber-50 text-amber-800 text-[11px] font-bold rounded-lg border border-amber-200 hover:bg-amber-100 text-center transition-colors flex items-center justify-center gap-1"
                          >
                            <span>📢 Official Channel</span>
                            <ExternalLink className="w-3 h-3 text-amber-600" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="text-[10px] text-slate-400 text-right">
                      just now ✓✓
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom preview note */}
              <div className="text-center text-[11px] text-white/80 mt-3">
                Telegram Subscribers will receive this exact message
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 rounded-b-2xl flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            {savedSuccess ? (
              <span className="flex items-center gap-1 text-emerald-600 font-bold animate-fade-in">
                <CheckCircle className="w-4 h-4" />
                /start Message saved & updated in Telegram Bot!
              </span>
            ) : (
              <span className="text-slate-500">
                Bot instantly updates without needing restart
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {onTestInSimulator && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onTestInSimulator();
                }}
                className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
              >
                🧪 Test in Simulator
              </button>
            )}

            <button
              id="save-start-message-btn"
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="flex-1 sm:flex-none px-6 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors shadow-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                  Saving...
                </>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4" />
                  Save /start Message
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
