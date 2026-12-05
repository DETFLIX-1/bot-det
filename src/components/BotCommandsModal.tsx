import React, { useState } from 'react';
import {
  Terminal,
  X,
  Check,
  RotateCcw,
  RefreshCw,
  Plus,
  Trash2,
  ExternalLink,
  MessageSquare,
  HelpCircle,
  Flame,
  Calendar,
  Sparkles,
  AlertCircle,
  Eye,
  Send,
  Ban,
  ShieldAlert
} from 'lucide-react';
import { BotConfig, CustomCommand } from '../types';

interface BotCommandsModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: BotConfig;
  onSaveCommands: (updated: Partial<BotConfig>) => Promise<boolean>;
  onSyncWithTelegram?: () => Promise<{ success: boolean; message: string }>;
}

const DEFAULT_WELCOME = `🎬 <b>Welcome to DETFLIX!</b>\n\n🍿 Yahan aapko sabhi latest Movies, Web Series, J, K, C Drama aur Anime ke direct download links milenge.\n\n🔍 <i>Bas kisi bhi movie ya series ka naam likhkar bhejein!</i>\n\n📅 <i>Aap saal ke hisaab se bhi khoj sakte hain: /2026, /2025 ya /years</i>`;

const DEFAULT_HELP = `ℹ️ <b>Movie & J, K, C Drama Bot Help Guide</b>\n\n1. <b>Direct Search:</b> Bas kisi bhi movie, series ya drama ka naam likhkar bhejein (e.g. <code>Pushpa 2</code>, <code>Stranger Things</code>).\n\n2. <b>Year-wise Browse:</b> Saal ke hisaab se sabhi titles dekhne ke liye command bhejein:\n• <code>/start 2026</code> ya <code>/2026</code>\n• <code>/start 2025</code> ya <code>/2025</code>\n• <code>/years</code> - Sabhi available release years list\n\n3. <b>Categories:</b> Catalog se Movies, Web Series, J, K, C Drama aur Anime browse karein.\n\n4. <b>Not Found:</b> Agar koi title na mile, to request admin tak pahunch jati hai ya owner (@movie8u) se contact karein.`;

const DEFAULT_TRENDING = `🔥 <b>Today's Trending Movies & Series:</b>\n\nNeeche aaj ki sabse popular films aur series di gayi hain:`;

const DEFAULT_YEAR_TEMPLATE = `📅 <b>DETFLIX {year} Collection ({count} Titles):</b>\n\nNeeche <b>{year}</b> me release hue sabhi Movies, Web Series, Anime aur Drama diye gaye hain.\n\nDirect download links paane ke liye kisi bhi title par click karein:`;

const DEFAULT_YEARS_LIST = `📅 <b>Browse By Release Year:</b>\n\nNeeche diye gaye kisi bhi saal (Year) par click karein aur us saal ki sabhi Movies, Series, Anime aur Drama ek click me dekhein:`;

const DEFAULT_NOT_FOUND = `owner ke pass milega :- @movie8u\n\nAapki request admin tak bhej di gayi hai. Kripya neeche category chun kar hamare catalog ke titles browse karein:`;

const DEFAULT_BLOCKED = `🚫 <b>Aapka account block kar diya gaya hai!</b>\n\n<b>Unblock premium</b>\n10rs - 1.month\n20rs - 2.month\n50rs - 6.month\n100rs - 1.year-1month free\n\n🔓 <b>Unblock karwane ke liye owner se contact karein:</b>\n👤 <b>Owner:</b> @movie8u\n👤 <b>Owner / Admin:</b> @DETFLIX_Tv`;

export const BotCommandsModal: React.FC<BotCommandsModalProps> = ({
  isOpen,
  onClose,
  config,
  onSaveCommands,
  onSyncWithTelegram
}) => {
  const [activeTab, setActiveTab] = useState<'start' | 'years' | 'help' | 'trending' | 'blocked' | 'custom'>('start');

  // Form states
  const [welcomeMessage, setWelcomeMessage] = useState(config.welcomeMessage || DEFAULT_WELCOME);
  const [channelUrl, setChannelUrl] = useState(config.channelUrl || 'https://t.me/movie8u');
  const [helpMessage, setHelpMessage] = useState(config.helpMessage || DEFAULT_HELP);
  const [trendingMessage, setTrendingMessage] = useState(config.trendingMessage || DEFAULT_TRENDING);
  const [yearMessageTemplate, setYearMessageTemplate] = useState(config.yearMessageTemplate || DEFAULT_YEAR_TEMPLATE);
  const [yearsListMessage, setYearsListMessage] = useState(config.yearsListMessage || DEFAULT_YEARS_LIST);
  const [notFoundMessage, setNotFoundMessage] = useState(config.notFoundMessage || DEFAULT_NOT_FOUND);
  const [blockedMessage, setBlockedMessage] = useState(config.blockedMessage || DEFAULT_BLOCKED);
  const [customCommands, setCustomCommands] = useState<CustomCommand[]>(config.customCommands || []);

  // New Custom Command Form
  const [newCmdName, setNewCmdName] = useState('');
  const [newCmdDesc, setNewCmdDesc] = useState('');
  const [newCmdResp, setNewCmdResp] = useState('');

  // Status flags
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  if (!isOpen) return null;

  const handleAddCustomCommand = () => {
    const cleanCmd = newCmdName.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();
    if (!cleanCmd) {
      setStatusFeedback({ type: 'error', text: 'Command name cannot be empty (letters and numbers only).' });
      return;
    }
    if (!newCmdResp.trim()) {
      setStatusFeedback({ type: 'error', text: 'Command reply response cannot be empty.' });
      return;
    }

    const newCmd: CustomCommand = {
      id: `cmd-${Date.now()}`,
      command: cleanCmd,
      description: newCmdDesc.trim() || `Command /${cleanCmd}`,
      response: newCmdResp.trim()
    };

    setCustomCommands((prev) => [...prev.filter((c) => c.command !== cleanCmd), newCmd]);
    setNewCmdName('');
    setNewCmdDesc('');
    setNewCmdResp('');
    setStatusFeedback({ type: 'success', text: `Command /${cleanCmd} added! Click "Save Changes" to apply.` });
  };

  const handleRemoveCustomCommand = (cmdId: string) => {
    setCustomCommands((prev) => prev.filter((c) => c.id !== cmdId));
  };

  const handleSave = async () => {
    setIsSaving(true);
    setStatusFeedback(null);
    try {
      const success = await onSaveCommands({
        welcomeMessage,
        channelUrl,
        helpMessage,
        trendingMessage,
        yearMessageTemplate,
        yearsListMessage,
        notFoundMessage,
        blockedMessage,
        customCommands
      });

      if (success) {
        setStatusFeedback({ type: 'success', text: 'All commands and messages saved successfully!' });
      } else {
        setStatusFeedback({ type: 'error', text: 'Failed to save commands. Please try again.' });
      }
    } catch (err: any) {
      setStatusFeedback({ type: 'error', text: err.message || 'Error saving commands.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSyncTelegram = async () => {
    if (!onSyncWithTelegram) return;
    setIsSyncing(true);
    setStatusFeedback(null);
    try {
      const res = await onSyncWithTelegram();
      if (res.success) {
        setStatusFeedback({ type: 'success', text: res.message || 'Commands successfully registered with Telegram (/ menu)!' });
      } else {
        setStatusFeedback({ type: 'error', text: res.message || 'Failed to sync commands with Telegram.' });
      }
    } catch (err: any) {
      setStatusFeedback({ type: 'error', text: err.message || 'Error syncing commands with Telegram.' });
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-4xl rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] overflow-hidden my-auto">
        
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center shadow-xs">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                Telegram Bot Commands & /start Editor
              </h2>
              <p className="text-xs text-slate-500">
                Configure /start greeting, /2026 year browse, /help, /trending, and custom bot commands
              </p>
            </div>
          </div>
          <button
            id="close-commands-modal-btn"
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Toast Banner */}
        {statusFeedback && (
          <div
            className={`px-4 py-2.5 text-xs font-semibold flex items-center justify-between border-b ${
              statusFeedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {statusFeedback.type === 'success' ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600" />
              )}
              <span>{statusFeedback.text}</span>
            </div>
            <button
              onClick={() => setStatusFeedback(null)}
              className="text-[11px] underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Command Tabs */}
        <div className="flex border-b border-slate-200 px-4 pt-2 bg-slate-50/50 overflow-x-auto scrollbar-none gap-1">
          {[
            { id: 'start', label: '/start (Welcome)', icon: MessageSquare },
            { id: 'years', label: '/2026 & All Years', icon: Calendar },
            { id: 'help', label: '/help Guide', icon: HelpCircle },
            { id: 'trending', label: '/trending', icon: Flame },
            { id: 'blocked', label: '🚫 Block Notice', icon: Ban },
            { id: 'custom', label: `Custom Commands (${customCommands.length})`, icon: Sparkles }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`cmd-tab-${tab.id}`}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-2 py-2.5 px-3.5 text-xs font-bold rounded-t-xl transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-sky-600 text-sky-700 bg-white shadow-2xs'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-sky-600' : 'text-slate-400'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Body */}
        <div className="flex-1 p-5 overflow-y-auto space-y-5 bg-white">
          
          {/* TAB 1: /start (Welcome) */}
          {activeTab === 'start' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="font-mono bg-sky-100 text-sky-800 px-2 py-0.5 rounded-md text-xs font-bold">/start</span>
                    <span>Welcome Greeting & Buttons</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Yeh message naye users ko tab bhejte hain jab wo Telegram bot par /start press karte hain.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWelcomeMessage(DEFAULT_WELCOME)}
                  className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 self-start sm:self-auto cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Default</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Editor */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Welcome Message Text (HTML formatting allowed)
                    </label>
                    <textarea
                      id="edit-welcome-message-input"
                      rows={8}
                      value={welcomeMessage}
                      onChange={(e) => setWelcomeMessage(e.target.value)}
                      placeholder="Welcome message text..."
                      className="w-full text-xs font-mono p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent bg-slate-50/50"
                    />
                    <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400">
                      <span>Supported HTML:</span>
                      <code className="bg-slate-100 px-1 py-0.5 rounded text-slate-600">&lt;b&gt;bold&lt;/b&gt;</code>
                      <code className="bg-slate-100 px-1 py-0.5 rounded text-slate-600">&lt;i&gt;italic&lt;/i&gt;</code>
                      <code className="bg-slate-100 px-1 py-0.5 rounded text-slate-600">&lt;code&gt;code&lt;/code&gt;</code>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      📢 Official Channel URL (Optional Button)
                    </label>
                    <input
                      type="url"
                      value={channelUrl}
                      onChange={(e) => setChannelUrl(e.target.value)}
                      placeholder="https://t.me/movie8u"
                      className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>

                {/* Live Preview */}
                <div className="bg-slate-100/70 p-3.5 rounded-2xl border border-slate-200 flex flex-col">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 mb-2">
                    <Eye className="w-3.5 h-3.5 text-sky-600" />
                    <span>Telegram Subscriber Live Preview:</span>
                  </div>

                  {/* Telegram Message Bubble Mockup */}
                  <div className="bg-white p-3.5 rounded-2xl rounded-tl-sm border border-slate-200/80 shadow-xs space-y-3 max-w-sm">
                    <div
                      className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap"
                      dangerouslySetInnerHTML={{
                        __html: welcomeMessage
                          .replace(/<b>/g, '<strong>')
                          .replace(/<\/b>/g, '</strong>')
                          .replace(/<i>/g, '<em>')
                          .replace(/<\/i>/g, '</em>')
                          .replace(/<code>/g, '<code class="bg-slate-100 text-sky-700 px-1 py-0.5 rounded font-mono text-[11px]">')
                          .replace(/<\/code>/g, '</code>')
                      }}
                    />

                    {/* Inline Keyboard Preview */}
                    <div className="space-y-1.5 pt-1 border-t border-slate-100">
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="bg-sky-50 text-sky-700 font-bold text-[11px] py-1.5 px-2 rounded-lg text-center border border-sky-200">
                          🎬 Movies
                        </div>
                        <div className="bg-sky-50 text-sky-700 font-bold text-[11px] py-1.5 px-2 rounded-lg text-center border border-sky-200">
                          📺 Web Series
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="bg-purple-50 text-purple-700 font-bold text-[11px] py-1.5 px-2 rounded-lg text-center border border-purple-200">
                          ⛩️ Anime
                        </div>
                        <div className="bg-rose-50 text-rose-700 font-bold text-[11px] py-1.5 px-2 rounded-lg text-center border border-rose-200">
                          🇰🇷 K-Drama
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="bg-emerald-50 text-emerald-700 font-bold text-[11px] py-1.5 px-2 rounded-lg text-center border border-emerald-200">
                          🇯🇵 J-Drama
                        </div>
                        <div className="bg-amber-50 text-amber-700 font-bold text-[11px] py-1.5 px-2 rounded-lg text-center border border-amber-200">
                          🇨🇳 C-Drama
                        </div>
                      </div>
                      <div className="bg-indigo-50 text-indigo-700 font-bold text-[11px] py-1.5 px-2 rounded-lg text-center border border-indigo-200">
                        🎭 All J, K, C Dramas
                      </div>
                      <div className="bg-amber-50 text-amber-800 font-bold text-[11px] py-1.5 px-2 rounded-lg text-center border border-amber-200 flex items-center justify-center gap-1">
                        <Calendar className="w-3 h-3 text-amber-600" />
                        <span>📅 Browse By Year (2026, 2025...)</span>
                      </div>
                      {channelUrl && (
                        <div className="bg-slate-50 text-slate-700 font-semibold text-[11px] py-1.5 px-2 rounded-lg text-center border border-slate-200 flex items-center justify-center gap-1">
                          <ExternalLink className="w-3 h-3 text-slate-400" />
                          <span>📢 Official Channel</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-2">
                    💡 Users can also run <code className="text-slate-600 font-mono">/start 2026</code> to directly get all 2026 titles!
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Year Commands */}
          {activeTab === 'years' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="font-mono bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md text-xs font-bold">/2026</span>
                    <span className="font-mono bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md text-xs font-bold">/years</span>
                    <span>Release Year Commands</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Users jab <code className="font-mono">/2026</code>, <code className="font-mono">/start 2026</code>, ya <code className="font-mono">/years</code> bhejte hain to bot sabhi movies, anime aur series ke interactive buttons bhejta hai.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setYearMessageTemplate(DEFAULT_YEAR_TEMPLATE);
                    setYearsListMessage(DEFAULT_YEARS_LIST);
                  }}
                  className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 self-start sm:self-auto cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Defaults</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    Specific Year Header Template (use {'{year}'} and {'{count}'})
                  </label>
                  <textarea
                    rows={6}
                    value={yearMessageTemplate}
                    onChange={(e) => setYearMessageTemplate(e.target.value)}
                    className="w-full text-xs font-mono p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 bg-slate-50/50"
                  />
                  <p className="text-[11px] text-slate-400">
                    Applies to <code className="font-mono text-slate-600">/2026</code>, <code className="font-mono text-slate-600">/2025</code>, and all years dynamically.
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    /years Menu Message (All Available Years List)
                  </label>
                  <textarea
                    rows={6}
                    value={yearsListMessage}
                    onChange={(e) => setYearsListMessage(e.target.value)}
                    className="w-full text-xs font-mono p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 bg-slate-50/50"
                  />
                  <p className="text-[11px] text-slate-400">
                    Applies when user runs <code className="font-mono text-slate-600">/years</code> or clicks "Browse By Year".
                  </p>
                </div>
              </div>

              {/* Year Commands Info Box */}
              <div className="bg-sky-50/70 p-3.5 rounded-xl border border-sky-200">
                <div className="text-xs font-bold text-sky-900 mb-1 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-sky-600" />
                  <span>Supported Year Command Variations:</span>
                </div>
                <div className="flex flex-wrap gap-2 text-xs font-mono text-sky-800">
                  <span className="bg-white px-2 py-0.5 rounded border border-sky-200">/start 2026</span>
                  <span className="bg-white px-2 py-0.5 rounded border border-sky-200">/2026</span>
                  <span className="bg-white px-2 py-0.5 rounded border border-sky-200">/year 2026</span>
                  <span className="bg-white px-2 py-0.5 rounded border border-sky-200">2026</span>
                  <span className="bg-white px-2 py-0.5 rounded border border-sky-200">/start 2025</span>
                  <span className="bg-white px-2 py-0.5 rounded border border-sky-200">/2025</span>
                  <span className="bg-white px-2 py-0.5 rounded border border-sky-200">/years</span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: /help */}
          {activeTab === 'help' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="font-mono bg-violet-100 text-violet-800 px-2 py-0.5 rounded-md text-xs font-bold">/help</span>
                    <span>Help Guide & Instructions</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Telegram subscribers jab <code className="font-mono">/help</code> type karte hain to ye guidance message bheja jata hai.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHelpMessage(DEFAULT_HELP)}
                  className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 self-start sm:self-auto cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Default</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  /help Message Text (HTML Supported)
                </label>
                <textarea
                  rows={8}
                  value={helpMessage}
                  onChange={(e) => setHelpMessage(e.target.value)}
                  className="w-full text-xs font-mono p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 bg-slate-50/50"
                />
              </div>
            </div>
          )}

          {/* TAB 4: /trending */}
          {activeTab === 'trending' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="font-mono bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md text-xs font-bold">/trending</span>
                    <span>Trending List Intro</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    <code className="font-mono">/trending</code> command bhejne par top trending movies ke buttons ke saath ye intro text dikhta hai.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTrendingMessage(DEFAULT_TRENDING)}
                  className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 self-start sm:self-auto cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Default</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Trending Message Header Text
                </label>
                <textarea
                  rows={5}
                  value={trendingMessage}
                  onChange={(e) => setTrendingMessage(e.target.value)}
                  className="w-full text-xs font-mono p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 bg-slate-50/50"
                />
              </div>
            </div>
          )}

          {/* TAB 5: Block Notice & Owner Contact Reply */}
          {activeTab === 'blocked' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="font-mono bg-rose-100 text-rose-800 px-2 py-0.5 rounded-md text-xs font-bold">🚫 Block Notice</span>
                    <span>Blocked Chat Auto-Reply Message</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Jab aap kisi chat ya user ko block karte hain, to unke kisi bhi message ya search par bot ye notice message bhejta hai.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBlockedMessage(DEFAULT_BLOCKED)}
                  className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 self-start sm:self-auto cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Default</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Blocked User Notification Text (HTML Supported)
                </label>
                <textarea
                  rows={6}
                  value={blockedMessage}
                  onChange={(e) => setBlockedMessage(e.target.value)}
                  className="w-full text-xs font-mono p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-rose-500 bg-slate-50/50"
                />
              </div>

              {/* Contact Button Info */}
              <div className="bg-rose-50/80 p-3.5 rounded-xl border border-rose-200 text-xs text-rose-950 space-y-1.5">
                <div className="font-bold flex items-center gap-1.5 text-rose-900">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>Automatic Owner Unblock Buttons Attached:</span>
                </div>
                <p className="text-[11px] text-rose-800 leading-relaxed">
                  Is message ke saath Telegram bot 2 direct unblock contact buttons automatic jodta hai:
                </p>
                <div className="flex flex-wrap gap-2 pt-1 font-mono text-[11px]">
                  <span className="bg-white px-2.5 py-1 rounded-lg border border-rose-200 text-rose-900 font-bold shadow-2xs">
                    👤 Contact Owner (@movie8u)
                  </span>
                  <span className="bg-white px-2.5 py-1 rounded-lg border border-rose-200 text-rose-900 font-bold shadow-2xs">
                    👤 Contact Admin (@DETFLIX_Tv)
                  </span>
                </div>
              </div>
            </div>
          )}


          {/* TAB 6: Custom Commands */}
          {activeTab === 'custom' && (
            <div className="space-y-5">
              <div className="pb-2 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-sky-600" />
                  <span>Custom Bot Commands</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Aap naye custom commands bana sakte hain (jaise <code className="font-mono">/rules</code>, <code className="font-mono">/contact</code>, <code className="font-mono">/group</code>, <code className="font-mono">/donate</code>) jinka custom reply bot turant bhejega.
                </p>
              </div>

              {/* Add Custom Command Form */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5 text-sky-600" />
                  <span>Create New Custom Command:</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Command Name (without /)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">/</span>
                      <input
                        type="text"
                        value={newCmdName}
                        onChange={(e) => setNewCmdName(e.target.value)}
                        placeholder="rules"
                        className="w-full text-xs pl-6 p-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Short Description (appears in Telegram menu)
                    </label>
                    <input
                      type="text"
                      value={newCmdDesc}
                      onChange={(e) => setNewCmdDesc(e.target.value)}
                      placeholder="Community rules & guidelines"
                      className="w-full text-xs p-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Bot Response Text (HTML Allowed)
                  </label>
                  <textarea
                    rows={3}
                    value={newCmdResp}
                    onChange={(e) => setNewCmdResp(e.target.value)}
                    placeholder="Message sent when user types /rules..."
                    className="w-full text-xs p-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none font-mono"
                  />
                </div>

                <button
                  id="add-custom-cmd-btn"
                  type="button"
                  onClick={handleAddCustomCommand}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl bg-sky-600 hover:bg-sky-700 text-white transition-all cursor-pointer shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Command</span>
                </button>
              </div>

              {/* List of Custom Commands */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-700">Active Custom Commands ({customCommands.length}):</h4>
                {customCommands.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    No custom commands added yet. Use the form above to add custom commands.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {customCommands.map((cmd) => (
                      <div
                        key={cmd.id}
                        className="p-3 bg-white rounded-xl border border-slate-200 flex items-start justify-between gap-3 shadow-2xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-sky-800 bg-sky-50 px-2 py-0.5 rounded border border-sky-200">
                              /{cmd.command}
                            </span>
                            <span className="text-xs font-semibold text-slate-700">
                              {cmd.description}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 whitespace-pre-wrap font-mono bg-slate-50 p-2 rounded-lg border border-slate-100">
                            {cmd.response}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomCommand(cmd.id)}
                          className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          title="Delete command"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row items-center justify-between gap-3">
          {/* Sync Button */}
          <button
            id="sync-telegram-commands-btn"
            type="button"
            disabled={isSyncing || !config.token}
            onClick={handleSyncTelegram}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-amber-500 hover:bg-amber-600 text-white transition-all cursor-pointer disabled:opacity-50 shadow-xs"
            title="Register all commands in Telegram menu (setMyCommands)"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing with Telegram...' : '🔄 Sync Commands to Telegram'}</span>
          </button>

          {/* Right Action Group */}
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              id="save-commands-btn"
              type="button"
              disabled={isSaving}
              onClick={handleSave}
              className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
            >
              <Check className="w-4 h-4" />
              <span>{isSaving ? 'Saving Changes...' : 'Save All Changes'}</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
