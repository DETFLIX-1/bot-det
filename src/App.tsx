import React, { useState, useEffect, useCallback, useRef } from 'react';
import { AlertTriangle, Key } from 'lucide-react';
import { Header } from './components/Header';
import { StatsOverview } from './components/StatsOverview';
import { MovieCatalog } from './components/MovieCatalog';
import { AddMovieDialog } from './components/AddMovieDialog';
import { BotConfigModal } from './components/BotConfigModal';
import { BroadcastHub } from './components/BroadcastHub';
import { SubscribersList } from './components/SubscribersList';
import { ActivityLogs } from './components/ActivityLogs';
import { BotCommandsModal } from './components/BotCommandsModal';
import { EditStartMessageDialog } from './components/EditStartMessageDialog';
import { WebServerLiveModal } from './components/WebServerLiveModal';
import { BotConfig, BotStats, MovieItem, BotSubscriber, BroadcastNotification, BotLogItem } from './types';
import { tickWebsiteInSheet, mapMovieTypeToSheetCategory } from './utils/googleSheetSync';

export default function App() {
  const [activeTab, setActiveTab] = useState<string>('catalog');
  const [config, setConfig] = useState<BotConfig | null>(null);
  const [stats, setStats] = useState<BotStats | null>(null);
  const [movies, setMovies] = useState<MovieItem[]>([]);
  const [subscribers, setSubscribers] = useState<BotSubscriber[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastNotification[]>([]);
  const [logs, setLogs] = useState<BotLogItem[]>([]);

  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [isAddMovieOpen, setIsAddMovieOpen] = useState(false);
  const [isEditStartOpen, setIsEditStartOpen] = useState(false);
  const [isServerLiveOpen, setIsServerLiveOpen] = useState(false);
  const [editingMovie, setEditingMovie] = useState<MovieItem | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const isClearingLogsRef = useRef(false);

  // Fetch all bot status and data
  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [statusRes, moviesRes, subsRes, bcRes, logsRes] = await Promise.all([
        fetch('/api/bot/status'),
        fetch('/api/movies'),
        fetch('/api/subscribers'),
        fetch('/api/broadcasts'),
        fetch('/api/logs')
      ]);

      if (statusRes.ok) {
        const sData = await statusRes.json();
        setConfig(sData.config);
        setStats(sData.stats);
      }

      if (moviesRes.ok) {
        const mData = await moviesRes.json();
        const raw = mData.movies || [];
        const sorted = [...raw].sort((a: MovieItem, b: MovieItem) => {
          const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          if (timeA !== timeB) return timeB - timeA;
          const numA = Number((a.id || '').replace(/\D/g, '')) || 0;
          const numB = Number((b.id || '').replace(/\D/g, '')) || 0;
          return numB - numA;
        });
        setMovies(sorted);
      }

      if (subsRes.ok) {
        const subData = await subsRes.json();
        setSubscribers(subData.subscribers || []);
      }

      if (bcRes.ok) {
        const bcData = await bcRes.json();
        setBroadcasts(bcData.broadcasts || []);
      }

      if (logsRes.ok) {
        const lData = await logsRes.json();
        setLogs(lData.logs || []);
      }
    } catch (err) {
      console.error('Error fetching application data:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();

    // Auto-refresh when tab gains focus (e.g. switching between dev and publish tabs)
    const handleFocus = () => {
      fetchData();
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [fetchData]);

  // Periodic polling for status, movies, and logs every 10s
  useEffect(() => {
    const interval = setInterval(() => {
      fetch('/api/bot/status')
        .then((r) => r.json())
        .then((d) => {
          if (d.config) setConfig(d.config);
          if (d.stats) setStats(d.stats);
        })
        .catch(() => {});

      fetch('/api/movies')
        .then((r) => r.json())
        .then((mData) => {
          if (mData && Array.isArray(mData.movies)) {
            const raw = mData.movies || [];
            const sorted = [...raw].sort((a: MovieItem, b: MovieItem) => {
              const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
              const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
              if (timeA !== timeB) return timeB - timeA;
              const numA = Number((a.id || '').replace(/\D/g, '')) || 0;
              const numB = Number((b.id || '').replace(/\D/g, '')) || 0;
              return numB - numA;
            });
            setMovies(sorted);
          }
        })
        .catch(() => {});

      if (!isClearingLogsRef.current) {
        fetch('/api/logs')
          .then((r) => r.json())
          .then((d) => {
            if (!isClearingLogsRef.current && d.logs) setLogs(d.logs);
          })
          .catch(() => {});
      }

      fetch('/api/subscribers')
        .then((r) => r.json())
        .then((d) => {
          if (d && Array.isArray(d.subscribers)) {
            setSubscribers(d.subscribers);
          }
        })
        .catch(() => {});
    }, 10000);

    return () => clearInterval(interval);
  }, []);

  // Save Bot Token
  const handleSaveToken = async (token: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/bot/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token })
      });
      const data = await res.json();
      if (data.success) {
        await fetchData();
        return true;
      }
      throw new Error(data.error || 'Invalid Bot Token. Make sure token is valid in @BotFather.');
    } catch (err: any) {
      console.error(err);
      throw err;
    }
  };

  // Toggle Polling
  const handleTogglePolling = async (active: boolean) => {
    try {
      const res = await fetch('/api/bot/polling', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active })
      });
      const data = await res.json();
      if (data.success) {
        await fetchData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Save General Settings
  const handleSaveSettings = async (settings: {
    welcomeMessage: string;
    notFoundMessage: string;
    autoNotifyOnNewContent: boolean;
  }) => {
    try {
      const res = await fetch('/api/bot/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings)
      });
      const data = await res.json();
      if (data.success) {
        await fetchData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Save Bot Commands & Greetings
  const handleSaveCommands = async (updated: Partial<BotConfig>): Promise<boolean> => {
    try {
      const res = await fetch('/api/bot/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated)
      });
      const data = await res.json();
      if (data.success) {
        await fetchData();
        return true;
      }
      return false;
    } catch (err) {
      console.error('Failed to save commands:', err);
      return false;
    }
  };

  // Sync Bot Commands with Telegram API (setMyCommands)
  const handleSyncTelegramCommands = async (): Promise<{ success: boolean; message: string }> => {
    try {
      const res = await fetch('/api/bot/sync-commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      await fetchData();
      return data;
    } catch (err: any) {
      console.error('Failed to sync commands with Telegram:', err);
      return { success: false, message: err.message || 'Network error occurred' };
    }
  };

  // Add or Edit Movie
  const handleSaveMovie = async (movieData: Partial<MovieItem>) => {
    try {
      let savedTitle = movieData.title?.trim() || '';
      let savedType = movieData.type;

      if (editingMovie) {
        const res = await fetch(`/api/movies/${editingMovie.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(movieData)
        });
        if (!res.ok) throw new Error('Failed to update movie');
        const resData = await res.json().catch(() => ({}));
        if (resData?.movie) {
          savedTitle = resData.movie.title || savedTitle;
          savedType = resData.movie.type || savedType;
        }
      } else {
        const res = await fetch('/api/movies', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(movieData)
        });
        if (!res.ok) throw new Error('Failed to add movie');
        const resData = await res.json();
        if (resData.movie) {
          savedTitle = resData.movie.title || savedTitle;
          savedType = resData.movie.type || savedType;
          setMovies((prev) => [resData.movie, ...prev.filter((m) => m.id !== resData.movie.id)]);
        }
      }

      if (savedTitle) {
        const sheetCategory = mapMovieTypeToSheetCategory(savedType);
        tickWebsiteInSheet(savedTitle, sheetCategory).catch(() => {});
      }

      setEditingMovie(null);
      await fetchData();
    } catch (err: any) {
      throw err;
    }
  };

  // Delete Movie
  const handleDeleteMovie = async (id: string) => {
    try {
      setMovies((prev) => prev.filter((m) => m.id !== id));
      const res = await fetch(`/api/movies/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        console.error('Delete failed on server');
      }
      await fetchData();
    } catch (err) {
      console.error(err);
    }
  };

  // Delete Episode Permanently
  const handleDeleteEpisode = async (movieId: string, epNum: number) => {
    try {
      const res = await fetch(`/api/movies/${movieId}/episodes/${epNum}`, { method: 'DELETE' });
      if (res.ok) {
        const data = await res.json();
        if (data.movie) {
          setMovies(prev => prev.map(m => m.id === movieId ? data.movie : m));
        }
        await fetchData();
      }
    } catch (err) {
      console.error('Failed to delete episode:', err);
    }
  };

  // Delete Season Permanently
  const handleDeleteSeason = async (movieId: string, seasonNum: number) => {
    try {
      const res = await fetch(`/api/movies/${movieId}/seasons/${seasonNum}`, { method: 'DELETE' });
      if (res.ok) {
        const data = await res.json();
        if (data.movie) {
          setMovies(prev => prev.map(m => m.id === movieId ? data.movie : m));
        }
        await fetchData();
      }
    } catch (err) {
      console.error('Failed to delete season:', err);
    }
  };

  // Delete ALL Movies
  const handleDeleteAllMovies = async () => {
    try {
      const res = await fetch('/api/movies', { method: 'DELETE' });
      if (res.ok) {
        setMovies([]);
        await fetchData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Send Broadcast
  const handleSendBroadcast = async (data: {
    title: string;
    message: string;
    photoUrl?: string;
    buttonText?: string;
    buttonUrl?: string;
    fileId?: string;
    isPoll?: boolean;
    pollOptions?: string[];
  }) => {
    const res = await fetch('/api/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const resData = await res.json();
    if (!res.ok || !resData.success) {
      throw new Error(resData.error || 'Failed to send broadcast');
    }
    await fetchData();
  };

  // Delete Broadcast
  const handleDeleteBroadcast = async (id: string) => {
    setBroadcasts((prev) => prev.filter((b) => b.id !== id));
    const res = await fetch(`/api/broadcasts/${id}`, {
      method: 'DELETE'
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      await fetchData();
      throw new Error(data.error || 'Failed to delete broadcast');
    }
    await fetchData();
  };

  // Add Subscriber Manually
  const handleAddSubscriber = async (chatId: string, name: string, username?: string) => {
    try {
      const res = await fetch('/api/subscribers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId, firstName: name, username })
      });
      if (res.ok) {
        await fetchData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Delete Subscriber
  const handleDeleteSubscriber = async (id: string) => {
    try {
      const res = await fetch(`/api/subscribers/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setSubscribers((prev) => prev.filter((s) => s.id !== id));
        fetchData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Keep Only Harsh / Remove Demo Subscribers
  const handleKeepOnlyHarsh = async () => {
    try {
      const res = await fetch('/api/subscribers/keep-harsh-only', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setSubscribers(data.subscribers || []);
        fetchData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Direct 1-on-1 Message to a single subscriber
  const handleSendDirectMessage = async (
    subscriberId: string,
    payload: { message: string; photoUrl?: string; fileId?: string; buttonText?: string; buttonUrl?: string }
  ) => {
    const res = await fetch(`/api/subscribers/${subscriberId}/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to send message to subscriber');
    }
    await fetchData();
  };

  // Block or Unblock subscriber/chat
  const handleToggleBlockSubscriber = async (id: string, blocked?: boolean) => {
    // Optimistic UI update so the badge immediately reflects blocked / active
    setSubscribers((prev) =>
      prev.map((s) => {
        if (s.id === id || String(s.chatId) === id) {
          const newStatus = typeof blocked === 'boolean' ? (blocked ? 'blocked' : 'active') : (s.status === 'blocked' ? 'active' : 'blocked');
          return { ...s, status: newStatus };
        }
        return s;
      })
    );
    try {
      const res = await fetch(`/api/subscribers/${id}/toggle-block`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blocked })
      });
      if (res.ok) {
        await fetchData();
      }
    } catch (err) {
      console.error('Failed to toggle subscriber block status:', err);
      await fetchData();
    }
  };

  // Toggle global message forwarding ON / OFF across all bot chats
  const handleToggleGlobalForward = async (allowForward?: boolean) => {
    const nextAllowed = typeof allowForward === 'boolean' ? allowForward : !(config?.allowForward !== false);
    setConfig((prev) =>
      prev
        ? {
            ...prev,
            allowForward: nextAllowed,
            forwardDisabledChatIds: [],
            forwardEnabledChatIds: []
          }
        : prev
    );
    try {
      const res = await fetch('/api/chats/forward-global', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowForward: nextAllowed })
      });
      if (res.ok) {
        await fetchData();
      }
    } catch (err) {
      console.error('Failed to toggle global forward status:', err);
      await fetchData();
    }
  };

  // Toggle message forwarding ON / OFF for a specific subscriber or chat ID
  const handleToggleChatForward = async (idOrChatId: string, allowForward?: boolean) => {
    try {
      const res = await fetch(`/api/subscribers/${encodeURIComponent(idOrChatId)}/toggle-forward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(typeof allowForward === 'boolean' ? { allowForward } : {})
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setConfig((prev) =>
          prev
            ? {
                ...prev,
                forwardDisabledChatIds: data.forwardDisabledChatIds || [],
                forwardEnabledChatIds: data.forwardEnabledChatIds || []
              }
            : prev
        );
        await fetchData();
      }
    } catch (err) {
      console.error('Failed to toggle chat forward status:', err);
      await fetchData();
    }
  };

  // Direct Notify Subscriber
  const handleDirectNotify = (sub: BotSubscriber) => {
    setActiveTab('broadcast');
  };

  // Delete all query activity logs / history
  const handleClearLogs = async () => {
    isClearingLogsRef.current = true;
    setLogs([]);
    try {
      const res = await fetch('/api/logs', { method: 'DELETE' });
      if (res.ok) {
        setLogs([]);
        await fetchData();
      }
    } catch (err) {
      console.error('Failed to clear logs:', err);
    } finally {
      isClearingLogsRef.current = false;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans selection:bg-sky-100 selection:text-sky-900">
      {/* Top Navigation & Brand Header */}
      <Header
        config={config}
        stats={stats}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenConfig={() => setIsConfigOpen(true)}
        onOpenAddMovie={() => {
          setEditingMovie(null);
          setIsAddMovieOpen(true);
        }}
        onOpenBroadcast={() => setActiveTab('broadcast')}
        onOpenEditStart={() => setIsEditStartOpen(true)}
        onOpenServerLive={() => setIsServerLiveOpen(true)}
        onRefresh={fetchData}
        isLoading={isLoading}
      />

      {/* Top Warning Banner when Telegram Token is Unauthorized */}
      {config?.isTokenUnauthorized && (
        <div className="bg-rose-600 text-white px-4 py-2.5 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-md">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300 animate-pulse" />
            <span>
              <b>Telegram Bot Token Unauthorized (Chat & Broadcasts Paused):</b> Aapka Bot Token Telegram dwara reject ho gaya hai. @BotFather se naya token lekar update karein.
            </span>
          </div>
          <button
            id="top-fix-token-btn"
            onClick={() => setIsConfigOpen(true)}
            className="px-3 py-1 bg-white text-rose-700 font-bold rounded-lg text-xs hover:bg-rose-50 transition-colors shrink-0 shadow-2xs cursor-pointer flex items-center gap-1"
          >
            <Key className="w-3 h-3" />
            <span>Naya Token Daalein</span>
          </button>
        </div>
      )}

      {/* Main Container - Full Fluid Responsive */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-5 space-y-6">
        {/* Quick Stats Overview */}
        <StatsOverview
          stats={stats}
          config={config}
          onOpenConfig={() => setIsConfigOpen(true)}
          onOpenBroadcast={() => setActiveTab('broadcast')}
          onOpenAddMovie={() => {
            setEditingMovie(null);
            setIsAddMovieOpen(true);
          }}
          onOpenServerLive={() => setIsServerLiveOpen(true)}
        />

        {/* Tab View Content */}
        {activeTab === 'catalog' && (
          <MovieCatalog
            movies={movies}
            botUsername={config?.botInfo?.username}
            onOpenAdd={() => {
              setEditingMovie(null);
              setIsAddMovieOpen(true);
            }}
            onEditMovie={(movie) => {
              setEditingMovie(movie);
              setIsAddMovieOpen(true);
            }}
            onDeleteMovie={handleDeleteMovie}
            onDeleteEpisode={handleDeleteEpisode}
            onRefresh={fetchData}
          />
        )}

        {activeTab === 'broadcast' && (
          <BroadcastHub
            broadcasts={broadcasts}
            subscribers={subscribers}
            onSendBroadcast={handleSendBroadcast}
            onDeleteBroadcast={handleDeleteBroadcast}
            isConnected={Boolean(config?.botInfo)}
          />
        )}

        {activeTab === 'subscribers' && (
          <SubscribersList
            subscribers={subscribers}
            logs={logs}
            allowForwardGlobal={config?.allowForward !== false}
            forwardDisabledChatIds={config?.forwardDisabledChatIds || []}
            forwardEnabledChatIds={config?.forwardEnabledChatIds || []}
            onAddSubscriber={handleAddSubscriber}
            onDeleteSubscriber={handleDeleteSubscriber}
            onDirectNotify={handleDirectNotify}
            onSendDirectMessage={handleSendDirectMessage}
            onToggleBlockSubscriber={handleToggleBlockSubscriber}
            onToggleGlobalForward={handleToggleGlobalForward}
            onToggleChatForward={handleToggleChatForward}
            onKeepOnlyHarsh={handleKeepOnlyHarsh}
            onRefresh={fetchData}
          />
        )}

        {activeTab === 'logs' && (
          <ActivityLogs
            logs={logs}
            subscribers={subscribers}
            blockedChatIds={config?.blockedChatIds}
            allowForwardGlobal={config?.allowForward !== false}
            forwardDisabledChatIds={config?.forwardDisabledChatIds || []}
            forwardEnabledChatIds={config?.forwardEnabledChatIds || []}
            defaultGroupId={config?.defaultGroupId}
            defaultGroupTitle={config?.defaultGroupTitle}
            onRefresh={fetchData}
            onClearAllLogs={handleClearLogs}
            onToggleBlockChat={handleToggleBlockSubscriber}
            onToggleChatForward={handleToggleChatForward}
            onQuickAddMovie={(q) => {
              setEditingMovie(null);
              setIsAddMovieOpen(true);
            }}
            onOpenEditCommands={() => setIsEditStartOpen(true)}
          />
        )}
      </main>

      {/* Add / Edit Movie Modal */}
      <AddMovieDialog
        isOpen={isAddMovieOpen}
        onClose={() => {
          setIsAddMovieOpen(false);
          setEditingMovie(null);
        }}
        onSave={handleSaveMovie}
        editingMovie={editingMovie}
        autoNotifyEnabled={config?.autoNotifyOnNewContent ?? true}
      />

      {/* Bot Token & Settings Modal */}
      <BotConfigModal
        isOpen={isConfigOpen}
        onClose={() => setIsConfigOpen(false)}
        config={config}
        onSaveToken={handleSaveToken}
        onTogglePolling={handleTogglePolling}
        onSaveSettings={handleSaveSettings}
      />

      {/* Telegram Bot Commands & /start Editor Modal */}
      {config && (
        <BotCommandsModal
          isOpen={isEditStartOpen}
          onClose={() => setIsEditStartOpen(false)}
          config={config}
          onSaveCommands={handleSaveCommands}
          onSyncWithTelegram={handleSyncTelegramCommands}
        />
      )}

      {/* 24/7 Web Server Live & Hosting Modal */}
      <WebServerLiveModal
        isOpen={isServerLiveOpen}
        onClose={() => setIsServerLiveOpen(false)}
        config={config}
        onRefreshStatus={fetchData}
      />

      {/* Subtle Footer */}
      <footer className="border-t border-slate-200 py-4 bg-white text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>DETFLIX Telegram Movie & Drama Bot Hub</span>
          <span className="font-mono text-slate-400">Powered by Telegram Bot API & Express Server</span>
        </div>
      </footer>
    </div>
  );
}
