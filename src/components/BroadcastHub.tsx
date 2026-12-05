import React, { useState } from 'react';
import {
  Bell,
  Send,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  ExternalLink,
  Sparkles,
  Users,
  ArrowUpRight,
  FileText,
  BarChart2,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Vote,
  Trash2
} from 'lucide-react';
import { BroadcastNotification, BotSubscriber, PollVote } from '../types';

interface BroadcastHubProps {
  broadcasts: BroadcastNotification[];
  subscribers: BotSubscriber[];
  onSendBroadcast: (data: {
    title: string;
    message: string;
    photoUrl?: string;
    buttonText?: string;
    buttonUrl?: string;
    fileId?: string;
    isPoll?: boolean;
    pollOptions?: string[];
  }) => Promise<void>;
  onDeleteBroadcast?: (id: string) => Promise<void>;
  isConnected: boolean;
}

export const BroadcastHub: React.FC<BroadcastHubProps> = ({
  broadcasts,
  subscribers,
  onSendBroadcast,
  onDeleteBroadcast,
  isConnected
}) => {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [fileId, setFileId] = useState('');
  const [buttonText, setButtonText] = useState('📥 Download Now');
  const [buttonUrl, setButtonUrl] = useState('https://t.me/movie8u');
  const [includeButton, setIncludeButton] = useState(false);
  const [includePhoto, setIncludePhoto] = useState(false);
  const [includeFile, setIncludeFile] = useState(false);

  // Poll state (clean option texts, no 1,2 number prefix)
  const [isPoll, setIsPoll] = useState(false);
  const [pollOption1, setPollOption1] = useState('🔥 Pushpa 2: The Rule (Hindi)');
  const [pollOption2, setPollOption2] = useState('🍿 Stree 2: Sarkate Ka Aatank');

  // Poll chats selection state in history: map of broadcastId -> selected optionIndex (0 or 1)
  const [selectedPollButton, setSelectedPollButton] = useState<Record<string, number>>({});
  // Expand/collapse for poll details in history table
  const [expandedPolls, setExpandedPolls] = useState<Record<string, boolean>>({});
  // Copied chat ID feedback
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Delete confirmation modal / inline state
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [isSending, setIsSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeSubscribers = subscribers.filter((s) => s.status === 'active');

  const templates = [
    {
      label: '📊 Interactive Poll (2 Buttons)',
      title: '📊 Next Weekend Special Release Poll!',
      message: 'Namaste sabhi users! Agle weekend aap konsi movie sabse pehle dekhna chahte hain? Niche diye gaye button par click karke apna vote dein:',
      isPoll: true,
      opt1: '🔥 Pushpa 2: The Rule (Hindi)',
      opt2: '🍿 Stree 2: Sarkate Ka Aatank',
      btnText: '📢 Join Main Channel',
      btnUrl: 'https://t.me/movie8u'
    },
    {
      label: '📁 File / Video Broadcast',
      title: '📁 New Direct File Available!',
      message: 'Namaste! Yeh document/video direct Telegram storage bot se deliver kiya gaya hai. Download ya stream karke enjoy karein!',
      includeFile: true,
      fileId: 'BAACAgUAAxkBAAI...'
    },
    {
      label: '🔥 New Movie Alert',
      title: '🔥 New Release: Stree 2: Sarkate Ka Aatank (2024)',
      message: 'Namaste sabhi ko! Stree 2 ab hamare bot me 480p, 720p, aur 1080p print me available hai.\n\nDirect download link pane ke liye bot me "Stree 2" type karein ya niche diye button par click karein!',
      btnText: '📥 Download Stree 2',
      btnUrl: 'https://t.me/movie8u'
    },
    {
      label: '⛩️ Anime Release Alert',
      title: '⛩️ New Anime: Solo Leveling & Jujutsu Kaisen',
      message: 'Anime lovers ke liye nayi episodes Hindi Dubbed aur Japanese audio with English subtitles me upload ho chuki hain!\n\nBot me "Solo Leveling" ya "Jujutsu Kaisen" likhein aur fast download karein.',
      btnText: '⛩️ Watch Anime',
      btnUrl: 'https://t.me/movie8u'
    },
    {
      label: '🇰🇷 K-Drama Alert',
      title: '💖 Trending K-Drama: Squid Game 2 & Queen of Tears',
      message: 'Latest Korean Dramas multi-audio Hindi Dubbed print me available hain! Binge-watch all episodes directly without ads.',
      btnText: '🇰🇷 Download K-Drama',
      btnUrl: 'https://t.me/movie8u'
    }
  ];

  const handleApplyTemplate = (tmpl: any) => {
    setTitle(tmpl.title);
    setMessage(tmpl.message);
    if (tmpl.isPoll) {
      setIsPoll(true);
      setPollOption1(tmpl.opt1 || 'Pushpa 2: The Rule');
      setPollOption2(tmpl.opt2 || 'Stree 2: Sarkate Ka Aatank');
    } else {
      setIsPoll(false);
    }
    if (tmpl.includeFile) {
      setIncludeFile(true);
      setFileId(tmpl.fileId || '');
    } else {
      setIncludeFile(false);
    }
    if (tmpl.btnText && tmpl.btnUrl) {
      setButtonText(tmpl.btnText);
      setButtonUrl(tmpl.btnUrl);
      setIncludeButton(true);
    } else {
      setIncludeButton(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      setStatusMsg({ type: 'error', text: 'Title and message are required.' });
      return;
    }

    if (includeFile && !fileId.trim()) {
      setStatusMsg({ type: 'error', text: 'Kripya Telegram File ID enter karein.' });
      return;
    }

    if (isPoll && (!pollOption1.trim() || !pollOption2.trim())) {
      setStatusMsg({ type: 'error', text: 'Poll ke liye Button 1 aur Button 2 dono required hain.' });
      return;
    }

    if (activeSubscribers.length === 0) {
      setStatusMsg({
        type: 'error',
        text: 'No subscribers found yet. Users must start your Telegram bot to receive notifications.'
      });
      return;
    }

    setIsSending(true);
    setStatusMsg(null);

    try {
      const pollOptions = isPoll ? [pollOption1.trim(), pollOption2.trim()] : undefined;

      await onSendBroadcast({
        title: title.trim(),
        message: message.trim(),
        photoUrl: includePhoto && photoUrl.trim() ? photoUrl.trim() : undefined,
        fileId: includeFile && fileId.trim() ? fileId.trim() : undefined,
        buttonText: includeButton && buttonText.trim() ? buttonText.trim() : undefined,
        buttonUrl: includeButton && buttonUrl.trim() ? buttonUrl.trim() : undefined,
        isPoll,
        pollOptions
      });

      setStatusMsg({
        type: 'success',
        text: isPoll
          ? `Interactive Poll broadcast successfully sent to ${activeSubscribers.length} subscribers & saved to Firebase!`
          : includeFile
          ? `File (Document/Video) broadcast successfully sent to ${activeSubscribers.length} subscribers & saved to Firebase!`
          : `Broadcast notification successfully sent to ${activeSubscribers.length} subscribers & saved to Firebase!`
      });

      // Clear form
      setTitle('');
      setMessage('');
      setPhotoUrl('');
      setFileId('');
      setIsPoll(false);
      setIncludeFile(false);
      setTimeout(() => setStatusMsg(null), 5000);
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err.message || 'Failed to send broadcast.'
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleCopyChatId = (id: string | number) => {
    navigator.clipboard.writeText(String(id));
    setCopiedId(String(id));
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Delete broadcast handler with Firebase deletion
  const handleDelete = async (id: string) => {
    if (!onDeleteBroadcast) return;
    setIsDeleting(true);
    try {
      await onDeleteBroadcast(id);
      setDeleteConfirmId(null);
      setStatusMsg({
        type: 'success',
        text: 'Broadcast notification history aur Firebase se successfully delete ho gaya!'
      });
      setTimeout(() => setStatusMsg(null), 4000);
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err.message || 'Failed to delete broadcast.'
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // Test vote on a poll broadcast from UI (helps test instant voting breakdown)
  const handleTestVote = async (broadcastId: string, optionIndex: number) => {
    try {
      const randomChatId = Math.floor(100000000 + Math.random() * 900000000);
      const testNames = ['Aman Verma', 'Pooja Sharma', 'Vikram Singh', 'Rohit Patel', 'Sneha Roy'];
      const randomName = testNames[Math.floor(Math.random() * testNames.length)];
      const randomUsername = `@${randomName.toLowerCase().replace(' ', '_')}`;

      await fetch(`/api/broadcasts/${broadcastId}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          optionIndex,
          chatId: randomChatId,
          userName: randomName,
          username: randomUsername
        })
      });

      window.location.reload();
    } catch (e) {
      console.error('Test vote error:', e);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner / Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="p-3 rounded-xl bg-amber-50 text-amber-600">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xl font-bold text-slate-900">{activeSubscribers.length}</div>
            <div className="text-xs text-slate-500 font-medium">Active Subscribers to Notify</div>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="p-3 rounded-xl bg-sky-50 text-sky-600">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xl font-bold text-slate-900">{broadcasts.length}</div>
            <div className="text-xs text-slate-500 font-medium">Total Broadcasts Sent (Firebase Synced)</div>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="p-3 rounded-xl bg-purple-50 text-purple-600">
            <BarChart2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xl font-bold text-slate-900">
              {broadcasts.filter((b) => b.isPoll).length}
            </div>
            <div className="text-xs text-slate-500 font-medium">Interactive Poll Broadcasts</div>
          </div>
        </div>
      </div>

      {/* Main Composer & Live Preview Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Composer Form */}
        <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
                <Send className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Compose Broadcast Notification</h3>
                <p className="text-xs text-slate-500">
                  Sabhi bot users ko direct message, file ya poll bhejein
                </p>
              </div>
            </div>

            {!isConnected && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                Demo / Simulator Mode
              </span>
            )}
          </div>

          {/* Quick Templates */}
          <div>
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1.5">
              Quick Templates (जल्दी भरने के लिए):
            </span>
            <div className="flex flex-wrap gap-1.5">
              {templates.map((t, idx) => (
                <button
                  key={idx}
                  id={`template-btn-${idx}`}
                  type="button"
                  onClick={() => handleApplyTemplate(t)}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSend} className="space-y-4">
            {statusMsg && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                  statusMsg.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {statusMsg.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{statusMsg.text}</span>
              </div>
            )}

            <div>
              <label htmlFor="broadcast-title-input" className="block text-xs font-bold text-slate-800 mb-1">
                Notification Headline / Title *
              </label>
              <input
                id="broadcast-title-input"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. 🔥 New Release Alert / 📊 Konsi Movie Pehle Chahiye?"
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="broadcast-message-input" className="block text-xs font-bold text-slate-800 mb-1">
                Notification Message Body *
              </label>
              <textarea
                id="broadcast-message-input"
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Namaste sabhi users! Niche diye gaye buttons se download karein ya apna vote dein..."
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none leading-relaxed"
              />
            </div>

            {/* 1. Photo Toggle */}
            <div className="space-y-2 pt-1 border-t border-slate-100">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  id="include-photo-toggle"
                  type="checkbox"
                  checked={includePhoto}
                  onChange={(e) => setIncludePhoto(e.target.checked)}
                  className="rounded text-sky-600 focus:ring-sky-500 cursor-pointer"
                />
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1">
                  <ImageIcon className="w-3.5 h-3.5 text-slate-500" />
                  Attach Banner / Poster Photo
                </span>
              </label>

              {includePhoto && (
                <input
                  id="broadcast-photo-url-input"
                  type="url"
                  value={photoUrl}
                  onChange={(e) => setPhotoUrl(e.target.value)}
                  placeholder="https://images.unsplash.com/... (Image URL)"
                  className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 font-mono"
                />
              )}
            </div>

            {/* 2. Photo ke niche File ID (Telegram Document / Video / Audio) */}
            <div className="space-y-2 pt-1 border-t border-slate-100">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  id="include-file-toggle"
                  type="checkbox"
                  checked={includeFile}
                  onChange={(e) => setIncludeFile(e.target.checked)}
                  className="rounded text-sky-600 focus:ring-sky-500 cursor-pointer"
                />
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5 text-sky-600" />
                  Attach File ID (Telegram Video / Document File bhejne ke liye)
                </span>
              </label>

              {includeFile && (
                <div className="space-y-1.5 bg-sky-50/50 p-3 rounded-xl border border-sky-100">
                  <label htmlFor="broadcast-file-id-input" className="block text-[11px] font-bold text-sky-900">
                    Telegram File ID *
                  </label>
                  <input
                    id="broadcast-file-id-input"
                    type="text"
                    required={includeFile}
                    value={fileId}
                    onChange={(e) => setFileId(e.target.value)}
                    placeholder="e.g. BQACAgUAAxkBAAIyZ2..."
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-sky-200 bg-white font-mono"
                  />
                  <p className="text-[10px] text-sky-700">
                    ⚡ <b>All Users File Delivery:</b> Broadcast send karte hi Telegram bot sabhi subscribers ko directly yeh file (Document/Video) send kar dega.
                  </p>
                </div>
              )}
            </div>

            {/* 3. Interactive Poll (दो बटन वाला पोल - No 1, 2 number prefix) */}
            <div className="space-y-2 pt-1 border-t border-slate-100">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  id="include-poll-toggle"
                  type="checkbox"
                  checked={isPoll}
                  onChange={(e) => setIsPoll(e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500 cursor-pointer"
                />
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1">
                  <BarChart2 className="w-3.5 h-3.5 text-purple-600" />
                  Create Interactive Poll / Vote (दो बटन वाला पोल)
                </span>
              </label>

              {isPoll && (
                <div className="space-y-3 bg-purple-50/60 p-3.5 rounded-xl border border-purple-100">
                  <div className="text-[11px] font-bold text-purple-900 flex items-center gap-1.5">
                    <Vote className="w-3.5 h-3.5 text-purple-600" />
                    Poll Buttons (Subscribers Telegram me in buttons par click karke vote karenge):
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="poll-option-1-input" className="block text-[11px] font-bold text-slate-700 mb-1">
                        Button 1 Name *
                      </label>
                      <input
                        id="poll-option-1-input"
                        type="text"
                        required={isPoll}
                        value={pollOption1}
                        onChange={(e) => setPollOption1(e.target.value)}
                        placeholder="e.g. Pushpa 2: The Rule"
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-purple-200 bg-white font-medium focus:ring-2 focus:ring-purple-500"
                      />
                    </div>

                    <div>
                      <label htmlFor="poll-option-2-input" className="block text-[11px] font-bold text-slate-700 mb-1">
                        Button 2 Name *
                      </label>
                      <input
                        id="poll-option-2-input"
                        type="text"
                        required={isPoll}
                        value={pollOption2}
                        onChange={(e) => setPollOption2(e.target.value)}
                        placeholder="e.g. Stree 2: Sarkate Ka Aatank"
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-purple-200 bg-white font-medium focus:ring-2 focus:ring-purple-500"
                      />
                    </div>
                  </div>

                  <p className="text-[10px] text-purple-700 leading-relaxed">
                    📊 <b>Broadcast History me dono buttons aayenge:</b> Button 1 par click karenge to Button 1 choose karne wale sabhi chats dikhenge, aur Button 2 par click karenge to Button 2 wale chats! (Bot reply me koi 1, 2 number prefix nahi hoga).
                  </p>
                </div>
              )}
            </div>

            {/* 4. External CTA Link Button Toggle */}
            <div className="space-y-2 pt-1 border-t border-slate-100">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  id="include-button-toggle"
                  type="checkbox"
                  checked={includeButton}
                  onChange={(e) => setIncludeButton(e.target.checked)}
                  className="rounded text-sky-600 focus:ring-sky-500 cursor-pointer"
                />
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1">
                  <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                  Add External Link Button (जैसे '📢 Join Channel' ya '📥 Download Link')
                </span>
              </label>

              {includeButton && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    id="broadcast-button-text-input"
                    type="text"
                    value={buttonText}
                    onChange={(e) => setButtonText(e.target.value)}
                    placeholder="Button Text (e.g. 📢 Join @movie8u)"
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 font-medium"
                  />
                  <input
                    id="broadcast-button-url-input"
                    type="text"
                    value={buttonUrl}
                    onChange={(e) => setButtonUrl(e.target.value)}
                    placeholder="Target URL (https://...)"
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 font-mono"
                  />
                </div>
              )}
            </div>

            {/* Submit */}
            <div className="pt-2 flex items-center justify-between">
              <span className="text-xs text-slate-500">
                Will be sent to <b>{activeSubscribers.length}</b> subscriber(s)
              </span>

              <button
                id="send-broadcast-submit-btn"
                type="submit"
                disabled={isSending || activeSubscribers.length === 0}
                className="flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-amber-500 hover:bg-amber-600 rounded-xl transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {isSending ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                    Broadcasting...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Send Broadcast Now
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Live Telegram Preview */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-slate-900 rounded-2xl p-4 shadow-md border border-slate-800 text-white">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 text-xs">
              <span className="text-slate-400 font-bold uppercase tracking-wider">
                Live Telegram Preview
              </span>
              <span className="text-emerald-400 text-[10px] font-semibold">
                How subscribers see it
              </span>
            </div>

            {/* Telegram message bubble */}
            <div className="mt-4 max-w-sm mx-auto bg-slate-800 rounded-2xl overflow-hidden border border-slate-700 shadow-lg">
              {/* Photo Banner */}
              {includePhoto && photoUrl && (
                <div className="h-36 bg-slate-950 overflow-hidden">
                  <img
                    src={photoUrl}
                    alt="Preview"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src =
                        'https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=800&q=80';
                    }}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              {/* File Attachment Card Preview */}
              {includeFile && fileId && (
                <div className="p-3 bg-slate-750 border-b border-slate-700/80 flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-sky-500/20 text-sky-400 border border-sky-500/30">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-100 truncate">
                      Document / Video File
                    </div>
                    <div className="text-[10px] text-sky-300 font-mono truncate">
                      File ID: {fileId}
                    </div>
                  </div>
                </div>
              )}

              <div className="p-3.5 space-y-2">
                <div className="text-xs font-bold text-amber-300">
                  📢 {title || 'Headline / Title of your notification'}
                </div>
                <div className="text-[11px] text-slate-200 whitespace-pre-line leading-relaxed">
                  {message || 'Your notification content will appear here...'}
                </div>
                <div className="text-[10px] text-slate-400 text-right">
                  12:45 PM • Delivered
                </div>
              </div>

              {/* Interactive Poll Buttons in Telegram Preview (Clean button text, no 1, 2 numbers) */}
              {isPoll && (
                <div className="p-2.5 bg-slate-850 border-t border-slate-700/80 space-y-1.5">
                  <div className="text-[10px] font-bold text-purple-300 uppercase tracking-wider mb-1 flex items-center gap-1">
                    <BarChart2 className="w-3 h-3" />
                    Interactive Poll:
                  </div>
                  <div className="w-full py-1.5 px-3 text-left text-xs font-semibold text-purple-200 bg-purple-900/40 hover:bg-purple-900/60 rounded-xl border border-purple-500/30 flex items-center justify-between">
                    <span>{pollOption1 || 'Option 1'}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-800 text-purple-200">Vote</span>
                  </div>
                  <div className="w-full py-1.5 px-3 text-left text-xs font-semibold text-purple-200 bg-purple-900/40 hover:bg-purple-900/60 rounded-xl border border-purple-500/30 flex items-center justify-between">
                    <span>{pollOption2 || 'Option 2'}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-800 text-purple-200">Vote</span>
                  </div>
                </div>
              )}

              {/* External CTA Link Button in Telegram Preview */}
              {includeButton && buttonText && (
                <div className="p-2 bg-slate-850 border-t border-slate-700/80">
                  <div className="w-full py-1.5 px-3 text-center text-xs font-bold text-sky-400 bg-slate-700/60 hover:bg-slate-700 rounded-xl border border-sky-400/20 flex items-center justify-center gap-1">
                    <span>{buttonText}</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Feature Info Card */}
          <div className="bg-purple-50 rounded-2xl p-4 border border-purple-200 text-xs text-purple-900 space-y-2">
            <div className="font-bold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-purple-600" />
              Firebase Persisted Broadcasts & Polls
            </div>
            <p className="text-[11px] text-purple-800 leading-relaxed">
              • <b>Firebase Firestore Sync:</b> Sabhi broadcast notifications, poll votes aur direct file deliveries Firebase Firestore me save rehte hain — page reload ya restart karne par kuch bhi delete nahi hoga.<br />
              • <b>Delete Option:</b> Kisi bhi purane broadcast ko aap Delete button se permanently remove kar sakte hain.
            </p>
          </div>
        </div>
      </div>

      {/* Broadcast History Table with Poll Breakdown & Delete Button */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Broadcast History</h3>
            <p className="text-xs text-slate-500">Previously sent push notifications, file deliveries & polls (Synced with Firebase)</p>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
            {broadcasts.length} Recorded
          </span>
        </div>

        {broadcasts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No broadcast notifications sent yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {broadcasts.map((b) => {
              const isPollBroadcast = Boolean(b.isPoll && Array.isArray(b.pollOptions) && b.pollOptions.length > 0);
              const totalVotes = b.pollVotes?.length || 0;
              const selectedIdx = selectedPollButton[b.id] ?? 0;
              const isExpanded = expandedPolls[b.id] ?? true;

              // Filter voters for Option 0 and Option 1
              const votersForOpt1 = (b.pollVotes || []).filter((v) => v.optionIndex === 0);
              const votersForOpt2 = (b.pollVotes || []).filter((v) => v.optionIndex === 1);
              const activeVotersList = (b.pollVotes || []).filter((v) => v.optionIndex === selectedIdx);

              const opt1Text = b.pollOptions?.[0] || 'Option 1';
              const opt2Text = b.pollOptions?.[1] || 'Option 2';
              const selectedOptionLabel = b.pollOptions?.[selectedIdx] || `Option ${selectedIdx + 1}`;

              const pct1 = totalVotes > 0 ? Math.round((votersForOpt1.length / totalVotes) * 100) : 0;
              const pct2 = totalVotes > 0 ? Math.round((votersForOpt2.length / totalVotes) * 100) : 0;

              return (
                <div key={b.id} className="p-5 hover:bg-slate-50/50 transition-colors space-y-3">
                  {/* Broadcast Top Metadata Row & Delete Button */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      {isPollBroadcast ? (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-purple-100 text-purple-800 flex items-center gap-1 border border-purple-200">
                          <BarChart2 className="w-3.5 h-3.5" />
                          Interactive Poll
                        </span>
                      ) : b.fileId ? (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-sky-100 text-sky-800 flex items-center gap-1 border border-sky-200">
                          <FileText className="w-3.5 h-3.5" />
                          File Delivery
                        </span>
                      ) : b.photoUrl ? (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-100 text-amber-800 flex items-center gap-1 border border-amber-200">
                          <ImageIcon className="w-3.5 h-3.5" />
                          Photo Broadcast
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-800 flex items-center gap-1 border border-slate-200">
                          <Bell className="w-3.5 h-3.5" />
                          Message
                        </span>
                      )}

                      <span className="font-bold text-slate-900 text-sm">{b.title}</span>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-500">
                      <span>Recipients: <b className="text-slate-800">{b.recipientCount}</b></span>
                      <span>Delivered: <b className="text-emerald-600">{b.successCount}</b></span>
                      <span className="hidden md:inline">{new Date(b.sentAt).toLocaleString()}</span>

                      {/* Delete Broadcast Button */}
                      {onDeleteBroadcast && (
                        <div className="relative">
                          {deleteConfirmId === b.id ? (
                            <div className="flex items-center gap-1.5 bg-rose-50 p-1 rounded-lg border border-rose-200">
                              <span className="text-[10px] text-rose-800 font-bold px-1">Delete?</span>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => handleDelete(b.id)}
                                className="px-2 py-0.5 text-[10px] font-bold bg-rose-600 text-white rounded hover:bg-rose-700 cursor-pointer"
                              >
                                {isDeleting ? '...' : 'Yes'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(null)}
                                className="px-2 py-0.5 text-[10px] font-semibold bg-slate-200 text-slate-700 rounded hover:bg-slate-300 cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(b.id)}
                              title="Delete Broadcast Notification"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors flex items-center gap-1 cursor-pointer border border-transparent hover:border-rose-200"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                              <span className="text-[11px] font-semibold text-rose-600">Delete</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Message body */}
                  <div className="text-xs text-slate-600 whitespace-pre-line bg-slate-50 p-3 rounded-xl border border-slate-100">
                    {b.message}
                  </div>

                  {/* Attached File ID info if present */}
                  {b.fileId && (
                    <div className="flex items-center gap-2 text-xs bg-sky-50 text-sky-900 p-2.5 rounded-xl border border-sky-200">
                      <FileText className="w-4 h-4 text-sky-600 shrink-0" />
                      <span className="font-semibold">Telegram File ID:</span>
                      <code className="bg-white px-2 py-0.5 rounded font-mono text-[11px] border border-sky-200 truncate max-w-md">
                        {b.fileId}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyChatId(b.fileId!)}
                        className="ml-auto text-[11px] font-semibold text-sky-700 hover:text-sky-900 flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === b.fileId ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            Copied!
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {/* POLL BREAKDOWN & CHATS SECTION */}
                  {isPollBroadcast && (
                    <div className="mt-3 bg-purple-50/70 rounded-2xl border border-purple-200/80 p-4 space-y-3.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="p-1.5 rounded-lg bg-purple-600 text-white">
                            <Vote className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-purple-950">
                              Poll Voting Results ({totalVotes} Total Votes)
                            </div>
                            <div className="text-[11px] text-purple-700">
                              Niche diye gaye Button 1 ya Button 2 par click karke voter chats dekhein:
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {/* Quick test vote helper for demo testing */}
                          <div className="hidden sm:flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleTestVote(b.id, 0)}
                              className="text-[10px] px-2 py-0.5 rounded-md bg-purple-200/60 hover:bg-purple-200 text-purple-800 font-medium cursor-pointer"
                            >
                              + Vote Button 1
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTestVote(b.id, 1)}
                              className="text-[10px] px-2 py-0.5 rounded-md bg-purple-200/60 hover:bg-purple-200 text-purple-800 font-medium cursor-pointer"
                            >
                              + Vote Button 2
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPolls((prev) => ({ ...prev, [b.id]: !isExpanded }))
                            }
                            className="p-1 rounded-lg text-purple-700 hover:bg-purple-100 cursor-pointer"
                          >
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      {/* Vote Percentage Progress Bar */}
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-bold">
                          <span className="text-purple-900">
                            {opt1Text}: {votersForOpt1.length} votes ({pct1}%)
                          </span>
                          <span className="text-indigo-900">
                            {opt2Text}: {votersForOpt2.length} votes ({pct2}%)
                          </span>
                        </div>
                        <div className="w-full h-2.5 bg-purple-200/60 rounded-full overflow-hidden flex">
                          <div
                            style={{ width: `${pct1}%` }}
                            className="bg-purple-600 transition-all duration-300"
                          />
                          <div
                            style={{ width: `${pct2}%` }}
                            className="bg-indigo-500 transition-all duration-300"
                          />
                        </div>
                      </div>

                      {/* THE TWO POLL BUTTONS (Tab selector - Clean text, no 1, 2 numbers forced) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        {/* Button 1 */}
                        <button
                          type="button"
                          id={`poll-btn-1-${b.id}`}
                          onClick={() =>
                            setSelectedPollButton((prev) => ({ ...prev, [b.id]: 0 }))
                          }
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                            selectedIdx === 0
                              ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                              : 'bg-white text-slate-800 border-purple-200 hover:bg-purple-100/50'
                          }`}
                        >
                          <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                              Button 1
                            </div>
                            <div className="text-xs font-bold mt-0.5 truncate max-w-[200px]">
                              {opt1Text}
                            </div>
                          </div>
                          <div className={`px-2 py-1 rounded-lg text-xs font-bold ${
                            selectedIdx === 0 ? 'bg-purple-700 text-white' : 'bg-purple-100 text-purple-900'
                          }`}>
                            {votersForOpt1.length} Chats
                          </div>
                        </button>

                        {/* Button 2 */}
                        <button
                          type="button"
                          id={`poll-btn-2-${b.id}`}
                          onClick={() =>
                            setSelectedPollButton((prev) => ({ ...prev, [b.id]: 1 }))
                          }
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                            selectedIdx === 1
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                              : 'bg-white text-slate-800 border-indigo-200 hover:bg-indigo-100/50'
                          }`}
                        >
                          <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                              Button 2
                            </div>
                            <div className="text-xs font-bold mt-0.5 truncate max-w-[200px]">
                              {opt2Text}
                            </div>
                          </div>
                          <div className={`px-2 py-1 rounded-lg text-xs font-bold ${
                            selectedIdx === 1 ? 'bg-indigo-700 text-white' : 'bg-indigo-100 text-indigo-900'
                          }`}>
                            {votersForOpt2.length} Chats
                          </div>
                        </button>
                      </div>

                      {/* VOTER CHATS LIST FOR THE SELECTED BUTTON */}
                      {isExpanded && (
                        <div className="bg-white rounded-xl border border-purple-200/80 p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between border-b border-purple-100 pb-2">
                            <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                              <MessageSquare className="w-3.5 h-3.5 text-purple-600" />
                              <span>
                                Chats who clicked{' '}
                                <b className="text-purple-700">
                                  "{selectedOptionLabel}"
                                </b>{' '}
                                ({activeVotersList.length} Users):
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-500">
                              Live Telegram Votes
                            </span>
                          </div>

                          {activeVotersList.length === 0 ? (
                            <div className="py-6 text-center text-xs text-slate-400">
                              Is button ({selectedOptionLabel}) par abhi tak kisi user ne vote nahi kiya hai.
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                              {activeVotersList.map((voter, vIdx) => (
                                <div
                                  key={vIdx}
                                  className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100/70 transition-colors space-y-1"
                                >
                                  <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <div className="w-6 h-6 rounded-full bg-purple-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                                        {(voter.userName || 'U')[0].toUpperCase()}
                                      </div>
                                      <div className="min-w-0">
                                        <div className="text-xs font-bold text-slate-900 truncate">
                                          {voter.userName}
                                        </div>
                                        {voter.username && (
                                          <div className="text-[10px] text-purple-600 font-semibold truncate">
                                            {voter.username}
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    <button
                                      type="button"
                                      title="Copy Chat ID"
                                      onClick={() => handleCopyChatId(voter.chatId)}
                                      className="p-1 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
                                    >
                                      {copiedId === String(voter.chatId) ? (
                                        <Check className="w-3 h-3 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                    </button>
                                  </div>

                                  <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1 border-t border-slate-200/60">
                                    <span>ID: <code className="font-mono text-slate-700">{voter.chatId}</code></span>
                                    <span>{new Date(voter.votedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
