import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Send,
  MessageSquare,
  Copy,
  Check,
  Sparkles,
  User,
  Clock,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  Link as LinkIcon,
  ChevronDown,
  ChevronUp,
  Ban,
  ShieldCheck,
  ShieldAlert,
  Forward,
  Lock
} from 'lucide-react';
import { BotSubscriber, BotLogItem } from '../types';

interface SubscriberChatModalProps {
  subscriber: BotSubscriber | null;
  isOpen: boolean;
  onClose: () => void;
  logs: BotLogItem[];
  allowForward?: boolean;
  onSendMessage: (
    subscriberId: string,
    payload: { message: string; photoUrl?: string; fileId?: string; buttonText?: string; buttonUrl?: string }
  ) => Promise<void>;
  onToggleBlock?: (id: string, blocked?: boolean) => Promise<void>;
  onToggleForward?: (id: string, allowForward: boolean) => Promise<void>;
}

export const SubscriberChatModal: React.FC<SubscriberChatModalProps> = ({
  subscriber,
  isOpen,
  onClose,
  logs,
  allowForward = true,
  onSendMessage,
  onToggleBlock,
  onToggleForward
}) => {
  const [messageText, setMessageText] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [fileId, setFileId] = useState('');
  const [buttonText, setButtonText] = useState('');
  const [buttonUrl, setButtonUrl] = useState('');
  const [showMediaOptions, setShowMediaOptions] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isBlocking, setIsBlocking] = useState(false);
  const [isTogglingForward, setIsTogglingForward] = useState(false);
  const [localBlocked, setLocalBlocked] = useState<boolean>(subscriber?.status === 'blocked');
  const [localAllowForward, setLocalAllowForward] = useState<boolean>(allowForward);
  const [copiedChatId, setCopiedChatId] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [dedicatedMessages, setDedicatedMessages] = useState<BotLogItem[]>([]);

  useEffect(() => {
    if (subscriber) {
      setLocalBlocked(subscriber.status === 'blocked');
    }
  }, [subscriber?.id, subscriber?.status]);

  useEffect(() => {
    setLocalAllowForward(allowForward);
  }, [allowForward, subscriber?.id]);

  const handleToggleBlock = async () => {
    if (!subscriber) return;
    setIsBlocking(true);
    try {
      const nextBlocked = !localBlocked;
      const res = await fetch(`/api/subscribers/${subscriber.id}/toggle-block`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blocked: nextBlocked })
      });
      const data = await res.json();
      if (data.success) {
        setLocalBlocked(data.isBlocked);
        if (onToggleBlock) {
          await onToggleBlock(subscriber.id, data.isBlocked);
        }
        setFeedback({
          type: 'success',
          text: data.isBlocked
            ? `🚫 ${subscriber.firstName} has been BLOCKED. Unblock hone tak bot koi movie nahi dega.`
            : `✅ ${subscriber.firstName} has been UNBLOCKED. Services normal ho gayi hain.`
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to update block status'
      });
    } finally {
      setIsBlocking(false);
    }
  };

  const handleToggleForward = async () => {
    if (!subscriber) return;
    setIsTogglingForward(true);
    try {
      const nextAllowed = !localAllowForward;
      const res = await fetch(`/api/subscribers/${encodeURIComponent(subscriber.id)}/toggle-forward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowForward: nextAllowed })
      });
      const data = await res.json();
      if (data.success) {
        setLocalAllowForward(data.allowForward);
        if (onToggleForward) {
          await onToggleForward(subscriber.id, data.allowForward);
        }
        setFeedback({
          type: 'success',
          text: data.allowForward
            ? `✅ Forward ON: ${subscriber.firstName} ab bot ke messages aur files forward kar sakta hai.`
            : `🔒 Forward OFF: ${subscriber.firstName} ab bot ke messages ya files forward/save nahi kar sakta.`
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to update forward status'
      });
    } finally {
      setIsTogglingForward(false);
    }
  };

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Fetch dedicated subscriber messages directly from server persistence
  const fetchSubscriberMessages = async () => {
    if (!subscriber) return;
    try {
      const res = await fetch(`/api/subscribers/${subscriber.id}/messages`);
      const data = await res.json();
      if (data.success && Array.isArray(data.messages)) {
        setDedicatedMessages(data.messages);
      }
    } catch (_) {}
  };

  useEffect(() => {
    if (isOpen && subscriber) {
      fetchSubscriberMessages();
      const pollTimer = setInterval(fetchSubscriberMessages, 4000);
      return () => clearInterval(pollTimer);
    }
  }, [isOpen, subscriber?.id, subscriber?.chatId]);

  // Combined logs for this specific subscriber (prioritizing dedicated server history)
  const subscriberLogs = dedicatedMessages.length > 0
    ? dedicatedMessages
    : subscriber
    ? logs
        .filter((l) => String(l.chatId) === String(subscriber.chatId))
        .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    : [];

  useEffect(() => {
    if (isOpen) {
      setMessageText('');
      setPhotoUrl('');
      setFileId('');
      setButtonText('');
      setButtonUrl('');
      setFeedback(null);
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 150);
    }
  }, [isOpen, subscriber]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [subscriberLogs.length]);

  if (!isOpen || !subscriber) return null;

  const isHarsh =
    String(subscriber.chatId) === '8270379920' ||
    subscriber.firstName.toLowerCase().includes('harsh');

  const handleCopyChatId = () => {
    navigator.clipboard.writeText(String(subscriber.chatId));
    setCopiedChatId(true);
    setTimeout(() => setCopiedChatId(false), 2000);
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!messageText.trim() && !fileId.trim()) || isSending) return;

    setIsSending(true);
    setFeedback(null);

    try {
      await onSendMessage(subscriber.id, {
        message: messageText.trim(),
        photoUrl: photoUrl.trim() || undefined,
        fileId: fileId.trim() || undefined,
        buttonText: buttonText.trim() || undefined,
        buttonUrl: buttonUrl.trim() || undefined
      });

      setFeedback({
        type: 'success',
        text: fileId.trim()
          ? `File delivered to ${subscriber.firstName} on Telegram!`
          : `Message delivered to ${subscriber.firstName} on Telegram!`
      });
      setMessageText('');
      setPhotoUrl('');
      setFileId('');
      setButtonText('');
      setButtonUrl('');
      setShowMediaOptions(false);
      fetchSubscriberMessages();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to deliver message to Telegram user'
      });
    } finally {
      setIsSending(false);
    }
  };

  const quickTemplates = [
    `🎬 Namaste ${subscriber.firstName}! Aapki requested movie/drama catalog me add ho gayi hai. Bot me search karein!`,
    `👋 Hello ${subscriber.firstName}! Aapko kaunsi movie ya web series chahiye? Mujhe naam batayein.`,
    `✅ New 1080p FHD links update kar diye gaye hain. Enjoy streaming!`,
    `🔥 Top trending movies aur series abhi available hain. Bot check karein!`
  ];

  return (
    <div
      id="subscriber-chat-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl max-w-xl w-full flex flex-col shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-3">
            <div className="relative shrink-0">
              {(() => {
                const avatarSrc = subscriber.photoUrl || `/api/avatar/${subscriber.chatId}?name=${encodeURIComponent(subscriber.firstName)}`;
                const fallbackSrc = `/api/avatar/${subscriber.chatId}?name=${encodeURIComponent(subscriber.firstName)}`;
                return (
                  <img
                    src={avatarSrc}
                    alt={subscriber.firstName}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-full object-cover border-2 border-white shadow-xs"
                    onError={(e) => {
                      const img = e.currentTarget as HTMLImageElement;
                      if (!img.src.includes('/api/avatar/')) {
                        img.src = fallbackSrc;
                      }
                    }}
                  />
                );
              })()}
              <span className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white ${localBlocked ? 'bg-rose-500' : 'bg-emerald-500'}`}></span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">{subscriber.firstName}</h3>
                {isHarsh && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold bg-sky-100 text-sky-800">
                    <Sparkles className="w-2.5 h-2.5 text-sky-600" />
                    Harsh
                  </span>
                )}
                {localBlocked ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                    Blocked 🚫
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    Active
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                {subscriber.username ? (
                  <span className="text-sky-600 font-medium">@{subscriber.username}</span>
                ) : (
                  <span>No username</span>
                )}
                <span>•</span>
                <button
                  type="button"
                  onClick={handleCopyChatId}
                  className="font-mono text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer bg-white px-1.5 py-0.2 rounded border border-slate-200"
                  title="Copy Telegram Chat ID"
                >
                  <span>Chat ID: {subscriber.chatId}</span>
                  {copiedChatId ? (
                    <Check className="w-2.5 h-2.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-2.5 h-2.5 text-slate-400" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            <button
              type="button"
              id="modal-toggle-forward-btn"
              onClick={handleToggleForward}
              disabled={isTogglingForward}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs disabled:opacity-50 border ${
                localAllowForward
                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                  : 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300'
              }`}
              title={
                localAllowForward
                  ? 'Forward ON: Click karke is chat me forward OFF karein'
                  : 'Forward OFF: Click karke is chat me forward ON karein'
              }
            >
              {localAllowForward ? (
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
              id="modal-toggle-block-btn"
              onClick={handleToggleBlock}
              disabled={isBlocking}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs disabled:opacity-50 ${
                localBlocked
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
              }`}
              title={localBlocked ? 'Unblock this user so they can access movies' : 'Block this chat so bot sends unblock contact message'}
            >
              {localBlocked ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{isBlocking ? 'Updating...' : 'Unblock Chat'}</span>
                </>
              ) : (
                <>
                  <Ban className="w-3.5 h-3.5 text-rose-600" />
                  <span>{isBlocking ? 'Updating...' : 'Block Chat'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              id="close-chat-modal-btn"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Status Notice Banner */}
        {localBlocked ? (
          <div className="bg-rose-50/90 border-b border-rose-200 px-5 py-2.5 flex items-center justify-between text-xs text-rose-900 animate-in fade-in">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <div>
                <span className="font-bold">Chat Blocked: </span>
                <span>Jab ye user message bhejega to bot unblock karwane ke liye owner (<b>@movie8u</b>, <b>@DETFLIX_Tv</b>) ka message bhejega.</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleBlock}
              disabled={isBlocking}
              className="text-[11px] font-bold text-rose-700 underline hover:text-rose-900 shrink-0 cursor-pointer ml-3"
            >
              Unblock Now
            </button>
          </div>
        ) : !localAllowForward ? (
          <div className="bg-amber-50 border-b border-amber-200 px-5 py-2.5 flex items-center justify-between text-xs text-amber-950 animate-in fade-in">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-700 shrink-0" />
              <div>
                <span className="font-bold">Forward OFF (Protected): </span>
                <span>Is chat ke messages aur files ko user Telegram par forward ya save nahi kar sakta.</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleForward}
              disabled={isTogglingForward}
              className="text-[11px] font-bold text-amber-800 underline hover:text-amber-950 shrink-0 cursor-pointer ml-3"
            >
              Turn ON
            </button>
          </div>
        ) : (
          <div className="bg-sky-50/70 border-b border-sky-100 px-5 py-2 flex items-center justify-between text-xs text-sky-800">
            <div className="flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-sky-600" />
              <span className="font-semibold">Direct 1-on-1 Message:</span>
              <span>Ye message sirf is subscriber ke Telegram chat me deliver hoga</span>
            </div>
            <span className="text-[10px] font-medium px-2 py-0.5 bg-sky-100/80 rounded-full text-sky-700">
              Telegram Bot API
            </span>
          </div>
        )}

        {/* Conversation / Logs History Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-slate-50/40 min-h-[180px] max-h-[280px]">
          {subscriberLogs.length === 0 ? (
            <div className="text-center py-6">
              <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2">
                <MessageSquare className="w-5 h-5" />
              </div>
              <p className="text-xs font-semibold text-slate-600">No previous direct messages yet</p>
              <p className="text-[11px] text-slate-400 max-w-xs mx-auto mt-0.5">
                Type a message below to send your first direct message to {subscriber.firstName} on Telegram.
              </p>
            </div>
          ) : (
            subscriberLogs.map((log) => {
              const isOutgoing = log.type === 'outgoing' || log.type === 'broadcast';
              return (
                <div
                  key={log.id}
                  className={`flex items-end gap-2 ${isOutgoing ? 'justify-end' : 'justify-start'}`}
                >
                  {!isOutgoing && (
                    <div className="w-7 h-7 rounded-full shrink-0 overflow-hidden bg-slate-200 border border-slate-300 flex items-center justify-center">
                      {(() => {
                        const avatarSrc = subscriber.photoUrl || `/api/avatar/${subscriber.chatId}?name=${encodeURIComponent(subscriber.firstName)}`;
                        const fallbackSrc = `/api/avatar/${subscriber.chatId}?name=${encodeURIComponent(subscriber.firstName)}`;
                        return (
                          <img
                            src={avatarSrc}
                            alt={subscriber.firstName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              const img = e.currentTarget as HTMLImageElement;
                              if (!img.src.includes('/api/avatar/')) {
                                img.src = fallbackSrc;
                              }
                            }}
                          />
                        );
                      })()}
                    </div>
                  )}

                  <div className={`flex flex-col ${isOutgoing ? 'items-end' : 'items-start'} max-w-[85%]`}>
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-400 mb-1 px-1">
                      <span>{isOutgoing ? '🤖 Bot / Admin' : `👤 ${log.userName || subscriber.firstName}`}</span>
                      <span>•</span>
                      <Clock className="w-2.5 h-2.5" />
                      <span>{new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>

                    <div
                      className={`rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs leading-relaxed ${
                        isOutgoing
                          ? 'bg-sky-600 text-white rounded-br-xs'
                          : 'bg-white text-slate-800 border border-slate-200 rounded-bl-xs'
                      }`}
                    >
                      {!isOutgoing && (
                        <div className="font-semibold text-sky-600 mb-0.5 text-[11px]">
                          Query: {log.query}
                        </div>
                      )}
                      <div className="whitespace-pre-wrap break-words">
                        {isOutgoing ? log.response || log.query : log.response || 'Searched catalog'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Quick Suggestion Templates */}
        <div className="px-4 py-2 bg-white border-t border-slate-100">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-sky-500" /> Quick Message Suggestions:
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {quickTemplates.map((tpl, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setMessageText(tpl)}
                className="text-[11px] font-medium bg-slate-100 hover:bg-sky-50 hover:text-sky-700 text-slate-700 px-2.5 py-1 rounded-lg shrink-0 transition-colors border border-slate-200/60 cursor-pointer text-left"
              >
                {tpl.length > 35 ? tpl.substring(0, 35) + '...' : tpl}
              </button>
            ))}
          </div>
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`px-4 py-2.5 mx-4 my-1 rounded-xl text-xs flex items-center gap-2 border ${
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
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Composer Form */}
        <form onSubmit={handleSend} className="p-4 bg-white border-t border-slate-200 space-y-3">
          <div>
            <textarea
              id="direct-message-textarea"
              rows={3}
              required={!fileId.trim()}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder={`Write message to ${subscriber.firstName} (HTML supported: <b>bold</b>, <i>italic</i>, links)...`}
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500 bg-slate-50 focus:bg-white resize-none"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
            />
          </div>

          {/* Optional Media / Button Toggle */}
          <div>
            <button
              type="button"
              id="toggle-media-options-btn"
              onClick={() => setShowMediaOptions(!showMediaOptions)}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 hover:text-sky-600 cursor-pointer transition-colors"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Attach Image, File ID or Inline Button (Optional)</span>
              {showMediaOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {showMediaOptions && (
              <div className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Photo URL (Optional)
                  </label>
                  <input
                    id="direct-message-photo-input"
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
                    id="direct-message-file-id-input"
                    type="text"
                    value={fileId}
                    onChange={(e) => setFileId(e.target.value)}
                    placeholder="e.g. BQACAgUAAxkBAAIyZ2... (File ID daalne par user ko ye file send hogi)"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white font-mono"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Button Text
                    </label>
                    <input
                      id="direct-message-button-text-input"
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
                      id="direct-message-button-url-input"
                      type="url"
                      value={buttonUrl}
                      onChange={(e) => setButtonUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-between pt-1">
            <div className="text-[11px] text-slate-400">
              Press <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px]">Enter</kbd> to send, <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px]">Shift+Enter</kbd> for new line
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                id="send-direct-message-btn"
                disabled={isSending || (!messageText.trim() && !fileId.trim())}
                className="px-4 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSending ? 'Sending...' : `Send to ${subscriber.firstName}`}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
