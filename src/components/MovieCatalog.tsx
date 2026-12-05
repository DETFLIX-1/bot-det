import React, { useState } from 'react';
import { Search, Film, Tv, Star, Download, Play, Plus, Edit2, Trash2, ExternalLink, Copy, Check, MessageSquare, AlertTriangle, X, RefreshCw } from 'lucide-react';
import { MovieItem, ContentType } from '../types';

interface MovieCatalogProps {
  movies: MovieItem[];
  botUsername?: string;
  onOpenAdd: () => void;
  onEditMovie: (movie: MovieItem) => void;
  onDeleteMovie: (id: string) => void;
  onDeleteEpisode?: (movieId: string, epNum: number) => Promise<void>;
  onRefresh?: () => void;
}

export const MovieCatalog: React.FC<MovieCatalogProps> = ({
  movies,
  botUsername,
  onOpenAdd,
  onEditMovie,
  onDeleteMovie,
  onDeleteEpisode,
  onRefresh
}) => {
  const [selectedType, setSelectedType] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [movieToDelete, setMovieToDelete] = useState<MovieItem | null>(null);
  const [viewingEpisodesMovie, setViewingEpisodesMovie] = useState<MovieItem | null>(null);
  const [deletingEpNum, setDeletingEpNum] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  // Category counts
  const movieCount = movies.filter((m) => m.type === 'movie' || (!m.type && (!m.episodes || m.episodes.length === 0))).length;
  const seriesCount = movies.filter((m) => m.type === 'series').length;
  const animeCount = movies.filter((m) => m.type === 'anime').length;
  const kdramaCount = movies.filter((m) => m.type === 'kdrama').length;
  const jdramaCount = movies.filter((m) => m.type === 'jdrama').length;
  const cdramaCount = movies.filter((m) => m.type === 'cdrama').length;
  const allDramaCount = movies.filter((m) => m.type === 'kdrama' || m.type === 'jdrama' || m.type === 'cdrama').length;

  // Always sort newest added movies to the TOP (upar aana chahiye)
  const sortedMovies = [...movies].sort((a, b) => {
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (timeA !== timeB) return timeB - timeA;
    const numA = Number((a.id || '').replace(/\D/g, '')) || 0;
    const numB = Number((b.id || '').replace(/\D/g, '')) || 0;
    return numB - numA;
  });

  const filteredMovies = sortedMovies.filter((m) => {
    let matchesType = true;
    if (selectedType === 'all') {
      matchesType = true;
    } else if (selectedType === 'movie') {
      matchesType = m.type === 'movie' || (!m.type && (!m.episodes || m.episodes.length === 0));
    } else if (selectedType === 'series') {
      matchesType = m.type === 'series';
    } else if (selectedType === 'anime') {
      matchesType = m.type === 'anime';
    } else if (selectedType === 'drama' || selectedType === 'asian_drama') {
      matchesType = m.type === 'kdrama' || m.type === 'jdrama' || m.type === 'cdrama';
    } else if (selectedType === 'kdrama') {
      matchesType = m.type === 'kdrama';
    } else if (selectedType === 'jdrama') {
      matchesType = m.type === 'jdrama';
    } else if (selectedType === 'cdrama') {
      matchesType = m.type === 'cdrama';
    }

    const q = searchQuery.toLowerCase().trim();
    if (!q) return matchesType;

    const matchesTitle = m.title.toLowerCase().includes(q);
    const matchesAliases = (m.aliases || []).some((a) => a.toLowerCase().includes(q));
    const matchesGenre = (m.genres || []).some((g) => g.toLowerCase().includes(q));
    return matchesType && (matchesTitle || matchesAliases || matchesGenre);
  });

  const handleCopyLink = (url: string, id: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSyncFirestore = async () => {
    setIsSyncing(true);
    setSyncFeedback(null);
    try {
      const res = await fetch('/api/movies/sync', { method: 'POST' });
      const data = await res.json();
      if (onRefresh) {
        onRefresh();
      }
      setSyncFeedback(`✅ Synced ${data.count || movies.length} titles from Firebase Firestore!`);
      setTimeout(() => setSyncFeedback(null), 3500);
    } catch (e: any) {
      setSyncFeedback('⚠️ Sync error: ' + (e.message || 'Failed'));
      setTimeout(() => setSyncFeedback(null), 3500);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Firebase Database Status Bar with Sync Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-200/80 p-3.5 rounded-2xl">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-600 font-black text-sm">
            🔥
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-800">Firebase Firestore Database</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                Connected
              </span>
              <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md">
                {movies.length} Titles Active
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Database ID: <span className="font-mono text-slate-700 font-medium">ai-studio-telegrammoviebot-173add61-6c77-4e01-b321-e7f104d3cc90</span> • Movies, Drama & Anime synced across Dev & Publish links
            </p>
          </div>
        </div>

        <button
          id="sync-firestore-movies-btn"
          type="button"
          disabled={isSyncing}
          onClick={handleSyncFirestore}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-2xs transition-all cursor-pointer disabled:opacity-50"
          title="Force refresh & sync all titles from Firebase Firestore"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>{isSyncing ? 'Syncing...' : 'Sync Firestore'}</span>
        </button>
      </div>

      {syncFeedback && (
        <div className="px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold shadow-2xs animate-in fade-in duration-200">
          {syncFeedback}
        </div>
      )}

      {/* Controls & Search Bar */}
      <div className="flex flex-col gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
        {/* Type Filter Tabs - Complete horizontal category pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {[
            { id: 'all', label: `All (${movies.length})`, emoji: '✨' },
            { id: 'movie', label: `Movies (${movieCount})`, emoji: '🎬' },
            { id: 'series', label: `Series (${seriesCount})`, emoji: '📺' },
            { id: 'anime', label: `Anime (${animeCount})`, emoji: '⛩️' },
            { id: 'drama', label: `J, K, C Drama (${allDramaCount})`, emoji: '🎭' },
            { id: 'kdrama', label: `K-Drama (${kdramaCount})`, emoji: '🇰🇷' },
            { id: 'jdrama', label: `J-Drama (${jdramaCount})`, emoji: '🇯🇵' },
            { id: 'cdrama', label: `C-Drama (${cdramaCount})`, emoji: '🇨🇳' }
          ].map((t) => (
            <button
              key={t.id}
              id={`filter-type-${t.id}`}
              onClick={() => setSelectedType(t.id)}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer shrink-0 border ${
                selectedType === t.id
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span>{t.emoji}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Search & Add Button */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="search-movies-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search movie, anime, K/J/C drama..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500 bg-slate-50 focus:bg-white"
            />
          </div>

          <button
            id="catalog-add-movie-btn"
            onClick={onOpenAdd}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-sky-600 hover:bg-sky-700 text-white transition-colors shrink-0 shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add New</span>
          </button>
        </div>
      </div>

      {/* Grid of Movies */}
      {filteredMovies.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-3 border border-amber-100 shadow-2xs">
            <Film className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold text-slate-800">
            {movies.length === 0 ? 'Catalog is Empty (All Cards Deleted)' : 'No matching titles found'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto mt-1.5 leading-relaxed">
            {movies.length === 0
              ? 'Firebase Firestore is ready and connected. Add your movie, drama, anime, or series cards to store them permanently in Firebase and serve direct download links on Telegram.'
              : `No titles found matching "${searchQuery}". Try a different search term or click "Add New" to create this card in Firebase.`}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2.5">
            <button
              id="empty-state-add-movie-btn"
              onClick={onOpenAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-sky-600 text-white hover:bg-sky-700 cursor-pointer shadow-xs transition-colors"
            >
              <Plus className="w-4 h-4" /> Add New Card to Firebase
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredMovies.map((movie) => (
            <div
              key={movie.id}
              id={`movie-card-${movie.id}`}
              className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs hover:shadow-md transition-shadow flex flex-col justify-between"
            >
              <div>
                {/* Poster & Badges Header */}
                <div className="relative h-48 bg-slate-900 overflow-hidden group">
                  <img
                    src={movie.poster}
                    alt={movie.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      // Fallback image
                      (e.target as HTMLImageElement).src =
                        'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&q=80';
                    }}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 opacity-90"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent"></div>

                  {/* Top badges */}
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
                    {movie.type === 'anime' ? (
                      <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-purple-950/90 text-purple-200 border border-purple-500/30 uppercase tracking-wide flex items-center gap-1 backdrop-blur-md">
                        ⛩️ Anime
                      </span>
                    ) : movie.type === 'kdrama' ? (
                      <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-pink-950/90 text-pink-200 border border-pink-500/30 uppercase tracking-wide flex items-center gap-1 backdrop-blur-md">
                        🇰🇷 K-Drama
                      </span>
                    ) : movie.type === 'jdrama' ? (
                      <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-950/90 text-rose-200 border border-rose-500/30 uppercase tracking-wide flex items-center gap-1 backdrop-blur-md">
                        🇯🇵 J-Drama
                      </span>
                    ) : movie.type === 'cdrama' ? (
                      <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-950/90 text-amber-200 border border-amber-500/30 uppercase tracking-wide flex items-center gap-1 backdrop-blur-md">
                        🇨🇳 C-Drama
                      </span>
                    ) : movie.type === 'series' ? (
                      <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-950/90 text-indigo-200 border border-indigo-500/30 uppercase tracking-wide flex items-center gap-1 backdrop-blur-md">
                        📺 Series
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-950/80 text-white border border-white/10 uppercase tracking-wide flex items-center gap-1 backdrop-blur-md">
                        🎬 Movie
                      </span>
                    )}

                    <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/90 text-slate-950 font-bold text-xs backdrop-blur-md">
                      <Star className="w-3.5 h-3.5 fill-current" />
                      <span>{movie.rating}</span>
                    </div>
                  </div>

                  {/* Title overlay at bottom of poster */}
                  <div className="absolute bottom-3 left-3 right-3">
                    <h3 className="text-base font-bold text-white leading-tight drop-shadow-sm line-clamp-1">
                      {movie.title}
                    </h3>
                    <div className="flex items-center gap-2 text-xs text-slate-300 mt-1">
                      <span>{movie.year}</span>
                      <span>•</span>
                      <span className="truncate">{movie.languages.join(', ')}</span>
                    </div>
                  </div>
                </div>

                {/* Content Details */}
                <div className="p-4 space-y-3">
                  {/* Genres */}
                  <div className="flex flex-wrap gap-1.5">
                    {movie.genres.map((g, gIdx) => (
                      <span
                        key={`${g}-${gIdx}`}
                        className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 text-slate-700"
                      >
                        {g}
                      </span>
                    ))}
                  </div>

                  {/* Synopsis */}
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                    {movie.synopsis}
                  </p>

                  {/* Aliases for Bot Search */}
                  {movie.aliases && movie.aliases.length > 0 && (
                    <div className="text-[11px] text-slate-500 bg-slate-50 p-2 rounded-lg border border-slate-100">
                      <span className="font-semibold text-slate-700">Bot trigger words: </span>
                      <span className="font-mono text-slate-600">
                        {movie.aliases.slice(0, 3).join(', ')}
                        {movie.aliases.length > 3 ? ` +${movie.aliases.length - 3}` : ''}
                      </span>
                    </div>
                  )}

                  {/* Download Qualities Available */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                      <span>Download Links ({movie.qualities.length}):</span>
                      <span className="text-slate-400 font-normal">
                        {movie.downloadsCount || 0} Bot requests
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {movie.qualities.map((q, idx) => {
                        const epCount = q.episodes?.length || 0;
                        return (
                          <div
                            key={idx}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-sky-50 text-sky-800 border border-sky-200"
                          >
                            <Download className="w-3 h-3 text-sky-600" />
                            <span>{q.label}</span>
                            {epCount > 0 ? (
                              <span className="text-sky-700 bg-sky-200/80 px-1.5 py-0.2 rounded text-[10px] font-bold">
                                📺 {epCount} Ep
                              </span>
                            ) : (
                              q.size && <span className="text-sky-600 text-[10px]">({q.size})</span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopyLink(q.url, `${movie.id}-${idx}`)}
                              title="Copy link"
                              className="ml-1 text-sky-500 hover:text-sky-800 cursor-pointer"
                            >
                              {copiedId === `${movie.id}-${idx}` ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {/* Storage Bot Code & Deep Link */}
                    <div className="bg-sky-50/70 border border-sky-200/80 rounded-xl p-2.5 space-y-1.5 mt-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-sky-950 flex items-center gap-1">
                          <span>🔑 Code:</span>
                          <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200 font-mono text-sky-700 font-bold">
                            {movie.code || movie.id.replace(/^m-/, '')}
                          </code>
                        </span>
                        <button
                          type="button"
                          id={`copy-code-btn-${movie.id}`}
                          onClick={() => handleCopyLink(movie.code || movie.id.replace(/^m-/, ''), `code-${movie.id}`)}
                          className="text-[10px] font-bold text-sky-700 hover:text-sky-900 bg-white px-2 py-0.5 rounded border border-sky-300 hover:bg-sky-50 transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                        >
                          {copiedId === `code-${movie.id}` ? (
                            <>
                              <Check className="w-2.5 h-2.5 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-2.5 h-2.5" />
                              <span>Copy Code</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 bg-white p-1 rounded-lg border border-sky-200 text-[10px] shadow-2xs">
                        <span className="font-mono text-sky-900 truncate flex-1 px-1 select-all font-semibold">
                          https://t.me/Allmovie8u_bot?start={movie.code || movie.id.replace(/^m-/, '')}
                        </span>
                        <button
                          type="button"
                          id={`copy-storage-link-btn-${movie.id}`}
                          onClick={() => handleCopyLink(`https://t.me/Allmovie8u_bot?start=${movie.code || movie.id.replace(/^m-/, '')}`, `storage-${movie.id}`)}
                          className="px-2 py-0.5 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded cursor-pointer shrink-0 transition-colors shadow-2xs"
                        >
                          {copiedId === `storage-${movie.id}` ? 'Copied' : 'Copy Link'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Card Footer Actions */}
              <div className="p-4 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                <a
                  id={`open-bot-link-${movie.id}`}
                  href={`https://t.me/Allmovie8u_bot?start=${movie.code || movie.id.replace(/^m-/, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-xl transition-colors cursor-pointer border border-sky-200/60"
                  title="Open https://t.me/Allmovie8u_bot?start=CODE"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Start Movie in Bot</span>
                </a>

                <div className="flex items-center gap-1">
                  {(movie.type !== 'movie' || (movie.episodes && movie.episodes.length > 0) || movie.qualities.some(q => q.episodes && q.episodes.length > 0)) && (
                    <button
                      id={`manage-episodes-btn-${movie.id}`}
                      type="button"
                      onClick={() => setViewingEpisodesMovie(movie)}
                      title="Manage & Delete Episodes"
                      className="px-2 py-1 text-sky-600 hover:text-sky-800 hover:bg-sky-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-xs font-bold"
                    >
                      <Tv className="w-3.5 h-3.5" />
                      <span>Episodes</span>
                    </button>
                  )}

                  <button
                    id={`edit-movie-btn-${movie.id}`}
                    type="button"
                    onClick={() => onEditMovie(movie)}
                    title="Edit Movie Details"
                    className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    id={`delete-movie-btn-${movie.id}`}
                    type="button"
                    onClick={() => setMovieToDelete(movie)}
                    title="Delete Movie"
                    className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Direct Episode Management & Permanent Delete Modal */}
      {viewingEpisodesMovie && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
                  <Tv className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Manage Episodes: {viewingEpisodesMovie.title}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Episodes ko yahan se permanently delete karein. Deleted episodes wapas nahi aayenge.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingEpisodesMovie(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* List of all episodes */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {(() => {
                // Collect distinct episodes grouped by season + episode
                const epMap = new Map<string, { season: number; episode: number; title?: string; qualities: string[] }>();
                if (viewingEpisodesMovie.episodes && viewingEpisodesMovie.episodes.length > 0) {
                  viewingEpisodesMovie.episodes.forEach(e => {
                    const s = e.season || 1;
                    const key = `${s}_${e.episode}`;
                    const qLabels = e.links?.map(l => l.label).filter(Boolean) || [];
                    epMap.set(key, { season: s, episode: e.episode, title: e.title, qualities: qLabels });
                  });
                }
                viewingEpisodesMovie.qualities?.forEach(q => {
                  q.episodes?.forEach(e => {
                    const s = e.season || 1;
                    const key = `${s}_${e.episode}`;
                    const existing = epMap.get(key);
                    if (existing) {
                      if (!existing.qualities.includes(q.label)) existing.qualities.push(q.label);
                    } else {
                      epMap.set(key, { season: s, episode: e.episode, title: e.title, qualities: [q.label] });
                    }
                  });
                });

                const allEpisodes = Array.from(epMap.values()).sort((a, b) => {
                  if (a.season !== b.season) return a.season - b.season;
                  return a.episode - b.episode;
                });

                if (allEpisodes.length === 0) {
                  return (
                    <div className="py-8 text-center text-slate-400 text-xs">
                      Is series me koi episode add nahi hai. &quot;Edit&quot; par click karke episodes add karein.
                    </div>
                  );
                }

                return allEpisodes.map(ep => {
                  const epNumStr = ep.episode < 10 ? `0${ep.episode}` : `${ep.episode}`;
                  const isBeingDeleted = deletingEpNum === ep.episode;

                  return (
                    <div
                      key={`${ep.season}_${ep.episode}`}
                      className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 hover:border-sky-200 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <span className="px-2 py-1 text-xs font-mono font-bold bg-sky-100 text-sky-800 rounded-lg">
                          {ep.season > 1 ? `S${ep.season} Ep ${epNumStr}` : `Ep ${epNumStr}`}
                        </span>
                        <div>
                          <div className="text-xs font-bold text-slate-800">
                            {ep.title || (ep.season > 1 ? `Season ${ep.season} Episode ${ep.episode}` : `Episode ${ep.episode}`)}
                          </div>
                          {ep.qualities.length > 0 && (
                            <div className="flex items-center gap-1 mt-0.5">
                              {ep.qualities.map((ql, qlIdx) => (
                                <span key={qlIdx} className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-white border border-slate-200 text-slate-600">
                                  {ql}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        id={`delete-ep-btn-${ep.episode}`}
                        disabled={isBeingDeleted}
                        onClick={async () => {
                          if (!onDeleteEpisode) return;
                          setDeletingEpNum(ep.episode);
                          try {
                            await onDeleteEpisode(viewingEpisodesMovie.id, ep.episode);
                            // Update local state in modal
                            const updatedMovie = {
                              ...viewingEpisodesMovie,
                              episodes: viewingEpisodesMovie.episodes?.filter(e => e.episode !== ep.episode) || [],
                              qualities: viewingEpisodesMovie.qualities?.map(q => ({
                                ...q,
                                episodes: q.episodes?.filter(e => e.episode !== ep.episode) || []
                              })) || []
                            };
                            setViewingEpisodesMovie(updatedMovie);
                          } finally {
                            setDeletingEpNum(null);
                          }
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-600 hover:text-white rounded-xl transition-colors cursor-pointer border border-rose-200 disabled:opacity-50"
                        title={`Delete Episode ${ep.episode} permanently`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isBeingDeleted ? 'Deleting...' : 'Delete Ep'}</span>
                      </button>
                    </div>
                  );
                });
              })()}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  const m = viewingEpisodesMovie;
                  setViewingEpisodesMovie(null);
                  onEditMovie(m);
                }}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-xl transition-colors cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Open Full Edit Dialog</span>
              </button>
              <button
                type="button"
                onClick={() => setViewingEpisodesMovie(null)}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (Reliable inside iframe without window.confirm) */}
      {movieToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-600 shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  Delete &quot;{movieToDelete.title}&quot;?
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Kya aap sach me <b>{movieToDelete.title} ({movieToDelete.year})</b> ko catalog se delete karna chahte hain? Is title ke sabhi episodes aur download links Firebase Firestore aur Telegram bot se permanently remove ho jayenge aur kabhi wapas nahi aayenge.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMovieToDelete(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                id="cancel-delete-movie-btn"
                onClick={() => setMovieToDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                id="confirm-delete-movie-btn"
                disabled={isDeleting}
                onClick={async () => {
                  if (!movieToDelete) return;
                  setIsDeleting(true);
                  try {
                    await onDeleteMovie(movieToDelete.id);
                  } finally {
                    setIsDeleting(false);
                    setMovieToDelete(null);
                  }
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeleting ? 'Deleting...' : 'Yes, Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
