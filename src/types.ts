export type ContentType = 'movie' | 'series' | 'anime' | 'kdrama' | 'jdrama' | 'cdrama';

export interface EpisodeItem {
  episode: number;
  season?: number;
  title?: string;
  url: string;
  size?: string;
}

export interface QualityLink {
  label: string; // e.g., '480p', '720p HD', '1080p FHD', '4K UHD'
  size?: string;  // e.g., '450 MB', '1.2 GB'
  url: string;    // Direct or redirect link or file_id
  episodes?: EpisodeItem[]; // List of episodes for this specific quality
  excludedSeasons?: number[]; // Seasons where this quality is excluded
}

export interface EpisodeLink {
  season: number;
  episode: number;
  title?: string;
  links: QualityLink[];
}

export interface MovieItem {
  id: string;
  code?: string; // Unique bot code e.g., '1789372253275' for https://t.me/Allmovie8u_bot?start=CODE
  title: string;
  aliases: string[]; // Variations users might type, e.g., ['stree 2', 'stree2', 'स्त्री 2']
  type: ContentType;
  year: number;
  genres: string[];
  languages: string[];
  rating: number; // e.g., 8.2
  poster: string;
  synopsis: string;
  qualities: QualityLink[];
  episodes?: EpisodeLink[];
  seasonLabels?: Record<string, string>;
  fastDownloadUrl?: string;
  telegramChannelUrl?: string;
  downloadsCount: number;
  createdAt: string;
}

export interface BotSubscriber {
  id: string;
  chatId: string | number;
  firstName: string;
  username?: string;
  photoUrl?: string;
  joinedAt: string;
  lastActive: string;
  requestCount: number;
  status: 'active' | 'blocked';
}

export interface PollVote {
  chatId: string | number;
  userName: string;
  username?: string;
  optionIndex: number;
  optionText: string;
  votedAt: string;
}

export interface BroadcastNotification {
  id: string;
  title: string;
  message: string;
  photoUrl?: string;
  fileId?: string;
  buttonText?: string;
  buttonUrl?: string;
  isPoll?: boolean;
  pollOptions?: string[];
  pollVotes?: PollVote[];
  sentAt: string;
  recipientCount: number;
  successCount: number;
  failedCount: number;
  status: 'sent' | 'failed' | 'processing';
}

export interface BotLogItem {
  id: string;
  timestamp: string;
  type: 'incoming' | 'outgoing' | 'broadcast' | 'error' | 'system';
  chatId?: string | number;
  userName?: string;
  photoUrl?: string;
  query?: string;
  response?: string;
  matchedTitle?: string;
  status: 'success' | 'not_found' | 'error';
  chatType?: 'private' | 'group' | 'supergroup' | 'channel';
  chatTitle?: string;
  messageId?: number;
  messageThreadId?: number;
  senderUserId?: string | number;
  senderUserName?: string;
}

export interface CustomCommand {
  id: string;
  command: string;
  description: string;
  response: string;
}

export interface BotConfig {
  token: string;
  isPolling: boolean;
  autoWelcome: boolean;
  welcomeMessage: string;
  notFoundMessage?: string;
  sendNotFoundMessage?: boolean;
  helpMessage?: string;
  trendingMessage?: string;
  yearMessageTemplate?: string;
  yearsListMessage?: string;
  customCommands?: CustomCommand[];
  autoNotifyOnNewContent: boolean;
  channelUrl?: string;
  defaultGroupId?: string | number;
  defaultGroupTitle?: string;
  blockedChatIds?: string[];
  blockedMessage?: string;
  allowForward?: boolean;
  forwardDisabledChatIds?: string[];
  forwardEnabledChatIds?: string[];
  webhookUrl?: string;
  isWebhookEnabled?: boolean;
  isLocalPolling?: boolean;
  isRemoteLeaderActive?: boolean;
  isHostedCloud?: boolean;
  lastUpdateId?: number;
  logsClearedAt?: string;
  deletedBroadcastIds?: string[];
  botInfo?: {
    id: number;
    firstName: string;
    username: string;
    canJoinGroups?: boolean;
  } | null;
  isTokenUnauthorized?: boolean;
  tokenError?: string;
  rawToken?: string;
}

export interface BotStats {
  totalMovies: number;
  totalSubscribers: number;
  totalBroadcasts: number;
  totalRequests: number;
  isOnline: boolean;
}
