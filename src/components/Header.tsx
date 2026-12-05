import React from 'react';
import { Bot, Bell, Plus, Settings, WifiOff, RefreshCw, Terminal, Cloud } from 'lucide-react';
import { BotConfig, BotStats } from '../types';

interface HeaderProps {
  config: BotConfig | null;
  stats: BotStats | null;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onOpenConfig: () => void;
  onOpenAddMovie: () => void;
  onOpenBroadcast: () => void;
  onOpenEditStart?: () => void;
  onOpenServerLive?: () => void;
  onRefresh: () => void;
  isLoading: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  config,
  stats,
  activeTab,
  setActiveTab,
  onOpenConfig,
  onOpenAddMovie,
  onOpenBroadcast,
  onOpenEditStart,
  onOpenServerLive,
  onRefresh,
  isLoading
}) => {
  const isConnected = Boolean(config?.botInfo);
  const isPolling = Boolean(config?.isPolling || config?.isRemoteLeaderActive);
  const isWebhook = Boolean(config?.isWebhookEnabled && config?.webhookUrl);
  const isLive = isConnected && (isPolling || isWebhook);

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-13 sm:h-14 gap-2 sm:gap-3">
          {/* Logo & Brand */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Bot className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <h1 className="text-xs sm:text-sm md:text-base font-bold text-slate-900 tracking-tight leading-tight">
                  <span className="inline sm:hidden">DETFLIX Bot</span>
                  <span className="hidden sm:inline">Telegram Movie & Drama Bot</span>
                </h1>
                {isConnected && (
                  <span className="flex sm:hidden h-2 w-2 relative" title="Bot Online">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                )}
              </div>
              <p className="text-[9px] sm:text-[11px] text-slate-500 hidden sm:block">
                DETFLIX Official Telegram Catalog & Storage Bot Hub
              </p>
            </div>
          </div>

          {/* Center Bot Status Pill (Desktop only) */}
          <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200 text-[11px] shrink-0">
            {isConnected ? (
              <>
                <span className="flex h-1.5 w-1.5 relative">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                </span>
                <span className="font-semibold text-slate-800">
                  @{config?.botInfo?.username}
                </span>
                <span className="text-slate-400">•</span>
                <span className={isWebhook ? "text-emerald-700 font-semibold" : isLive ? "text-amber-700 font-semibold" : "text-slate-500 font-medium"}>
                  {isWebhook ? "24/7 Cloud Live" : isLive ? "Preview Live" : "Paused"}
                </span>
              </>
            ) : (
              <>
                <WifiOff className="w-3 h-3 text-slate-400" />
                <span className="text-slate-600">Bot Token Not Connected</span>
                <button
                  id="connect-token-btn-header"
                  onClick={onOpenConfig}
                  className="text-sky-600 font-semibold hover:underline ml-0.5 cursor-pointer"
                >
                  Connect
                </button>
              </>
            )}
          </div>

          {/* Mini Action Buttons */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Refresh Button (Mini) */}
            <button
              id="refresh-data-btn"
              onClick={onRefresh}
              disabled={isLoading}
              title="Refresh status and stats"
              className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer w-7 h-7 min-w-[28px] min-h-[28px] flex items-center justify-center border border-slate-200 sm:border-transparent"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-sky-600' : ''}`} />
            </button>


            {/* Broadcast Button (Mini) */}
            <button
              id="send-broadcast-btn"
              onClick={onOpenBroadcast}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-lg bg-amber-500 hover:bg-amber-600 text-white transition-colors shadow-2xs cursor-pointer h-7"
              title="Send notification broadcast to all subscribers"
            >
              <Bell className="w-3 h-3" />
              <span className="hidden sm:inline">Broadcast</span>
            </button>

            {/* Add Title Button (Mini) */}
            <button
              id="add-movie-btn"
              onClick={onOpenAddMovie}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-lg bg-sky-600 hover:bg-sky-700 text-white transition-colors shadow-2xs cursor-pointer h-7"
              title="Add new movie or series"
            >
              <Plus className="w-3 h-3" />
              <span>Add</span>
            </button>

            {/* 24/7 Live Web Server Button */}
            {onOpenServerLive && (
              <button
                id="header-open-server-live-btn"
                onClick={onOpenServerLive}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 transition-colors border border-indigo-200 cursor-pointer h-7"
                title="24/7 Web Server Live (Laptop Off Mode)"
              >
                <Cloud className="w-3.5 h-3.5 text-indigo-600" />
                <span className="hidden sm:inline">24/7 Live</span>
              </button>
            )}

            {/* Settings Button (Mini) */}
            <button
              id="open-bot-settings-btn"
              onClick={onOpenConfig}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer border border-slate-200 w-7 h-7 min-w-[28px] min-h-[28px] flex items-center justify-center"
              title="Bot Token & Settings"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs - Full Mobile Touch Scrollable with Smooth Momentum */}
        <nav className="flex items-center space-x-1 sm:space-x-3 border-t border-slate-100 py-1.5 overflow-x-auto scrollbar-none -mx-3 sm:mx-0 px-3 sm:px-0">
          {[
            { id: 'catalog', label: '🎬 Movies, Anime & Drama', count: stats?.totalMovies },
            { id: 'broadcast', label: '📢 Broadcasts', count: stats?.totalBroadcasts },
            { id: 'subscribers', label: '💬 Chat & Subscribers', count: stats?.totalSubscribers },
            { id: 'logs', label: '📜 History', count: stats?.totalRequests },
            { id: 'commands', label: '⚡ Edit /start & Commands', count: undefined }
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`tab-${tab.id}`}
                onClick={() => {
                  if (tab.id === 'commands') {
                    if (onOpenEditStart) onOpenEditStart();
                  } else {
                    setActiveTab(tab.id);
                  }
                }}
                className={`flex items-center gap-1.5 sm:gap-2 py-1.5 px-2.5 sm:px-3 text-xs font-semibold rounded-xl transition-all whitespace-nowrap cursor-pointer shrink-0 min-h-[34px] ${
                  tab.id === 'commands'
                    ? 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white font-bold hover:from-sky-600 hover:to-indigo-700 shadow-2xs'
                    : active
                    ? 'bg-sky-50 text-sky-700 border-b-2 border-sky-600 font-bold shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`text-[10px] sm:text-xs px-1.5 py-0.2 rounded-full ${
                      active ? 'bg-sky-200 text-sky-900 font-bold' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
