import React from 'react';
import { Film, Users, Bell, Download, Bot, CheckCircle, AlertTriangle, ArrowRight } from 'lucide-react';
import { BotStats, BotConfig } from '../types';

interface StatsOverviewProps {
  stats: BotStats | null;
  config: BotConfig | null;
  onOpenConfig: () => void;
  onOpenBroadcast: () => void;
  onOpenAddMovie: () => void;
  onOpenServerLive?: () => void;
}

export const StatsOverview: React.FC<StatsOverviewProps> = ({
  stats,
  config,
  onOpenConfig,
  onOpenBroadcast,
  onOpenAddMovie,
  onOpenServerLive
}) => {
  const isConnected = Boolean(config?.botInfo);

  return (
    <div className="space-y-4">
      {/* Bot Connection Banner if not connected */}
      {!isConnected && (
        <div className="bg-gradient-to-r from-sky-600 to-indigo-700 rounded-2xl p-5 text-white shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-xl bg-white/10 backdrop-blur-md shrink-0">
              <Bot className="w-6 h-6 text-sky-200" />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">
                Connect your Telegram Bot Token
              </h2>
              <p className="text-xs text-sky-100 mt-1 max-w-xl leading-relaxed">
                Add your bot token from @BotFather to enable automatic user responses, instant movie download delivery, and one-click notification broadcasts.
              </p>
            </div>
          </div>

          <button
            id="banner-connect-token-btn"
            onClick={onOpenConfig}
            className="px-4 py-2 text-xs font-bold bg-white text-sky-900 hover:bg-sky-50 rounded-xl transition-all shadow-xs shrink-0 flex items-center gap-1.5 cursor-pointer"
          >
            <span>Enter Bot Token</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4 Primary Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Catalog Titles
            </span>
            <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
              <Film className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-black text-slate-900 tracking-tight">
              {stats?.totalMovies ?? 0}
            </span>
            <button
              id="quick-add-movie-stat"
              onClick={onOpenAddMovie}
              className="text-[11px] font-semibold text-sky-600 hover:underline cursor-pointer"
            >
              + Add Title
            </button>
          </div>
          <p className="text-[11px] text-slate-400 mt-1 truncate">
            🎬 Movies • ⛩️ Anime • 🇰🇷 K • 🇯🇵 J • 🇨🇳 C Drama
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Subscribers
            </span>
            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-black text-slate-900 tracking-tight">
              {stats?.totalSubscribers ?? 0}
            </span>
            <span className="text-[11px] text-emerald-600 font-semibold">Active</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Ready to receive broadcasts</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Download Queries
            </span>
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <Download className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-black text-slate-900 tracking-tight">
              {stats?.totalRequests ?? 0}
            </span>
            <span className="text-[11px] text-emerald-600 font-semibold">Auto-replied</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Links delivered to users</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Broadcasts
            </span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <Bell className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-black text-slate-900 tracking-tight">
              {stats?.totalBroadcasts ?? 0}
            </span>
            <button
              id="quick-broadcast-stat"
              onClick={onOpenBroadcast}
              className="text-[11px] font-semibold text-amber-600 hover:underline cursor-pointer"
            >
              + Send New
            </button>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Automated & manual alerts</p>
        </div>
      </div>
    </div>
  );
};
