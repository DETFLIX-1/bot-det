import React, { useState, useEffect } from 'react';
import {
  X,
  Send,
  MessageSquare,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  ChevronDown,
  ChevronUp,
  User,
  Users,
  Copy,
  Check,
  Radio,
  Ban,
  ShieldCheck,
  ShieldAlert,
  Forward,
  Lock
} from 'lucide-react';
import { BotLogItem } from '../types';

interface QueryReplyModalProps {
  log: BotLogItem | null;
  isOpen: boolean;
  isBlocked?: boolean;
  allowForwardGlobal?: boolean;
  forwardDisabledChatIds?: string[];
  forwardEnabledChatIds?: string[];
  defaultGroupId?: string | number;
  defaultGroupTitle?: string;
  onClose: () => void;
  onToggleBlock?: (chatId: string, blocked?: boolean) => Promise<void>;
  onToggleForward?: (chatId: string, allowForward: boolean) => Promise<void>;
  onSendReply: (payload: {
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
  }) => Promise<void>;
}

export const QueryReplyModal: React.FC<QueryReplyModalProps> = ({
  log,
  isOpen,
  isBlocked = false,
  allowForwardGlobal = true,
  forwardDisabledChatIds = [],
  forwardEnabledChatIds = [],
  defaultGroupId = -1003817376730,
  defaultGroupTitle = 'DETFLIX - GROUP - all movie series anime',
  onClose,
  onToggleBlock,
  onToggleForward,
  onSendReply
}) => {
  const [message, setMessage] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [fileId, setFileId] = useState('');
  const [buttonText, setButtonText] = useState('');
  const [buttonUrl, setButtonUrl] = useState('');
  const [showMediaOptions, setShowMediaOptions] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Group is ALWAYS the primary target per user request ("group me reply hona chahiye chat me nahi")
  const [sendTarget, setSendTarget] = useState<'group' | 'direct'>('group');

  // Resolve group chat ID & group title
  const isOriginalChatGroup = Boolean(
    log && (
      log.chatType === 'group' ||
      log.chatType === 'supergroup' ||
      Number(log.chatId) < 0 ||
      String(log.chatId).startsWith('-') ||
      log.chatTitle
    )
  );

  const activeGroupChatId = isOriginalChatGroup && log?.chatId
    ? log.chatId
    : defaultGroupId;

  const activeGroupTitle = isOriginalChatGroup && log?.chatTitle
    ? log.chatTitle
    : defaultGroupTitle;

  // Direct user info
  const directUserId = log?.senderUserId || (!isOriginalChatGroup ? log?.chatId : undefined);
  const rawUserName = log?.senderUserName || log?.userName || 'Member';

  const [localBlocked, setLocalBlocked] = useState<boolean>(isBlocked);
  const [isBlocking, setIsBlocking] = useState(false);
  const [isTogglingForward, setIsTogglingForward] = useState(false);

  useEffect(() => {
    setLocalBlocked(isBlocked);
  }, [isBlocked, log?.id]);

  const computeForwardAllowed = (targetId?: string | number): boolean => {
    const idStr = targetId !== undefined && targetId !== null ? String(targetId).trim() : '';
    if (idStr && forwardEnabledChatIds.includes(idStr)) return true;
    if (idStr && forwardDisabledChatIds.includes(idStr)) return false;
    return allowForwardGlobal;
  };

  const handleToggleForwardAction = async (targetChatId: string | number, currentAllowed: boolean) => {
    if (!targetChatId) return;
    setIsTogglingForward(true);
    try {
      const nextAllowed = !currentAllowed;
      const res = await fetch('/api/chats/forward', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: String(targetChatId), allowForward: nextAllowed })
      });
      const data = await res.json();
      if (data.success) {
        if (onToggleForward) {
          await onToggleForward(String(targetChatId), data.allowForward);
        }
        setFeedback({
          type: 'success',
          text: data.allowForward
            ? `✅ Forward ON: Is chat me ab users messages/files forward kar sakte hain.`
            : `🔒 Forward OFF: Is chat me ab users messages/files forward ya save nahi kar sakte.`
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to update forward state'
      });
    } finally {
      setIsTogglingForward(false);
    }
  };

  const handleToggleBlockAction = async () => {
    if (!log) return;
    const targetChat = directUserId || log.chatId;
    if (!targetChat) return;
    setIsBlocking(true);
    try {
      const nextBlocked = !localBlocked;
      const res = await fetch('/api/chats/block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: String(targetChat), blocked: nextBlocked })
      });
      const data = await res.json();
      if (data.success) {
        setLocalBlocked(data.isBlocked);
        if (onToggleBlock) {
          await onToggleBlock(String(targetChat), data.isBlocked);
        }
        setFeedback({
          type: 'success',
          text: data.isBlocked
            ? `🚫 Chat has been BLOCKED. Bot will now send unblock contact message (@movie8u, @DETFLIX_Tv).`
            : `✅ Chat has been UNBLOCKED. Normal operations restored.`
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to update block state'
      });
    } finally {
      setIsBlocking(false);
    }
  };

  useEffect(() => {
    if (isOpen && log) {
      const q = log.query?.trim() || '';
      const u = rawUserName;

      // Smart target default: if message came from group, reply in group; otherwise reply direct to user
      if (isOriginalChatGroup) {
        setSendTarget('group');
      } else {
        setSendTarget('direct');
      }

      if (q) {
        if (isOriginalChatGroup) {
          setMessage(`🎬 Hello ${u}! Aapki requested title "${q}" catalog me add ho gayi hai.\n\nAap bot (@allmovie8u_bot) me search karke direct download links pa sakte hain!`);
        } else {
          setMessage(`🎬 Hello ${u}! Aapki requested title "${q}" catalog me add ho gayi hai.\n\nAap yahan bot me movie search karke direct download links pa sakte hain!`);
        }
      } else {
        setMessage(`👋 Hello ${u}! Aapki request hamare paas pahunch gayi hai. Hamare catalog me check karein!`);
      }

      setFeedback(null);
      setPhotoUrl('');
      setFileId('');
      setButtonText('');
      setButtonUrl('');
      setShowMediaOptions(false);
    }
  }, [isOpen, log, rawUserName]);

  if (!isOpen || !log) return null;

  // Determine current effective destination
  const effectiveChatId = sendTarget === 'group' ? activeGroupChatId : (directUserId || log.chatId);
  const effectiveDestinationName = sendTarget === 'group' ? activeGroupTitle : rawUserName;
  const effectiveForwardAllowed = computeForwardAllowed(effectiveChatId);

  const handleCopyChatId = () => {
    navigator.clipboard.writeText(String(effectiveChatId));
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!message.trim() && !fileId.trim()) || isSending || !effectiveChatId) return;

    setIsSending(true);
    setFeedback(null);

    try {
      // Check if messageId is safe to reply to (only if the query was in this same group)
      const canReplyToMessage = Boolean(
        sendTarget === 'group' &&
        isOriginalChatGroup &&
        String(log.chatId) === String(activeGroupChatId) &&
        log.messageId
      );

      const canUseThread = Boolean(
        sendTarget === 'group' &&
        isOriginalChatGroup &&
        String(log.chatId) === String(activeGroupChatId) &&
        log.messageThreadId
      );

      await onSendReply({
        chatId: effectiveChatId,
        userName: rawUserName,
        query: log.query || '',
        message: message.trim(),
        photoUrl: photoUrl.trim() || undefined,
        fileId: fileId.trim() || undefined,
        buttonText: buttonText.trim() || undefined,
        buttonUrl: buttonUrl.trim() || undefined,
        replyToMessageId: canReplyToMessage ? Number(log.messageId) : undefined,
        messageThreadId: canUseThread ? Number(log.messageThreadId) : undefined,
        chatTitle: sendTarget === 'group' ? String(activeGroupTitle) : undefined
      });

      const destLabel = sendTarget === 'group'
        ? `Telegram Group "${activeGroupTitle}"`
        : `user ${rawUserName}`;

      setFeedback({
        type: 'success',
        text: `✅ Reply message successfully posted in ${destLabel}!`
      });

      setTimeout(() => {
        onClose();
      }, 1300);
    } catch (err: any) {
      console.error('[Reply error]:', err);
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to deliver reply to Telegram'
      });
    } finally {
      setIsSending(false);
    }
  };

  const quickTemplates = [
    {
      label: '🎬 Movie Added (Group)',
      text: `🎬 Hello ${rawUserName}! "${log.query || 'Movie'}" catalog me upload kar di gayi hai. Direct download links ke liye bot (@allmovie8u_bot) check karein!`
    },
    {
      label: '✅ Links Updated',
      text: `✅ ${rawUserName}, "${log.query || 'Title'}" ke sabhi 480p, 720p aur 1080p FHD download links active hain!`
    },
    {
      label: '⏳ Uploading Soon',
      text: `🙏 Hello ${rawUserName}! "${log.query || 'Ye title'}" jald hi group & catalog me upload ho jayega, stay tuned!`
    },
    {
      label: '🔍 Sahi Spelling',
      text: `ℹ️ Hello ${rawUserName}! Kripya film ka sahi naam/spelling likhein ya bot me /years command se browse karein.`
    }
  ];

  return (
    <div
      id="query-reply-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl max-w-xl w-full flex flex-col shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/90">
          <div className="flex items-center gap-3">
            <div className="relative w-10 h-10 rounded-full overflow-hidden bg-slate-200 border border-slate-300 shadow-xs shrink-0 flex items-center justify-center">
              {(() => {
                const targetUserId = log.senderUserId || log.chatId;
                const avatarSrc = log.photoUrl || `/api/avatar/${targetUserId || 'user'}?name=${encodeURIComponent(rawUserName)}`;
                const fallbackAvatar = `/api/avatar/${targetUserId || 'user'}?name=${encodeURIComponent(rawUserName)}`;
                return (
                  <img
                    src={avatarSrc}
                    alt={rawUserName}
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
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-slate-900">
                  {sendTarget === 'group' ? `Reply in Group: ${activeGroupTitle}` : `Reply to ${rawUserName}`}
                </h3>
                {sendTarget === 'group' ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                    <Users className="w-3 h-3 text-indigo-600" />
                    Telegram Group
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    Direct User Chat
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                <span className="font-semibold text-slate-700 flex items-center gap-1">
                  <User className="w-3 h-3 text-slate-400" />
                  User: {rawUserName}
                </span>
                <span>•</span>
                <button
                  type="button"
                  onClick={handleCopyChatId}
                  className="font-mono text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer bg-white px-1.5 py-0.2 rounded border border-slate-200"
                  title="Copy Target Chat ID"
                >
                  <span>Chat ID: {effectiveChatId}</span>
                  {copiedId ? (
                    <Check className="w-2.5 h-2.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-2.5 h-2.5 text-slate-400" />
                  )}
                </button>
                <span>•</span>
                <span>{new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            <button
              type="button"
              id="reply-modal-toggle-forward-btn"
              onClick={() => handleToggleForwardAction(effectiveChatId, effectiveForwardAllowed)}
              disabled={isTogglingForward}
              title={
                effectiveForwardAllowed
                  ? 'Forward ON: Click karke is chat me forward OFF karein'
                  : 'Forward OFF: Click karke is chat me forward ON karein'
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer border disabled:opacity-50 ${
                effectiveForwardAllowed
                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                  : 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300'
              }`}
            >
              {effectiveForwardAllowed ? (
                <>
                  <Forward className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{isTogglingForward ? 'Updating...' : 'Forward: ON'}</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 text-amber-700" />
                  <span>{isTogglingForward ? 'Updating...' : 'Forward: OFF'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              id="modal-toggle-block-chat-btn"
              onClick={handleToggleBlockAction}
              disabled={isBlocking}
              title={localBlocked ? 'Unblock this chat' : 'Block this chat from using the bot'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer ${
                localBlocked
                  ? 'bg-rose-600 hover:bg-rose-700 text-white animate-pulse'
                  : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
              }`}
            >
              {localBlocked ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-white" />
                  <span>Unblock Chat</span>
                </>
              ) : (
                <>
                  <Ban className="w-3.5 h-3.5 text-rose-600" />
                  <span>Block Chat</span>
                </>
              )}
            </button>

            <button
              type="button"
              id="close-reply-modal-btn"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Blocked Status Banner */}
        {localBlocked && (
          <div className="bg-rose-600 text-white px-5 py-2.5 text-xs flex items-center justify-between gap-3 shadow-inner">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 text-amber-300 animate-bounce" />
              <span>
                <b>Chat is Currently Blocked:</b> Bot will reject their queries and send unblock contact message to <b>@movie8u</b> & <b>@DETFLIX_Tv</b>.
              </span>
            </div>
            <button
              type="button"
              onClick={handleToggleBlockAction}
              disabled={isBlocking}
              className="px-2.5 py-1 bg-white text-rose-700 font-bold rounded-lg text-[11px] hover:bg-rose-50 cursor-pointer shrink-0 shadow-2xs"
            >
              Unblock Now
            </button>
          </div>
        )}

        {/* Forward OFF Notice Banner */}
        {!effectiveForwardAllowed && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-950 px-5 py-2 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0 text-amber-700" />
              <span>
                <b>Forward OFF (Protected):</b> Is chat me bot dwara bheje gaye messages aur files ko Telegram users forward ya save nahi kar sakte.
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleToggleForwardAction(effectiveChatId, effectiveForwardAllowed)}
              disabled={isTogglingForward}
              className="px-2.5 py-1 bg-white text-amber-900 border border-amber-300 font-bold rounded-lg text-[11px] hover:bg-amber-100 cursor-pointer shrink-0"
            >
              Turn ON
            </button>
          </div>
        )}

        {/* Primary Destination Switcher - Explicitly defaults to GROUP as requested */}
        <div className="px-5 py-2.5 bg-gradient-to-r from-indigo-50 to-sky-50 border-b border-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-indigo-950 font-bold text-[11px]">Send Reply To:</span>
            <span className="text-[10px] text-indigo-700 font-medium">
              ({sendTarget === 'group' ? 'Message will post in Telegram Group' : 'Message will go to Private Chat'})
            </span>
          </div>

          <div className="flex items-center gap-1 bg-white p-0.5 rounded-xl border border-indigo-200 shadow-2xs">
            <button
              type="button"
              id="reply-target-group-btn"
              onClick={() => setSendTarget('group')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                sendTarget === 'group'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{isOriginalChatGroup ? '👥 Group Reply (Quotes message)' : '👥 Send to Group'}</span>
            </button>

            {directUserId && (
              <button
                type="button"
                id="reply-target-direct-btn"
                onClick={() => setSendTarget('direct')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  sendTarget === 'direct'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                <span>{isOriginalChatGroup ? `👤 Private DM (${rawUserName})` : '💬 Direct Reply (1-on-1)'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Group Confirmation Banner */}
        {sendTarget === 'group' && (
          <div className="px-5 py-2 bg-indigo-600 text-white text-[11px] font-semibold flex items-center justify-between gap-2 shadow-inner">
            <div className="flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-indigo-200 shrink-0" />
              <span>
                Posting in Telegram Group: <b>{activeGroupTitle}</b>
                {isOriginalChatGroup && log.messageId && (
                  <span className="ml-1.5 opacity-90 underline underline-offset-2">
                    (Replying to Message #{log.messageId})
                  </span>
                )}
              </span>
            </div>
            <span className="text-[10px] bg-indigo-500/80 px-2 py-0.5 rounded-full font-mono">
              ID: {activeGroupChatId}
            </span>
          </div>
        )}

        {/* User Query Context Card */}
        {log.query ? (
          <div className="bg-sky-50/80 border-b border-sky-100 px-5 py-3 flex items-start gap-2.5">
            <MessageSquare className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0 text-xs">
              <span className="font-bold text-sky-950 uppercase text-[10px] tracking-wider block">
                User Searched / Requested:
              </span>
              <div className="font-mono text-sky-900 font-bold text-sm mt-0.5 break-words">
                "{log.query}"
              </div>
            </div>
            {log.status === 'not_found' && (
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 shrink-0">
                Not Found In Catalog
              </span>
            )}
          </div>
        ) : null}

        {/* Quick Suggestion Pills */}
        <div className="px-5 py-2.5 bg-white border-b border-slate-100">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-sky-500" /> Quick Reply Suggestions:
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {quickTemplates.map((tpl, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setMessage(tpl.text)}
                className="text-[11px] font-semibold bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 px-2.5 py-1 rounded-lg shrink-0 transition-colors border border-slate-200 cursor-pointer"
              >
                {tpl.label}
              </button>
            ))}
          </div>
        </div>

        {/* Feedback Alert */}
        {feedback && (
          <div
            className={`px-4 py-2.5 mx-5 mt-3 rounded-xl text-xs flex items-center gap-2 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="flex-1 font-medium">{feedback.text}</span>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSend} className="p-5 space-y-4">
          <div>
            <label htmlFor="reply-message-text" className="block text-xs font-bold text-slate-800 mb-1">
              {sendTarget === 'group'
                ? `Message Content (Will be sent to Telegram Group: ${activeGroupTitle})`
                : `Message Content (Will be sent privately to ${rawUserName})`}
            </label>
            <textarea
              id="reply-message-text"
              rows={4}
              required={!fileId.trim()}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Type your reply message..."
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 focus:bg-white resize-none"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
            />
          </div>

          {/* Optional Attachments: Photo, File ID & Inline Button */}
          <div>
            <button
              type="button"
              id="reply-toggle-media-btn"
              onClick={() => setShowMediaOptions(!showMediaOptions)}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 hover:text-indigo-600 cursor-pointer transition-colors"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Attach Image, File ID or Inline Button (Optional)</span>
              {showMediaOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {showMediaOptions && (
              <div className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs animate-in fade-in duration-100">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Photo URL (Optional)
                  </label>
                  <input
                    id="reply-photo-url-input"
                    type="url"
                    value={photoUrl}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                    placeholder="https://images.unsplash.com/... or poster URL"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Telegram File ID (Optional)
                  </label>
                  <input
                    id="reply-file-id-input"
                    type="text"
                    value={fileId}
                    onChange={(e) => setFileId(e.target.value)}
                    placeholder="e.g. BQACAgUAAxkBAAIyZ2... (File ID daalne par ye file send hogi)"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white font-mono"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Button Text
                    </label>
                    <input
                      id="reply-button-text-input"
                      type="text"
                      value={buttonText}
                      onChange={(e) => setButtonText(e.target.value)}
                      placeholder="e.g. 📥 Watch Movie"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Button URL
                    </label>
                    <input
                      id="reply-button-url-input"
                      type="url"
                      value={buttonUrl}
                      onChange={(e) => setButtonUrl(e.target.value)}
                      placeholder="https://t.me/... or download link"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Action Footer */}
          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <div className="text-[11px] text-slate-400">
              Press <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px]">Enter</kbd> to send
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                id="send-reply-to-user-btn"
                disabled={isSending || (!message.trim() && !fileId.trim())}
                className={`px-4 py-2 text-xs font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer ${
                  sendTarget === 'group'
                    ? 'bg-indigo-600 hover:bg-indigo-700'
                    : 'bg-sky-600 hover:bg-sky-700'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {isSending
                    ? 'Sending Reply...'
                    : sendTarget === 'group'
                    ? 'Send Reply to Group'
                    : `Send Reply to ${rawUserName}`}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
