import React, { useState } from 'react';
import { Search, ArrowDownLeft, ArrowUpRight, Bell, AlertTriangle, CheckCircle, Clock, Trash2, RefreshCw, Flame, Terminal, MessageSquare, Users, Ban, ShieldCheck, ShieldAlert } from 'lucide-react';
import { BotLogItem, BotSubscriber } from '../types';
import { QueryReplyModal } from './QueryReplyModal';

interface ActivityLogsProps {
  logs: BotLogItem[];
  subscribers?: BotSubscriber[];
  blockedChatIds?: string[];
  allowForwardGlobal?: boolean;
  forwardDisabledChatIds?: string[];
  forwardEnabledChatIds?: string[];
  defaultGroupId?: string | number;
  defaultGroupTitle?: string;
  onRefresh: () => void;
  onClearAllLogs?: () => Promise<void>;
  onToggleBlockChat?: (chatId: string, blocked?: boolean) => Promise<void>;
  onToggleChatForward?: (chatId: string, allowForward?: boolean) => Promise<void>;
  onQuickAddMovie?: (query: string) => void;
  onOpenEditCommands?: () => void;
}

export const ActivityLogs: React.FC<ActivityLogsProps> = ({
  logs,
  subscribers = [],
  blockedChatIds = [],
  allowForwardGlobal = true,
  forwardDisabledChatIds = [],
  forwardEnabledChatIds = [],
  defaultGroupId = -1003817376730,
  defaultGroupTitle = 'DETFLIX - GROUP - all movie series anime',
  onRefresh,
  onClearAllLogs,
  onToggleBlockChat,
  onToggleChatForward,
  onQuickAddMovie,
  onOpenEditCommands
}) => {
  const [filterType, setFilterType] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [selectedLogForReply, setSelectedLogForReply] = useState<BotLogItem | null>(null);
  const [blockingChatId, setBlockingId] = useState<string | null>(null);

  const isTargetBlocked = React.useCallback(
    (chatId?: string | number, senderUserId?: string | number): boolean => {
      const cStr = chatId !== undefined && chatId !== null ? String(chatId) : '';
      const sStr = senderUserId !== undefined && senderUserId !== null ? String(senderUserId) : '';
      if (cStr && blockedChatIds.includes(cStr)) return true;
      if (sStr && blockedChatIds.includes(sStr)) return true;
      const sub = subscribers.find(
        (s) => String(s.chatId) === cStr || (sStr && String(s.chatId) === sStr)
      );
      return sub?.status === 'blocked';
    },
    [blockedChatIds, subscribers]
  );

  const handleToggleBlockAction = async (chatIdOrSenderId: string | number, shouldBlock: boolean) => {
    const targetStr = String(chatIdOrSenderId);
    setBlockingId(targetStr);
    try {
      if (onToggleBlockChat) {
        await onToggleBlockChat(targetStr, shouldBlock);
      } else {
        await fetch('/api/chats/block', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chatId: targetStr, blocked: shouldBlock })
        });
      }
      onRefresh();
    } catch (e) {
      console.error('Failed to toggle block in logs:', e);
    } finally {
      setBlockingId(null);
    }
  };

  // Map of chatId -> photoUrl
  const photoMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const sub of subscribers) {
      if (sub.photoUrl && sub.chatId) {
        map.set(String(sub.chatId), sub.photoUrl);
      }
    }
    return map;
  }, [subscribers]);

  const getLogAvatar = React.useCallback((log: BotLogItem) => {
    // 1. If human sender user ID is known (group chat or private chat)
    if (log.senderUserId && Number(log.senderUserId) > 0) {
      const directPhoto = photoMap.get(String(log.senderUserId));
      if (directPhoto) return directPhoto;
      return `/api/avatar/${log.senderUserId}?name=${encodeURIComponent(log.userName || log.senderUserName || 'User')}`;
    }

    // 2. Direct 1-on-1 user chat
    const numChatId = Number(log.chatId);
    if (!isNaN(numChatId) && numChatId > 0) {
      const directPhoto = photoMap.get(String(numChatId));
      if (directPhoto) return directPhoto;
      return `/api/avatar/${numChatId}?name=${encodeURIComponent(log.userName || log.senderUserName || 'User')}`;
    }

    // 3. Group chat
    if (!isNaN(numChatId) && numChatId < 0) {
      return `/api/avatar/${numChatId}?name=${encodeURIComponent(log.chatTitle || log.userName || 'Group')}`;
    }

    return `/api/avatar/user?name=${encodeURIComponent(log.userName || log.senderUserName || 'User')}`;
  }, [photoMap]);

  const handleSyncFirebase = async () => {
    try {
      setIsSyncing(true);
      setSyncMessage(null);
      const res = await fetch('/api/logs/sync', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setSyncMessage(`Synced ${data.count} logs with Firebase!`);
        onRefresh();
      }
    } catch (err) {
      console.error('Failed to sync logs with Firebase:', err);
    } finally {
      setIsSyncing(false);
      setTimeout(() => setSyncMessage(null), 3500);
    }
  };

  const handleConfirmClear = async () => {
    if (!onClearAllLogs) return;
    try {
      setIsDeleting(true);
      await onClearAllLogs();
      setIsConfirmingDelete(false);
    } catch (err) {
      console.error('Failed to clear logs:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSendReply = async (payload: {
    chatId: string | number;
    userName?: string;
    query?: string;
    message: string;
    photoUrl?: string;
    fileId?: string;
    buttonText?: string;
    buttonUrl?: string;
    replyToMessageId?: number;
    messageThreadId?: number;
    chatTitle?: string;
  }) => {
    const res = await fetch('/api/logs/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to deliver message to Telegram user');
    }
    onRefresh();
  };

  const filtered = logs.filter((l) => {
    const matchesType = filterType === 'all' || l.type === filterType;
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      (l.query || '').toLowerCase().includes(q) ||
      (l.response || '').toLowerCase().includes(q) ||
      (l.userName || '').toLowerCase().includes(q) ||
      (l.chatTitle || '').toLowerCase().includes(q) ||
      (l.matchedTitle || '').toLowerCase().includes(q);

    return matchesType && matchesSearch;
  });

  return (
    <div className="space-y-4">
      {/* Header with Record Counter, Firebase Sync & Delete All History Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              📜 History
            </h2>
            {onOpenEditCommands && (
              <button
                id="live-logs-title-edit-commands-btn"
                type="button"
                onClick={onOpenEditCommands}
                className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 hover:bg-sky-200 text-sky-800 border border-sky-300 transition-colors cursor-pointer shadow-2xs"
                title="Edit /start welcome message, /2026, /help and all commands"
              >
                <Terminal className="w-3 h-3 text-sky-600" />
                <span>⚡ Edit /start & Commands</span>
              </button>
            )}
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
              {logs.length} {logs.length === 1 ? 'record' : 'records'}
            </span>
            <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
              <Flame className="w-3 h-3 text-amber-500 fill-amber-400" />
              <span>Firebase Synced</span>
            </div>
          </div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
            Telegram chats aur groups ke sabhi searches, user queries aur group replies ki history
          </p>
        </div>

        {/* Action Buttons: Edit /start & Commands, Firebase Sync & Delete All History */}
        <div className="flex items-center gap-2 shrink-0 self-start sm:self-center flex-wrap">
          {/* Edit /start & All Commands Button */}
          {onOpenEditCommands && (
            <button
              id="live-logs-action-edit-commands-btn"
              type="button"
              onClick={onOpenEditCommands}
              title="Edit /start welcome message, /2026, /help and all bot commands"
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-sky-600 hover:bg-sky-700 text-white transition-all cursor-pointer shadow-2xs"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>⚡ Edit Commands</span>
            </button>
          )}

          {/* Sync Firebase Logs Button */}
          <button
            id="sync-firebase-logs-btn"
            type="button"
            disabled={isSyncing}
            onClick={handleSyncFirebase}
            title="Sync all history logs from Firebase Firestore"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-amber-50 text-amber-800 hover:bg-amber-100 hover:text-amber-900 border border-amber-200 transition-all cursor-pointer disabled:opacity-50 shadow-2xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-amber-600 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing Firebase...' : 'Sync Firebase'}</span>
          </button>

          {isConfirmingDelete ? (
            <div className="flex items-center gap-1.5 sm:gap-2 bg-rose-50 border border-rose-200 p-1.5 rounded-xl shadow-xs animate-in fade-in duration-150">
              <span className="text-[11px] font-bold text-rose-800 px-1">
                Delete all {logs.length} logs?
              </span>
              <button
                id="confirm-delete-all-logs-btn"
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmClear}
                className="px-2.5 py-1 text-xs font-bold rounded-lg bg-rose-600 hover:bg-rose-700 text-white shadow-2xs cursor-pointer disabled:opacity-50 flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                {isDeleting ? 'Deleting...' : 'Yes, Delete All'}
              </button>
              <button
                id="cancel-delete-all-logs-btn"
                type="button"
                disabled={isDeleting}
                onClick={() => setIsConfirmingDelete(false)}
                className="px-2 py-1 text-xs font-semibold rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              id="delete-all-logs-btn"
              type="button"
              disabled={logs.length === 0 || isDeleting}
              onClick={() => setIsConfirmingDelete(true)}
              title="Delete all query history and activity logs"
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 hover:text-rose-800 border border-rose-200 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
              <span>Delete All History</span>
            </button>
          )}
        </div>
      </div>

      {syncMessage && (
        <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold shadow-2xs animate-in fade-in duration-200">
          <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}

      {/* Group Instant Reply Status & Privacy Tip Banner */}
      <div className="flex items-start justify-between gap-3 bg-gradient-to-r from-indigo-50/90 to-sky-50/90 border border-indigo-200 rounded-2xl p-3 sm:p-3.5 text-xs text-indigo-950 shadow-2xs">
        <div className="flex items-start gap-2.5">
          <div className="p-1.5 rounded-lg bg-indigo-600 text-white shrink-0 mt-0.5">
            <Users className="w-3.5 h-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-indigo-950">
                ⚡ Group Instant Auto-Reply & Quoting Active
              </span>
              <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-indigo-200 text-indigo-900">
                Zero-Lag Response
              </span>
            </div>
            <p className="text-[11px] text-indigo-800 mt-0.5 leading-relaxed">
              Bot group me aane wale messages ka turant reply bhejta hai aur original message ko quote karta hai.
              Agar group me regular messages par bot reply na kare, to bot ko group ka <b>Admin</b> banayein ya <b>@BotFather</b> me <code>/setprivacy</code> &rarr; <code>Disable</code> karein.
            </p>
          </div>
        </div>
      </div>

      {/* Top Filter & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
          {[
            { id: 'all', label: 'All Activities' },
            { id: 'incoming', label: '📥 User Searches' },
            { id: 'outgoing', label: '📤 Bot Responses' },
            { id: 'broadcast', label: '📢 Broadcasts' }
          ].map((tab) => (
            <button
              key={tab.id}
              id={`log-filter-${tab.id}`}
              onClick={() => setFilterType(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                filterType === tab.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="search-logs-input"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search query, user, movie..."
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500 bg-slate-50 focus:bg-white"
          />
        </div>
      </div>

      {/* Log Feed: Mobile Cards & PC Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No activity logs found matching the filter.
          </div>
        ) : (
          <>
            {/* Mobile View: Clean Card Stream */}
            <div className="block md:hidden divide-y divide-slate-100">
              {filtered.map((log) => (
                <div key={log.id} className="p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-full shrink-0 overflow-hidden bg-slate-200 border border-slate-300 flex items-center justify-center">
                        {(() => {
                          const avatarUrl = getLogAvatar(log);
                          const fallbackAvatar = `/api/avatar/${log.senderUserId || log.chatId || 'user'}?name=${encodeURIComponent(log.userName || log.senderUserName || 'User')}`;
                          return (
                            <img
                              src={avatarUrl}
                              alt={log.userName || 'User'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                const img = e.currentTarget as HTMLImageElement;
                                if (!img.src.includes('/api/avatar/')) {
                                  img.src = fallbackAvatar;
                                }
                              }}
                            />
                          );
                        })()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-slate-900 truncate flex items-center gap-1.5 flex-wrap">
                          <span>{log.userName || 'Subscriber'}</span>
                          {(log.chatType === 'group' || log.chatType === 'supergroup' || Number(log.chatId) < 0 || String(log.chatId).startsWith('-') || log.chatTitle) && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200">
                              👥 {log.chatTitle || 'Group'}
                            </span>
                          )}
                        </div>
                        {log.chatId && (
                          <div className="font-mono text-[10px] text-slate-400 truncate">
                            ID: {log.chatId}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                      {isTargetBlocked(log.chatId, log.senderUserId) && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                          <Ban className="w-2.5 h-2.5 text-rose-600" />
                          Blocked
                        </span>
                      )}
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/70">
                        <Flame className="w-2.5 h-2.5 text-amber-500 fill-amber-400" />
                        Firebase
                      </span>
                      {log.status === 'success' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          Sent
                        </span>
                      )}
                      {log.status === 'not_found' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                          Not Found
                        </span>
                      )}
                      {log.status === 'error' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
                          Error
                        </span>
                      )}
                      <span className="text-[10px] text-slate-400">
                        {new Date(log.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    </div>
                  </div>

                  {log.query && (
                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0">
                          Query / Search Text:
                        </span>
                        <span className="text-[10px] font-medium text-slate-500">
                          Telegram Input
                        </span>
                      </div>
                      <div className="font-mono text-slate-900 font-bold break-words text-[13px]">
                        "{log.query}"
                      </div>
                    </div>
                  )}

                  <div className="text-xs text-slate-700 bg-white p-2 rounded-xl border border-slate-100 flex items-start gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0 mt-0.5">
                      Bot Response:
                    </span>
                    <span className="line-clamp-3 text-slate-800 font-medium">
                      {log.response || log.matchedTitle || 'Handled'}
                    </span>
                  </div>

                  {/* Actions for Mobile */}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-100 flex-wrap gap-2">
                    <div className="flex items-center gap-1.5">
                      {(() => {
                        const isGrp = log.chatType === 'group' || log.chatType === 'supergroup' || Number(log.chatId) < 0 || String(log.chatId).startsWith('-');
                        return (
                          <button
                            id={`mobile-reply-log-${log.id}`}
                            type="button"
                            onClick={() => setSelectedLogForReply(log)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white transition-colors cursor-pointer shadow-2xs ${
                              isGrp ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-sky-600 hover:bg-sky-700'
                            }`}
                            title={isGrp ? `Reply into ${log.chatTitle || 'Telegram Group'}` : `Reply directly to ${log.userName || 'user'} in private chat`}
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>{isGrp ? '👥 Reply' : '💬 Reply'}</span>
                          </button>
                        );
                      })()}

                      {log.chatId && (
                        (() => {
                          const targetId = log.senderUserId || log.chatId;
                          const blocked = isTargetBlocked(log.chatId, log.senderUserId);
                          return (
                            <button
                              id={`mobile-block-log-${log.id}`}
                              type="button"
                              disabled={blockingChatId === String(targetId)}
                              onClick={() => handleToggleBlockAction(targetId, !blocked)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs border ${
                                blocked
                                  ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                              }`}
                              title={blocked ? 'Unblock this chat' : 'Block this chat from using the bot'}
                            >
                              {blocked ? (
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
                          );
                        })()
                      )}
                    </div>

                    {log.chatId && (
                      <span className="font-mono text-[10px] text-slate-400">
                        ID: {log.chatId}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* PC Desktop View: Full Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-100 font-bold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-6 py-3">Time</th>
                    <th className="px-6 py-3">Type</th>
                    <th className="px-6 py-3">User & Chat ID</th>
                    <th className="px-6 py-3">Message / Query</th>
                    <th className="px-6 py-3">Bot Action / Result</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-6 py-3.5 text-slate-500 text-[11px] whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit'
                        })}
                      </td>
                      <td className="px-6 py-3.5 whitespace-nowrap">
                        {log.type === 'incoming' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-50 text-sky-700">
                            <ArrowDownLeft className="w-3 h-3" /> Incoming Search
                          </span>
                        )}
                        {log.type === 'outgoing' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700">
                            <ArrowUpRight className="w-3 h-3" /> Auto Reply
                          </span>
                        )}
                        {log.type === 'broadcast' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-700">
                            <Bell className="w-3 h-3" /> Broadcast
                          </span>
                        )}
                        {log.type === 'system' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-50 text-purple-700">
                            ⚙️ System
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {log.chatId ? (
                            <div className="w-7 h-7 rounded-full shrink-0 overflow-hidden bg-slate-200 border border-slate-300 flex items-center justify-center">
                              {(() => {
                                const avatarUrl = getLogAvatar(log);
                                const fallbackAvatar = `/api/avatar/${log.senderUserId || log.chatId || 'user'}?name=${encodeURIComponent(log.userName || log.senderUserName || 'User')}`;
                                return (
                                  <img
                                    src={avatarUrl}
                                    alt={log.userName || 'User'}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                    onError={(e) => {
                                      const img = e.currentTarget as HTMLImageElement;
                                      if (!img.src.includes('/api/avatar/')) {
                                        img.src = fallbackAvatar;
                                      }
                                    }}
                                  />
                                );
                              })()}
                            </div>
                          ) : null}
                          <div>
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
                              <span>{log.userName || 'Subscriber'}</span>
                              {isTargetBlocked(log.chatId, log.senderUserId) && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                                  <Ban className="w-2.5 h-2.5" /> Blocked
                                </span>
                              )}
                              {(log.chatType === 'group' || log.chatType === 'supergroup' || Number(log.chatId) < 0 || String(log.chatId).startsWith('-') || log.chatTitle) && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200">
                                  👥 {log.chatTitle || 'Group'}
                                </span>
                              )}
                            </div>
                            {log.chatId && (
                              <div className="font-mono text-[10px] text-slate-400">{log.chatId}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-3.5 font-medium text-slate-800">
                        {log.query ? (
                          <div className="flex flex-col gap-1 items-start">
                            <span className="font-mono bg-slate-100 text-slate-900 font-bold px-2 py-0.5 rounded-md text-[11px]">
                              "{log.query}"
                            </span>
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/60">
                              <Flame className="w-2.5 h-2.5 text-amber-500 fill-amber-400" />
                              Firebase Firestore
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/60">
                            <Flame className="w-2.5 h-2.5 text-amber-500 fill-amber-400" />
                            Firebase
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-slate-700 max-w-sm">
                        <div className="font-medium line-clamp-2" title={log.response || log.matchedTitle || 'Handled'}>
                          {log.response || log.matchedTitle || 'Handled'}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 whitespace-nowrap">
                        {log.status === 'success' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            Found & Sent
                          </span>
                        )}
                        {log.status === 'not_found' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                            Not In DB
                          </span>
                        )}
                        {log.status === 'error' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                            Error
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {(() => {
                            const isGrp = log.chatType === 'group' || log.chatType === 'supergroup' || Number(log.chatId) < 0 || String(log.chatId).startsWith('-');
                            return (
                              <button
                                id={`table-reply-log-${log.id}`}
                                type="button"
                                onClick={() => setSelectedLogForReply(log)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white transition-colors shadow-2xs cursor-pointer ${
                                  isGrp ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-sky-600 hover:bg-sky-700'
                                }`}
                                title={isGrp ? `Reply into ${log.chatTitle || 'Telegram Group'}` : `Reply directly to ${log.userName || 'user'} in private chat`}
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                                <span>{isGrp ? '👥 Reply' : '💬 Reply'}</span>
                              </button>
                            );
                          })()}

                          {log.chatId && (
                            (() => {
                              const targetId = log.senderUserId || log.chatId;
                              const blocked = isTargetBlocked(log.chatId, log.senderUserId);
                              return (
                                <button
                                  id={`table-block-log-${log.id}`}
                                  type="button"
                                  disabled={blockingChatId === String(targetId)}
                                  onClick={() => handleToggleBlockAction(targetId, !blocked)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs border ${
                                    blocked
                                      ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                                  }`}
                                  title={blocked ? 'Unblock this chat' : 'Block this chat from using the bot'}
                                >
                                  {blocked ? (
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
                              );
                            })()
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Query Reply Modal for Telegram messaging */}
      {selectedLogForReply && (
        <QueryReplyModal
          log={selectedLogForReply}
          isOpen={Boolean(selectedLogForReply)}
          isBlocked={isTargetBlocked(selectedLogForReply.chatId, selectedLogForReply.senderUserId)}
          allowForwardGlobal={allowForwardGlobal}
          forwardDisabledChatIds={forwardDisabledChatIds}
          forwardEnabledChatIds={forwardEnabledChatIds}
          defaultGroupId={defaultGroupId}
          defaultGroupTitle={defaultGroupTitle}
          onClose={() => setSelectedLogForReply(null)}
          onToggleBlock={handleToggleBlockAction}
          onToggleForward={onToggleChatForward}
          onSendReply={handleSendReply}
        />
      )}
    </div>
  );
};
