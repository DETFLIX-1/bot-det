import React, { useState } from 'react';
import { Users, Plus, Trash2, Send, Search, ShieldCheck, Sparkles, MessageSquare, RefreshCw, Database, Ban, ShieldAlert, Forward, Lock } from 'lucide-react';
import { BotSubscriber, BotLogItem } from '../types';
import { SubscriberChatModal } from './SubscriberChatModal';

interface SubscribersListProps {
  subscribers: BotSubscriber[];
  logs?: BotLogItem[];
  allowForwardGlobal?: boolean;
  forwardDisabledChatIds?: string[];
  forwardEnabledChatIds?: string[];
  onAddSubscriber: (chatId: string, name: string, username?: string) => Promise<void>;
  onDeleteSubscriber: (id: string) => Promise<void>;
  onDirectNotify: (subscriber: BotSubscriber) => void;
  onSendDirectMessage?: (
    subscriberId: string,
    payload: { message: string; photoUrl?: string; fileId?: string; buttonText?: string; buttonUrl?: string }
  ) => Promise<void>;
  onToggleBlockSubscriber?: (id: string, blocked?: boolean) => Promise<void>;
  onToggleGlobalForward?: (allowForward?: boolean) => Promise<void>;
  onToggleChatForward?: (id: string, allowForward?: boolean) => Promise<void>;
  onKeepOnlyHarsh?: () => Promise<void>;
  onRefresh?: () => Promise<void>;
}

export const SubscribersList: React.FC<SubscribersListProps> = ({
  subscribers,
  logs = [],
  allowForwardGlobal = true,
  forwardDisabledChatIds = [],
  forwardEnabledChatIds = [],
  onAddSubscriber,
  onDeleteSubscriber,
  onDirectNotify,
  onSendDirectMessage,
  onToggleBlockSubscriber,
  onToggleGlobalForward,
  onToggleChatForward,
  onKeepOnlyHarsh,
  onRefresh
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'blocked'>('all');
  const [isAdding, setIsAdding] = useState(false);
  const [newChatId, setNewChatId] = useState('');
  const [newName, setNewName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [isCleaning, setIsCleaning] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [blockingId, setBlockingId] = useState<string | null>(null);
  const [forwardingId, setForwardingId] = useState<string | null>(null);
  const [isTogglingGlobalForward, setIsTogglingGlobalForward] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const [selectedChatSubscriber, setSelectedChatSubscriber] = useState<BotSubscriber | null>(null);

  const realSubscribers = subscribers.filter(
    (s) =>
      !String(s.chatId).startsWith('SIM') &&
      !s.firstName.toLowerCase().includes('simulated')
  );

  const activeCount = realSubscribers.filter((s) => s.status !== 'blocked').length;
  const blockedCount = realSubscribers.filter((s) => s.status === 'blocked').length;

  const filtered = realSubscribers.filter((s) => {
    if (statusFilter === 'active' && s.status === 'blocked') return false;
    if (statusFilter === 'blocked' && s.status !== 'blocked') return false;
    const q = search.toLowerCase();
    return (
      s.firstName.toLowerCase().includes(q) ||
      (s.username || '').toLowerCase().includes(q) ||
      String(s.chatId).includes(q)
    );
  });

  const handleToggleBlock = async (id: string, shouldBlock: boolean) => {
    setBlockingId(id);
    try {
      if (onToggleBlockSubscriber) {
        await onToggleBlockSubscriber(id, shouldBlock);
      } else {
        const res = await fetch(`/api/subscribers/${id}/toggle-block`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ blocked: shouldBlock })
        });
        const data = await res.json();
        if (data.success && onRefresh) {
          await onRefresh();
        }
      }
      setSyncFeedback(shouldBlock ? '🚫 Chat blocked. Bot unblock owner contact message send karega.' : '✅ Chat unblocked.');
      setTimeout(() => setSyncFeedback(null), 3500);
    } catch (e: any) {
      setSyncFeedback('Error updating block status: ' + e.message);
      setTimeout(() => setSyncFeedback(null), 3500);
    } finally {
      setBlockingId(null);
    }
  };

  const isForwardAllowedForSub = (sub: BotSubscriber): boolean => {
    const cId = String(sub.chatId || '').trim();
    const sId = String(sub.id || '').trim();
    if (forwardEnabledChatIds.includes(cId) || (sId && forwardEnabledChatIds.includes(sId))) {
      return true;
    }
    if (forwardDisabledChatIds.includes(cId) || (sId && forwardDisabledChatIds.includes(sId))) {
      return false;
    }
    return allowForwardGlobal;
  };

  const handleToggleGlobalForwardAction = async () => {
    setIsTogglingGlobalForward(true);
    const nextAllowed = !allowForwardGlobal;
    try {
      if (onToggleGlobalForward) {
        await onToggleGlobalForward(nextAllowed);
      } else {
        const res = await fetch('/api/chats/forward-global', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ allowForward: nextAllowed })
        });
        const data = await res.json();
        if (data.success && onRefresh) {
          await onRefresh();
        }
      }
      setSyncFeedback(
        nextAllowed
          ? '✅ Global Forward ON: Sabhi chats me user messages/files forward kar sakte hain.'
          : '🔒 Global Forward OFF: Sabhi chats me forward & save disable ho gaya hai.'
      );
      setTimeout(() => setSyncFeedback(null), 4000);
    } catch (e: any) {
      setSyncFeedback('Error updating global forward status: ' + e.message);
      setTimeout(() => setSyncFeedback(null), 3500);
    } finally {
      setIsTogglingGlobalForward(false);
    }
  };

  const handleToggleForward = async (id: string, shouldAllow: boolean) => {
    setForwardingId(id);
    try {
      if (onToggleChatForward) {
        await onToggleChatForward(id, shouldAllow);
      } else {
        const res = await fetch(`/api/subscribers/${encodeURIComponent(id)}/toggle-forward`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ allowForward: shouldAllow })
        });
        const data = await res.json();
        if (data.success && onRefresh) {
          await onRefresh();
        }
      }
      setSyncFeedback(
        shouldAllow
          ? '✅ Forward ON: Ab ye user bot ke messages/files forward kar sakta hai.'
          : '🔒 Forward OFF: Ab ye user bot ke messages/files forward nahi kar sakta.'
      );
      setTimeout(() => setSyncFeedback(null), 3500);
    } catch (e: any) {
      setSyncFeedback('Error updating forward status: ' + e.message);
      setTimeout(() => setSyncFeedback(null), 3500);
    } finally {
      setForwardingId(null);
    }
  };

  const handleSyncFirebase = async () => {
    setIsSyncing(true);
    setSyncFeedback(null);
    try {
      const res = await fetch('/api/subscribers/sync', { method: 'POST' });
      const data = await res.json();
      if (onRefresh) {
        await onRefresh();
      }
      setSyncFeedback(`Synced ${data.count || realSubscribers.length} users from Firebase`);
      setTimeout(() => setSyncFeedback(null), 4000);
    } catch (e: any) {
      setSyncFeedback('Sync failed: ' + (e.message || 'Error'));
      setTimeout(() => setSyncFeedback(null), 4000);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChatId.trim()) return;
    await onAddSubscriber(newChatId.trim(), newName.trim() || 'New User', newUsername.trim());
    setNewChatId('');
    setNewName('');
    setNewUsername('');
    setIsAdding(false);
  };

  const handleCleanOnlyHarsh = async () => {
    if (!onKeepOnlyHarsh) return;
    setIsCleaning(true);
    try {
      await onKeepOnlyHarsh();
    } finally {
      setIsCleaning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Information Banner */}
      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Database className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="flex-1 text-xs">
            <h4 className="font-bold text-emerald-950 flex items-center gap-2">
              <span>Firebase Firestore Subscribers ({realSubscribers.length} Cloud Synced)</span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                Live Cloud Sync
              </span>
            </h4>
            <p className="text-emerald-800 mt-0.5 leading-relaxed">
              Sabhi Telegram users jo aapke bot me <code>/start</code> karte hain ya movies search karte hain, wo Firebase Firestore database me save rehte hain aur yahan real-time display hote hain.
            </p>
          </div>
        </div>
        <button
          id="sync-firebase-top-btn"
          type="button"
          onClick={handleSyncFirebase}
          disabled={isSyncing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl text-emerald-900 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
          title="Firebase database se saare latest subscribers refresh karein"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-emerald-700' : ''}`} />
          <span>{isSyncing ? 'Syncing...' : 'Sync Firebase'}</span>
        </button>
      </div>

      {syncFeedback && (
        <div className="p-3 text-xs rounded-xl bg-sky-50 border border-sky-200 text-sky-800 font-medium flex items-center justify-between">
          <span>{syncFeedback}</span>
        </div>
      )}

      {/* Top Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <span>Telegram Subscribers ({realSubscribers.length})</span>
            </h3>
            <p className="text-xs text-slate-500">
              Active Telegram users who receive automated movie links & notifications
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          {/* Status Filter Pills */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({realSubscribers.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('active')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                statusFilter === 'active'
                  ? 'bg-white text-emerald-800 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Active ({activeCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('blocked')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                statusFilter === 'blocked'
                  ? 'bg-white text-rose-700 shadow-2xs'
                  : 'text-slate-600 hover:text-rose-700'
              }`}
            >
              Blocked 🚫 ({blockedCount})
            </button>
          </div>

          <div className="relative flex-1 sm:w-52">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="search-subscribers-input"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, @username or chat ID..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500 bg-slate-50 focus:bg-white"
            />
          </div>

          <button
            id="toggle-global-forward-btn"
            type="button"
            onClick={handleToggleGlobalForwardAction}
            disabled={isTogglingGlobalForward}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border transition-colors cursor-pointer shrink-0 shadow-2xs disabled:opacity-50 ${
              allowForwardGlobal
                ? 'text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                : 'text-amber-900 bg-amber-100 hover:bg-amber-200 border-amber-300'
            }`}
            title={
              allowForwardGlobal
                ? 'Forward ON hai (click karke sabhi chats ke liye OFF karein)'
                : 'Forward OFF hai (click karke sabhi chats ke liye ON karein)'
            }
          >
            {allowForwardGlobal ? (
              <>
                <Forward className="w-3.5 h-3.5 text-emerald-600" />
                <span>Forward: ON</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-amber-700" />
                <span>Forward: OFF</span>
              </>
            )}
          </button>

          <button
            id="refresh-subscribers-btn"
            type="button"
            onClick={handleSyncFirebase}
            disabled={isSyncing}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-xl text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer shrink-0"
            title="Refresh list from Firebase"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-sky-600' : ''}`} />
            <span>Sync</span>
          </button>

          <button
            id="open-add-subscriber-btn"
            onClick={() => setIsAdding(!isAdding)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer shadow-xs shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Subscriber</span>
          </button>
        </div>
      </div>

      {/* Add Form Collapse */}
      {isAdding && (
        <form onSubmit={handleAdd} className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
          <h4 className="text-xs font-bold text-slate-900">Add Telegram Chat ID / Subscriber Manually</h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              id="new-subscriber-chatid-input"
              type="text"
              required
              value={newChatId}
              onChange={(e) => setNewChatId(e.target.value)}
              placeholder="Telegram Chat ID (e.g. 8270379920)"
              className="px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white font-mono"
            />
            <input
              id="new-subscriber-name-input"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full Name (e.g. Aman Sharma)"
              className="px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
            />
            <input
              id="new-subscriber-username-input"
              type="text"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="Username without @ (e.g. amansharma)"
              className="px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              id="save-new-subscriber-btn"
              type="submit"
              className="px-4 py-1.5 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-lg cursor-pointer shadow-xs"
            >
              Save Subscriber
            </button>
          </div>
        </form>
      )}

      {/* Table (PC Screen) & Cards (Mobile Screen) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No subscribers found. Jab koi user Telegram bot me <code>/start</code> karega, wo yahan automatically dikhega.
          </div>
        ) : (
          <>
            {/* Mobile View: Clean Touch Cards */}
            <div className="block md:hidden divide-y divide-slate-100">
              {filtered.map((sub) => {
                const isHarsh = String(sub.chatId) === '8270379920' || sub.firstName.toLowerCase().includes('harsh');
                return (
                  <div
                    key={sub.id}
                    className={`p-4 transition-colors ${
                      isHarsh ? 'bg-sky-50/40' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="relative shrink-0">
                          {(() => {
                            const avatarUrl = sub.photoUrl || `/api/avatar/${sub.chatId}?name=${encodeURIComponent(sub.firstName || 'User')}`;
                            const fallbackUrl = `/api/avatar/${sub.chatId}?name=${encodeURIComponent(sub.firstName || 'User')}`;
                            return (
                              <img
                                src={avatarUrl}
                                alt={sub.firstName}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-full object-cover border border-slate-200 shadow-2xs"
                                onError={(e) => {
                                  const img = e.currentTarget as HTMLImageElement;
                                  if (!img.src.includes('/api/avatar/')) {
                                    img.src = fallbackUrl;
                                  }
                                }}
                              />
                            );
                          })()}
                          <span className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white ${sub.status === 'blocked' ? 'bg-rose-500' : 'bg-emerald-500'}`}></span>
                        </div>

                        <div>
                          <div className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                            <span>{sub.firstName}</span>
                            {isHarsh && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold bg-sky-100 text-sky-800">
                                <Sparkles className="w-2.5 h-2.5 text-sky-600" />
                                Harsh
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5">
                            {sub.username ? (
                              <span className="text-xs text-sky-600 font-medium">@{sub.username}</span>
                            ) : (
                              <span className="text-xs text-slate-400">No username</span>
                            )}
                            <span className="text-slate-300">•</span>
                            <span className="font-mono text-xs text-slate-500 font-medium">
                              ID: {sub.chatId}
                            </span>
                          </div>
                        </div>
                      </div>

                      {sub.status === 'blocked' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200 shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                          Blocked 🚫
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                          Active
                        </span>
                      )}
                    </div>

                    <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium text-[11px]">
                          {sub.requestCount || 0} searches
                        </span>
                        {!isForwardAllowedForSub(sub) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 font-bold text-[10px] border border-amber-200">
                            <Lock className="w-2.5 h-2.5" />
                            Forward OFF
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400">
                          Active: {new Date(sub.lastActive).toLocaleDateString()}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(() => {
                          const forwardAllowed = isForwardAllowedForSub(sub);
                          return (
                            <button
                              id={`mobile-toggle-forward-btn-${sub.id}`}
                              type="button"
                              disabled={forwardingId === sub.id}
                              onClick={() => handleToggleForward(sub.id, !forwardAllowed)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-xl transition-colors cursor-pointer shadow-2xs border ${
                                forwardAllowed
                                  ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                                  : 'text-amber-800 bg-amber-100 hover:bg-amber-200 border-amber-300'
                              }`}
                              title={forwardAllowed ? 'Forward ON hai — OFF karne ke liye click karein' : 'Forward OFF hai — ON karne ke liye click karein'}
                            >
                              {forwardAllowed ? (
                                <>
                                  <Forward className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>Fwd ON</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="w-3.5 h-3.5 text-amber-700" />
                                  <span>Fwd OFF</span>
                                </>
                              )}
                            </button>
                          );
                        })()}

                        <button
                          id={`mobile-toggle-block-btn-${sub.id}`}
                          type="button"
                          disabled={blockingId === sub.id}
                          onClick={() => handleToggleBlock(sub.id, sub.status !== 'blocked')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-xl transition-colors cursor-pointer shadow-2xs ${
                            sub.status === 'blocked'
                              ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200'
                              : 'text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200'
                          }`}
                          title={sub.status === 'blocked' ? 'Unblock user' : 'Block user'}
                        >
                          {sub.status === 'blocked' ? (
                            <>
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Unblock</span>
                            </>
                          ) : (
                            <>
                              <Ban className="w-3.5 h-3.5 text-rose-600" />
                              <span>Block</span>
                            </>
                          )}
                        </button>

                        <button
                          id={`mobile-chat-subscriber-btn-${sub.id}`}
                          type="button"
                          onClick={() => setSelectedChatSubscriber(sub)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-xl text-white bg-sky-600 hover:bg-sky-700 transition-colors shadow-2xs cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Chat</span>
                        </button>

                        <button
                          id={`mobile-delete-subscriber-btn-${sub.id}`}
                          type="button"
                          onClick={() => onDeleteSubscriber(sub.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* PC Desktop View: Full Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-100 font-bold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-6 py-3">Subscriber</th>
                    <th className="px-6 py-3">Chat ID</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Joined Date</th>
                    <th className="px-6 py-3">Last Active</th>
                    <th className="px-6 py-3">Movie Requests</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((sub) => {
                    const isHarsh = String(sub.chatId) === '8270379920' || sub.firstName.toLowerCase().includes('harsh');
                    return (
                      <tr key={sub.id} className={`transition-colors ${isHarsh ? 'bg-sky-50/40 hover:bg-sky-50/70' : 'hover:bg-slate-50/60'}`}>
                        <td className="px-6 py-3.5 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            <div className="relative">
                              {(() => {
                                const avatarUrl = sub.photoUrl || `/api/avatar/${sub.chatId}?name=${encodeURIComponent(sub.firstName || 'User')}`;
                                const fallbackUrl = `/api/avatar/${sub.chatId}?name=${encodeURIComponent(sub.firstName || 'User')}`;
                                return (
                                  <img
                                    src={avatarUrl}
                                    alt={sub.firstName}
                                    referrerPolicy="no-referrer"
                                    className="w-9 h-9 rounded-full object-cover border border-slate-200 shadow-2xs"
                                    onError={(e) => {
                                      const img = e.currentTarget as HTMLImageElement;
                                      if (!img.src.includes('/api/avatar/')) {
                                        img.src = fallbackUrl;
                                      }
                                    }}
                                  />
                                );
                              })()}
                              <span className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-white ${sub.status === 'blocked' ? 'bg-rose-500' : 'bg-emerald-500'}`}></span>
                            </div>
                            <div>
                              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                <span>{sub.firstName}</span>
                                {isHarsh && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold bg-sky-100 text-sky-800">
                                    <Sparkles className="w-2.5 h-2.5 text-sky-600" />
                                    Harsh
                                  </span>
                                )}
                              </div>
                              {sub.username ? (
                                <div className="text-[11px] text-sky-600 font-medium">@{sub.username}</div>
                              ) : (
                                <div className="text-[11px] text-slate-400">No username</div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-3.5 font-mono text-slate-600 whitespace-nowrap">
                          {sub.chatId}
                        </td>
                        <td className="px-6 py-3.5 whitespace-nowrap">
                          {sub.status === 'blocked' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                              Blocked 🚫
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                              Active
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-3.5 text-slate-500 text-[11px] whitespace-nowrap">
                          {new Date(sub.joinedAt).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-3.5 text-slate-500 text-[11px] whitespace-nowrap">
                          {new Date(sub.lastActive).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-3.5 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-800">
                            {sub.requestCount || 0} searches
                          </span>
                        </td>
                        <td className="px-6 py-3.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            {/* Forward ON / OFF Toggle Button */}
                            {(() => {
                              const forwardAllowed = isForwardAllowedForSub(sub);
                              return (
                                <button
                                  id={`toggle-forward-btn-${sub.id}`}
                                  type="button"
                                  disabled={forwardingId === sub.id}
                                  onClick={() => handleToggleForward(sub.id, !forwardAllowed)}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-2xs border ${
                                    forwardAllowed
                                      ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                                      : 'text-amber-800 bg-amber-100 hover:bg-amber-200 border-amber-300'
                                  }`}
                                  title={
                                    forwardAllowed
                                      ? 'Forward ON: User messages/files forward kar sakta hai (OFF karne ke liye click karein)'
                                      : 'Forward OFF: User messages/files forward nahi kar sakta (ON karne ke liye click karein)'
                                  }
                                >
                                  {forwardAllowed ? (
                                    <>
                                      <Forward className="w-3.5 h-3.5 text-emerald-600" />
                                      <span>Forward ON</span>
                                    </>
                                  ) : (
                                    <>
                                      <Lock className="w-3.5 h-3.5 text-amber-700" />
                                      <span>Forward OFF</span>
                                    </>
                                  )}
                                </button>
                              );
                            })()}

                            {/* Block / Unblock Toggle Button */}
                            <button
                              id={`toggle-block-btn-${sub.id}`}
                              type="button"
                              disabled={blockingId === sub.id}
                              onClick={() => handleToggleBlock(sub.id, sub.status !== 'blocked')}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-2xs ${
                                sub.status === 'blocked'
                                  ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200'
                                  : 'text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200'
                              }`}
                              title={sub.status === 'blocked' ? 'Unblock user' : 'Block chat from bot'}
                            >
                              {sub.status === 'blocked' ? (
                                <>
                                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>Unblock</span>
                                </>
                              ) : (
                                <>
                                  <Ban className="w-3.5 h-3.5 text-rose-600" />
                                  <span>Block</span>
                                </>
                              )}
                            </button>

                            {/* Chat / Message Button to send direct 1-to-1 message to this subscriber */}
                            <button
                              id={`chat-subscriber-btn-${sub.id}`}
                              type="button"
                              onClick={() => setSelectedChatSubscriber(sub)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl text-white bg-sky-600 hover:bg-sky-700 transition-colors shadow-2xs cursor-pointer"
                              title={`Chat / Send direct message to ${sub.firstName}`}
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>Chat</span>
                            </button>

                            <button
                              id={`delete-subscriber-btn-${sub.id}`}
                              type="button"
                              onClick={() => {
                                onDeleteSubscriber(sub.id);
                              }}
                              title="Remove subscriber"
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* 1-on-1 Chat / Message Modal for Selected Subscriber */}
      {selectedChatSubscriber && (
        <SubscriberChatModal
          subscriber={selectedChatSubscriber}
          isOpen={Boolean(selectedChatSubscriber)}
          onClose={() => setSelectedChatSubscriber(null)}
          logs={logs}
          allowForward={isForwardAllowedForSub(selectedChatSubscriber)}
          onToggleForward={handleToggleForward}
          onToggleBlock={handleToggleBlock}
          onSendMessage={async (subId, payload) => {
            if (onSendDirectMessage) {
              await onSendDirectMessage(subId, payload);
            }
          }}
        />
      )}
    </div>
  );
};
