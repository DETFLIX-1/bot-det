import React, { useState, useEffect, useMemo } from 'react';
import { X, Sparkles, Plus, Trash2, Film, Download, Check, AlertCircle, AlertTriangle, Info, Send, ExternalLink, FileText, ChevronDown, ChevronRight, ChevronLeft, Tv, ClipboardList, Pencil } from 'lucide-react';
import { MovieItem, ContentType, QualityLink, EpisodeItem } from '../types';

interface AddMovieDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (movieData: Partial<MovieItem>) => Promise<void>;
  editingMovie?: MovieItem | null;
  autoNotifyEnabled?: boolean;
}

export const AddMovieDialog: React.FC<AddMovieDialogProps> = ({
  isOpen,
  onClose,
  onSave,
  editingMovie,
  autoNotifyEnabled = true
}) => {
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [aliases, setAliases] = useState('');
  const [type, setType] = useState<ContentType>('movie');
  const [year, setYear] = useState<number>(2024);
  const [genres, setGenres] = useState('');
  const [languages, setLanguages] = useState('Hindi (Original)');
  const [rating, setRating] = useState<number>(7.8);
  const [poster, setPoster] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [telegramChannelUrl, setTelegramChannelUrl] = useState('');

  const [qualities, setQualities] = useState<QualityLink[]>([
    { label: '480p SD', url: 'https://example.com/download/480p' },
    { label: '720p HD', url: 'https://example.com/download/720p' },
    { label: '1080p FHD', url: 'https://example.com/download/1080p' }
  ]);

  // Episode & Season Management States
  const [expandedQualityIdx, setExpandedQualityIdx] = useState<number | null>(null);
  const [activeSeason, setActiveSeason] = useState<number>(1);
  const [explicitSeasons, setExplicitSeasons] = useState<number[]>([1]);
  const [seasonLabels, setSeasonLabels] = useState<Record<string, string>>({});
  const [editingSeasonNum, setEditingSeasonNum] = useState<number | null>(null);
  const [editingSeasonText, setEditingSeasonText] = useState<string>('');
  const [seasonToDeleteConfirm, setSeasonToDeleteConfirm] = useState<number | null>(null);
  const [bulkPasteIdx, setBulkPasteIdx] = useState<number | null>(null);
  const [bulkPasteText, setBulkPasteText] = useState('');
  const [epPages, setEpPages] = useState<Record<string, number>>({});

  const getSeasonLabel = (sNum: number) => {
    const custom = seasonLabels[String(sNum)];
    return custom && custom.trim() ? custom.trim() : `Season ${sNum}`;
  };

  const availableSeasons = useMemo(() => {
    const sSet = new Set<number>(explicitSeasons);
    qualities.forEach(q => {
      q.episodes?.forEach(e => {
        if (e.season) sSet.add(e.season);
      });
    });
    if (editingMovie?.episodes) {
      editingMovie.episodes.forEach(e => {
        if (e.season) sSet.add(e.season);
      });
    }
    if (sSet.size === 0) sSet.add(1);
    return Array.from(sSet).sort((a, b) => a - b);
  }, [qualities, editingMovie, explicitSeasons]);

  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (editingMovie) {
      setTitle(editingMovie.title);
      setCode(editingMovie.code || editingMovie.id.replace(/^m-/, ''));
      setAliases((editingMovie.aliases || []).join(', '));
      setType(editingMovie.type);
      setYear(editingMovie.year);
      setGenres((editingMovie.genres || []).join(', '));
      setLanguages((editingMovie.languages || []).join(', '));
      setRating(editingMovie.rating);
      setPoster(editingMovie.poster);
      setSynopsis(editingMovie.synopsis);
      setTelegramChannelUrl(editingMovie.telegramChannelUrl || '');

      // Load qualities and ensure episodes are populated
      let loadedQualities = editingMovie.qualities && editingMovie.qualities.length > 0 ? [...editingMovie.qualities] : [];

      // Check if top-level episodes have distinct quality labels not in loadedQualities
      if (editingMovie.episodes && editingMovie.episodes.length > 0) {
        const distinctLabels = new Set<string>();
        editingMovie.episodes.forEach(ep => {
          ep.links?.forEach(l => {
            if (l.label && l.label.trim()) distinctLabels.add(l.label.trim());
          });
        });

        distinctLabels.forEach(lbl => {
          const exists = loadedQualities.some(q => q.label.toLowerCase() === lbl.toLowerCase());
          if (!exists) {
            loadedQualities.push({ label: lbl, size: '', url: '', episodes: [] });
          }
        });
      }

      if (loadedQualities.length === 0) {
        loadedQualities = [{ label: '720p HD', size: '1.2 GB', url: '', episodes: [] }];
      }

      // Check if any quality already has episodes
      const anyQualityHasEps = loadedQualities.some(q => Array.isArray(q.episodes) && q.episodes.length > 0);
      const enrichedQualities = loadedQualities.map((q) => {
        if (!anyQualityHasEps && (!q.episodes || q.episodes.length === 0) && editingMovie.episodes && editingMovie.episodes.length > 0) {
          const extractedEps: EpisodeItem[] = editingMovie.episodes.map(ep => {
            const matchLink = ep.links?.find(l => l.label.toLowerCase().includes(q.label.toLowerCase()) || q.label.toLowerCase().includes(l.label.toLowerCase()));
            if (!matchLink || !matchLink.url || !matchLink.url.trim()) return null;
            return {
              season: ep.season || 1,
              episode: ep.episode,
              title: ep.title,
              url: matchLink.url.trim(),
              size: matchLink.size || q.size
            };
          }).filter((e): e is NonNullable<typeof e> => Boolean(e));

          if (extractedEps.length > 0) {
            return { ...q, episodes: extractedEps, excludedSeasons: q.excludedSeasons || [] };
          }
        }
        return {
          ...q,
          episodes: Array.isArray(q.episodes)
            ? q.episodes.map(e => ({ ...e, season: e.season || 1, title: e.title || `Episode ${e.episode}` }))
            : [],
          excludedSeasons: q.excludedSeasons || []
        };
      });

      // Discover seasons from episodes
      const sSet = new Set<number>([1]);
      if (editingMovie.episodes) {
        editingMovie.episodes.forEach(e => {
          if (e.season) sSet.add(e.season);
        });
      }
      enrichedQualities.forEach(q => {
        q.episodes?.forEach(e => {
          if (e.season) sSet.add(e.season);
        });
      });
      const discovered = Array.from(sSet).sort((a, b) => a - b);
      setExplicitSeasons(discovered);
      setActiveSeason(discovered[0] || 1);
      setSeasonLabels(editingMovie.seasonLabels ? { ...editingMovie.seasonLabels } : {});
      setEditingSeasonNum(null);
      setEditingSeasonText('');
      setSeasonToDeleteConfirm(null);

      setQualities(enrichedQualities);
    } else {
      resetForm();
    }
  }, [editingMovie, isOpen]);

  const resetForm = () => {
    setTitle('');
    setCode(String(Date.now()));
    setAliases('');
    setType('movie');
    setYear(new Date().getFullYear());
    setGenres('Action, Drama');
    setLanguages('Hindi (Original)');
    setRating(7.8);
    setPoster('https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&q=80');
    setSynopsis('');
    setTelegramChannelUrl('');
    setExplicitSeasons([1]);
    setActiveSeason(1);
    setSeasonLabels({});
    setEditingSeasonNum(null);
    setEditingSeasonText('');
    setSeasonToDeleteConfirm(null);
    setQualities([
      { label: '480p SD', url: 'https://example.com/dl/480p' },
      { label: '720p HD', url: 'https://example.com/dl/720p' },
      { label: '1080p FHD', url: 'https://example.com/dl/1080p' }
    ]);
    setErrorMsg(null);
  };

  if (!isOpen) return null;

  const handleAiAutoFill = async () => {
    if (!title.trim()) {
      setErrorMsg('Please enter at least a title before auto-filling.');
      return;
    }
    setErrorMsg(null);
    setIsAiLoading(true);

    try {
      const res = await fetch('/api/ai/enrich-movie', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim() })
      });
      const data = await res.json();

      if (data.title) setTitle(data.title);
      if (data.aliases) setAliases(Array.isArray(data.aliases) ? data.aliases.join(', ') : data.aliases);
      if (data.type) setType(data.type);
      if (data.year) setYear(Number(data.year));
      if (data.genres) setGenres(Array.isArray(data.genres) ? data.genres.join(', ') : data.genres);
      if (data.languages) setLanguages(Array.isArray(data.languages) ? data.languages.join(', ') : data.languages);
      if (data.rating) setRating(Number(data.rating));
      if (data.synopsis) setSynopsis(data.synopsis);
      if (data.qualities && Array.isArray(data.qualities) && data.qualities.length > 0) {
        setQualities(data.qualities);
      }
    } catch (err: any) {
      console.warn('AI Auto fill error:', err);
    } finally {
      setIsAiLoading(false);
    }
  };

  const isSeriesOrDrama = type === 'series' || type === 'anime' || type === 'kdrama' || type === 'jdrama' || type === 'cdrama';

  const handleAddQuality = () => {
    setQualities([...qualities, { label: '4K Ultra HD', url: '' }]);
  };

  const handleRemoveQuality = (index: number) => {
    setQualities(qualities.filter((_, i) => i !== index));
    if (expandedQualityIdx === index) setExpandedQualityIdx(null);
  };

  const handleQualityChange = (index: number, field: keyof QualityLink, value: string) => {
    const next = [...qualities];
    next[index] = { ...next[index], [field]: value };
    setQualities(next);
  };

  // Toggle quality inclusion in the active season (so Season 1 can exclude 480p without removing it from Season 2)
  const handleToggleSeasonQuality = (qIdx: number, targetSeason = activeSeason) => {
    const next = [...qualities];
    const q = next[qIdx];
    const currentExcluded = q.excludedSeasons ? [...q.excludedSeasons] : [];
    const isCurrentlyExcluded = currentExcluded.includes(targetSeason);

    if (isCurrentlyExcluded) {
      // Re-enable in this season
      q.excludedSeasons = currentExcluded.filter(s => s !== targetSeason);
    } else {
      // Exclude from this season
      q.excludedSeasons = [...currentExcluded, targetSeason];
      // Also clear any episodes for this season from this quality
      if (q.episodes) {
        q.episodes = q.episodes.filter(e => (e.season || 1) !== targetSeason);
      }
    }
    setQualities(next);
  };

  // Add a new season (e.g. Season 2, Season 3)
  const handleAddSeason = () => {
    const nextS = Math.max(...availableSeasons, 1) + 1;
    setExplicitSeasons(prev => Array.from(new Set([...prev, nextS])).sort((a, b) => a - b));
    setActiveSeason(nextS);
    setSeasonToDeleteConfirm(null);
    // Automatically add first 10 episodes to the active quality or first quality
    const qIndex = expandedQualityIdx !== null ? expandedQualityIdx : 0;
    if (qualities[qIndex]) {
      handleAddTenEpisodes(qIndex, nextS);
      setExpandedQualityIdx(qIndex);
    }
  };

  const handleSaveSeasonLabel = (sNum: number) => {
    const trimmed = editingSeasonText.trim();
    setSeasonLabels(prev => {
      const next = { ...prev };
      if (!trimmed || trimmed === `Season ${sNum}`) {
        delete next[String(sNum)];
      } else {
        next[String(sNum)] = trimmed;
      }
      return next;
    });
    setEditingSeasonNum(null);
    setEditingSeasonText('');
  };

  // Permanently delete a season and its episodes (safe inline confirmation without window.confirm)
  const confirmDeleteSeason = (seasonToDelete: number) => {
    if (availableSeasons.length <= 1) return;
    const nextQualities = qualities.map(q => ({
      ...q,
      episodes: (q.episodes || []).filter(e => (e.season || 1) !== seasonToDelete),
      excludedSeasons: (q.excludedSeasons || []).filter(s => s !== seasonToDelete)
    }));
    setQualities(nextQualities);
    setSeasonLabels(prev => {
      const next = { ...prev };
      delete next[String(seasonToDelete)];
      return next;
    });
    if (editingSeasonNum === seasonToDelete) {
      setEditingSeasonNum(null);
      setEditingSeasonText('');
    }
    const remaining = availableSeasons.filter(s => s !== seasonToDelete);
    const newRemaining = remaining.length > 0 ? remaining : [1];
    setExplicitSeasons(newRemaining);
    setActiveSeason(newRemaining.includes(activeSeason) && activeSeason !== seasonToDelete ? activeSeason : newRemaining[0]);
    setSeasonToDeleteConfirm(null);
  };

  // Add 10 episodes in one click for the active season
  const handleAddTenEpisodes = (qIdx: number, targetSeason = activeSeason) => {
    const next = [...qualities];
    const targetQ = next[qIdx];
    const currentEps = targetQ.episodes ? [...targetQ.episodes] : [];
    const seasonEps = currentEps.filter(e => (e.season || 1) === targetSeason);
    const lastEpNum = seasonEps.length > 0 ? Math.max(...seasonEps.map(e => e.episode)) : 0;

    const newTen: EpisodeItem[] = [];
    for (let i = 1; i <= 10; i++) {
      const epNumber = lastEpNum + i;
      newTen.push({
        season: targetSeason,
        episode: epNumber,
        title: `Episode ${epNumber}`,
        url: ''
      });
    }

    targetQ.episodes = [...currentEps, ...newTen];
    setQualities(next);

    // Switch page to the newly added episodes
    const seasonTotal = targetQ.episodes.filter(e => (e.season || 1) === targetSeason).length;
    const newPage = Math.ceil(seasonTotal / 10);
    setEpPages(prev => ({ ...prev, [`${qIdx}_s${targetSeason}`]: newPage }));
  };

  // Add single episode to the active season
  const handleAddSingleEpisode = (qIdx: number, targetSeason = activeSeason) => {
    const next = [...qualities];
    const targetQ = next[qIdx];
    const currentEps = targetQ.episodes ? [...targetQ.episodes] : [];
    const seasonEps = currentEps.filter(e => (e.season || 1) === targetSeason);
    const nextEpNum = seasonEps.length > 0 ? Math.max(...seasonEps.map(e => e.episode)) + 1 : 1;

    targetQ.episodes = [
      ...currentEps,
      {
        season: targetSeason,
        episode: nextEpNum,
        title: `Episode ${nextEpNum}`,
        url: ''
      }
    ];
    setQualities(next);

    const seasonTotal = targetQ.episodes.filter(e => (e.season || 1) === targetSeason).length;
    const newPage = Math.ceil(seasonTotal / 10);
    setEpPages(prev => ({ ...prev, [`${qIdx}_s${targetSeason}`]: newPage }));
  };

  // Remove episode from current quality and active season
  const handleRemoveEpisode = (qIdx: number, epNumber: number, targetSeason = activeSeason) => {
    const next = [...qualities];
    const targetQ = next[qIdx];
    if (!targetQ.episodes) return;
    targetQ.episodes = targetQ.episodes.filter(e => !(e.episode === epNumber && (e.season || 1) === targetSeason));
    setQualities(next);
  };

  // Remove episode from ALL qualities for active season permanently
  const handleRemoveEpisodeFromAllQualities = (epNumber: number, targetSeason = activeSeason) => {
    const next = qualities.map(q => ({
      ...q,
      episodes: (q.episodes || []).filter(e => !(e.episode === epNumber && (e.season || 1) === targetSeason))
    }));
    setQualities(next);
  };

  // Update episode field
  const handleUpdateEpisode = (qIdx: number, epNumber: number, field: keyof EpisodeItem, value: any, targetSeason = activeSeason) => {
    const next = [...qualities];
    const targetQ = next[qIdx];
    if (!targetQ.episodes) return;
    targetQ.episodes = targetQ.episodes.map(e => {
      if (e.episode === epNumber && (e.season || 1) === targetSeason) {
        return { ...e, [field]: value };
      }
      return e;
    });
    setQualities(next);
  };

  // Bulk paste links for active season (one link or file ID per line)
  const handleBulkPasteEpisodes = (qIdx: number, text: string, targetSeason = activeSeason) => {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return;

    const next = [...qualities];
    const targetQ = next[qIdx];
    const existing = targetQ.episodes ? [...targetQ.episodes] : [];
    const seasonEps = existing.filter(e => (e.season || 1) === targetSeason);
    const lastEpNum = seasonEps.length > 0 ? Math.max(...seasonEps.map(e => e.episode)) : 0;

    const pastedEps: EpisodeItem[] = lines.map((line, idx) => {
      const epNumber = lastEpNum + idx + 1;
      return {
        season: targetSeason,
        episode: epNumber,
        title: `Episode ${epNumber}`,
        url: line
      };
    });

    targetQ.episodes = [...existing, ...pastedEps];
    setQualities(next);
    setBulkPasteIdx(null);
    setBulkPasteText('');

    const seasonTotal = targetQ.episodes.filter(e => (e.season || 1) === targetSeason).length;
    const newPage = Math.ceil(seasonTotal / 10);
    setEpPages(prev => ({ ...prev, [`${qIdx}_s${targetSeason}`]: newPage }));
  };

  // Clear all episodes for this quality in the active season
  const handleClearEpisodes = (qIdx: number, targetSeason = activeSeason) => {
    const next = [...qualities];
    const current = next[qIdx].episodes || [];
    next[qIdx].episodes = current.filter(e => (e.season || 1) !== targetSeason);
    setQualities(next);
    setEpPages(prev => ({ ...prev, [`${qIdx}_s${targetSeason}`]: 1 }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Title is required.');
      return;
    }
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      // Clean up qualities
      const cleanedQualities = qualities
        .map(q => {
          const validEps = (q.episodes || []).filter(e => {
            const s = e.season || 1;
            if (q.excludedSeasons && q.excludedSeasons.includes(s)) return false;
            return Boolean(e.url && e.url.trim());
          });
          const hasEps = validEps.length > 0;
          const fallbackUrl = hasEps ? validEps[0].url : (q.url.trim() || 'https://t.me/Allmovie8u_bot');
          return {
            ...q,
            label: q.label.trim(),
            size: q.size?.trim(),
            url: q.url.trim() || fallbackUrl,
            episodes: validEps,
            excludedSeasons: q.excludedSeasons || []
          };
        })
        .filter(q => q.label.trim() && (q.url.trim() || (q.episodes && q.episodes.length > 0)));

      // Construct top-level episodes for backwards compatibility without resurrecting deleted episodes
      let topLevelEpisodes: any[] = [];
      if (isSeriesOrDrama) {
        // Collect distinct (season, episode) pairs
        const pairMap = new Map<string, { season: number; episode: number }>();
        cleanedQualities.forEach(q => {
          q.episodes?.forEach(ep => {
            if (ep.url && ep.url.trim()) {
              const s = ep.season || 1;
              if (q.excludedSeasons && q.excludedSeasons.includes(s)) return;
              const key = `${s}_${ep.episode}`;
              if (!pairMap.has(key)) {
                pairMap.set(key, { season: s, episode: ep.episode });
              }
            }
          });
        });

        if (pairMap.size > 0) {
          const sortedPairs = Array.from(pairMap.values()).sort((a, b) => {
            if (a.season !== b.season) return a.season - b.season;
            return a.episode - b.episode;
          });

          topLevelEpisodes = sortedPairs.map(({ season, episode: epNum }) => {
            let customEpTitle = '';
            const qLinks = cleanedQualities
              .map(q => {
                if (q.excludedSeasons && q.excludedSeasons.includes(season)) return null;
                const match = q.episodes?.find(e => e.episode === epNum && (e.season || 1) === season && e.url && e.url.trim());
                if (!match) return null;
                if (!customEpTitle && match.title && match.title.trim()) {
                  customEpTitle = match.title.trim();
                }
                return {
                  label: q.label,
                  size: match.size || q.size,
                  url: match.url
                };
              })
              .filter(Boolean);
            return {
              season,
              episode: epNum,
              title: customEpTitle || `Episode ${epNum}`,
              links: qLinks
            };
          }).filter(ep => ep.links && ep.links.length > 0);
        }
      }

      const cleanedSeasonLabels: Record<string, string> = {};
      if (isSeriesOrDrama) {
        Object.entries(seasonLabels).forEach(([k, v]) => {
          const trimmed = String(v || '').trim();
          if (trimmed && trimmed !== `Season ${k}`) {
            cleanedSeasonLabels[k] = trimmed;
          }
        });
      }

      const movieData: Partial<MovieItem> = {
        title: title.trim(),
        code: code.trim() || String(Date.now()),
        aliases: aliases.split(',').map((s) => s.trim()).filter(Boolean),
        type,
        year: Number(year) || new Date().getFullYear(),
        genres: genres.split(',').map((s) => s.trim()).filter(Boolean),
        languages: languages.split(',').map((s) => s.trim()).filter(Boolean),
        rating: Number(rating) || 7.5,
        poster: poster.trim() || 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&q=80',
        synopsis: synopsis.trim() || 'Movie/Drama series download links available.',
        qualities: cleanedQualities,
        episodes: isSeriesOrDrama ? topLevelEpisodes : [],
        seasonLabels: cleanedSeasonLabels,
        telegramChannelUrl: telegramChannelUrl.trim()
      };

      await onSave(movieData);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save movie.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {editingMovie ? 'Edit Movie & Series' : 'Add New Movie & Series'}
              </h2>
              <p className="text-xs text-slate-500">
                Setup title, aliases for Telegram search, and multiple download quality links
              </p>
            </div>
          </div>
          <button
            id="close-add-movie-modal-btn"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* AI Auto-fill helper box */}
          <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-sky-950 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-sky-600" />
                Gemini AI Smart Metadata Auto-Fill
              </span>
              <p className="text-[11px] text-sky-800 mt-0.5">
                Sirf title likhein aur "Auto-Fill" dabayein - year, genres, aliases, synopsis sab automatic fill ho jayega!
              </p>
            </div>
            <button
              id="ai-autofill-btn"
              type="button"
              onClick={handleAiAutoFill}
              disabled={isAiLoading || !title.trim()}
              className="px-3.5 py-1.5 text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white rounded-xl transition-colors shadow-xs shrink-0 flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isAiLoading ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                  Enriching...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Auto-Fill with AI
                </>
              )}
            </button>
          </div>

          {/* Primary Fields */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="movie-title-input" className="block text-xs font-bold text-slate-800 mb-1">
                Title / Name *
              </label>
              <input
                id="movie-title-input"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  type === 'anime'
                    ? 'e.g. Solo Leveling, Attack on Titan, Jujutsu Kaisen'
                    : type === 'kdrama'
                    ? 'e.g. Squid Game, Queen of Tears, Crash Landing on You'
                    : type === 'jdrama'
                    ? 'e.g. Alice in Borderland, First Love, Shogun'
                    : type === 'cdrama'
                    ? 'e.g. Hidden Love, The Untamed, Falling Into Your Smile'
                    : type === 'series'
                    ? 'e.g. Mirzapur Season 3, Panchayat, Stranger Things'
                    : 'e.g. Stree 2: Sarkate Ka Aatank, Pushpa 2'
                }
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="movie-type-select" className="block text-xs font-bold text-slate-800">
                  Content Category *
                </label>
                <span className="text-[10px] text-slate-500 font-semibold">
                  Anime, K/J/C Drama & Movies
                </span>
              </div>
              <select
                id="movie-type-select"
                value={type}
                onChange={(e) => {
                  const newType = e.target.value as ContentType;
                  setType(newType);
                  if (!editingMovie) {
                    if (newType === 'anime') {
                      if (!languages || languages.includes('Hindi (Original)')) setLanguages('Hindi Dubbed, Japanese (Original)');
                      if (!genres || genres === 'Action, Drama') setGenres('Anime, Action, Fantasy');
                    } else if (newType === 'kdrama') {
                      if (!languages || languages.includes('Hindi (Original)')) setLanguages('Hindi Dubbed, Korean (Original)');
                      if (!genres || genres === 'Action, Drama') setGenres('Romance, Drama, Thriller');
                    } else if (newType === 'jdrama') {
                      if (!languages || languages.includes('Hindi (Original)')) setLanguages('Hindi Dubbed, Japanese (Original)');
                      if (!genres || genres === 'Action, Drama') setGenres('Drama, Mystery, Thriller');
                    } else if (newType === 'cdrama') {
                      if (!languages || languages.includes('Hindi (Original)')) setLanguages('Hindi Dubbed, Chinese (Original)');
                      if (!genres || genres === 'Action, Drama') setGenres('Romance, Historical, Fantasy');
                    }
                  }
                }}
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none bg-white cursor-pointer font-semibold text-slate-900"
              >
                <option value="movie">🎬 Movie (Bollywood, Hollywood, South)</option>
                <option value="series">📺 Web Series (Hindi & English Series)</option>
                <option value="anime">⛩️ Anime (Japanese Animation & Movies)</option>
                <option value="kdrama">🇰🇷 K-Drama (Korean Drama Series)</option>
                <option value="jdrama">🇯🇵 J-Drama (Japanese Drama Series)</option>
                <option value="cdrama">🇨🇳 C-Drama (Chinese Drama Series)</option>
              </select>

              {/* Quick Category Buttons for Fast Touch Selection */}
              <div className="flex flex-wrap gap-1 mt-2">
                {[
                  { id: 'movie' as ContentType, label: '🎬 Movie' },
                  { id: 'series' as ContentType, label: '📺 Series' },
                  { id: 'anime' as ContentType, label: '⛩️ Anime' },
                  { id: 'kdrama' as ContentType, label: '🇰🇷 K-Drama' },
                  { id: 'jdrama' as ContentType, label: '🇯🇵 J-Drama' },
                  { id: 'cdrama' as ContentType, label: '🇨🇳 C-Drama' }
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    id={`btn-select-type-${item.id}`}
                    onClick={() => {
                      setType(item.id);
                      if (!editingMovie) {
                        if (item.id === 'anime') {
                          if (!languages || languages.includes('Hindi (Original)')) setLanguages('Hindi Dubbed, Japanese (Original)');
                          if (!genres || genres === 'Action, Drama') setGenres('Anime, Action, Fantasy');
                        } else if (item.id === 'kdrama') {
                          if (!languages || languages.includes('Hindi (Original)')) setLanguages('Hindi Dubbed, Korean (Original)');
                          if (!genres || genres === 'Action, Drama') setGenres('Romance, Drama, Thriller');
                        } else if (item.id === 'jdrama') {
                          if (!languages || languages.includes('Hindi (Original)')) setLanguages('Hindi Dubbed, Japanese (Original)');
                          if (!genres || genres === 'Action, Drama') setGenres('Drama, Mystery, Thriller');
                        } else if (item.id === 'cdrama') {
                          if (!languages || languages.includes('Hindi (Original)')) setLanguages('Hindi Dubbed, Chinese (Original)');
                          if (!genres || genres === 'Action, Drama') setGenres('Romance, Historical, Fantasy');
                        }
                      }
                    }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer border ${
                      type === item.id
                        ? 'bg-sky-600 text-white border-sky-600 shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Storage Bot Movie Code & Direct Start Link */}
          <div className="bg-gradient-to-r from-sky-50/90 via-indigo-50/70 to-slate-50 p-4 rounded-2xl border border-sky-200/90 shadow-2xs space-y-3">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 font-bold text-xs text-sky-950">
                  <span className="p-1 rounded bg-sky-600 text-white text-[10px]">🔑</span>
                  <span>Bot Deep Link & Code</span>
                </div>
                <p className="text-[11px] text-sky-900 mt-0.5">
                  Is code ko aap <code>https://t.me/Allmovie8u_bot?start=CODE</code> me use kar sakte hain. Telegram me <code>/start</code> karte hi ye movie turant send ho jayegi!
                </p>
              </div>
              <button
                type="button"
                id="generate-new-code-btn"
                onClick={() => setCode(String(Date.now()))}
                className="px-2.5 py-1 text-[11px] font-bold text-sky-700 bg-white border border-sky-300 rounded-xl hover:bg-sky-50 shadow-2xs cursor-pointer shrink-0 transition-colors"
              >
                ⚡ Generate New Code
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="movie-code-input" className="block text-[11px] font-bold text-slate-700 mb-1">
                  Movie Code (Unique ID) *
                </label>
                <input
                  id="movie-code-input"
                  type="text"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.trim())}
                  placeholder="e.g. 1789372253275"
                  className="w-full px-3.5 py-2 text-xs font-mono font-bold bg-white rounded-xl border border-sky-300 focus:ring-2 focus:ring-sky-500 focus:outline-none text-sky-950 shadow-2xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Direct Bot Start Link:
                </label>
                <div className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-xl border border-sky-300 shadow-2xs">
                  <span className="text-[11px] font-mono text-sky-800 truncate flex-1 select-all font-semibold">
                    https://t.me/Allmovie8u_bot?start={code || 'CODE'}
                  </span>
                  <button
                    type="button"
                    id="copy-storage-bot-link-btn"
                    onClick={() => {
                      navigator.clipboard.writeText(`https://t.me/Allmovie8u_bot?start=${code || ''}`);
                    }}
                    title="Copy Deep Link"
                    className="px-2.5 py-1 text-[10px] font-bold bg-sky-600 hover:bg-sky-700 text-white rounded-lg cursor-pointer shrink-0 transition-colors shadow-2xs"
                  >
                    Copy Link
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Aliases & Search Triggers */}
          <div>
            <label htmlFor="movie-aliases-input" className="block text-xs font-bold text-slate-800 mb-1">
              Search Aliases / Trigger Keywords (Comma separated)
            </label>
            <input
              id="movie-aliases-input"
              type="text"
              value={aliases}
              onChange={(e) => setAliases(e.target.value)}
              placeholder="e.g. stree 2, stree2, sarkate ka aatank, stree part 2"
              className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none font-mono"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Jab Telegram user inme se koi bhi word type karega, to bot automatically is movie ke links bhejega.
            </p>
          </div>

          {/* Metadata Row: Year, Rating, Languages, Genres */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="movie-year-input" className="block text-xs font-bold text-slate-800 mb-1">Release Year</label>
              <input
                id="movie-year-input"
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="movie-rating-input" className="block text-xs font-bold text-slate-800 mb-1">IMDb Rating</label>
              <input
                id="movie-rating-input"
                type="number"
                step="0.1"
                min="1"
                max="10"
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="movie-languages-input" className="block text-xs font-bold text-slate-800 mb-1">Audio Languages</label>
              <input
                id="movie-languages-input"
                type="text"
                value={languages}
                onChange={(e) => setLanguages(e.target.value)}
                placeholder="Hindi, Dual Audio"
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="movie-genres-input" className="block text-xs font-bold text-slate-800 mb-1">Genres</label>
              <input
                id="movie-genres-input"
                type="text"
                value={genres}
                onChange={(e) => setGenres(e.target.value)}
                placeholder="Action, Thriller"
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Poster & Synopsis */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="movie-poster-input" className="block text-xs font-bold text-slate-800 mb-1">
                Poster Image URL
              </label>
              <input
                id="movie-poster-input"
                type="url"
                value={poster}
                onChange={(e) => setPoster(e.target.value)}
                placeholder="https://..."
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none font-mono"
              />
              {poster && (
                <div className="mt-2 h-24 w-20 rounded-lg overflow-hidden border border-slate-200">
                  <img
                    src={poster}
                    alt="Preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
            </div>

            <div>
              <label htmlFor="movie-synopsis-input" className="block text-xs font-bold text-slate-800 mb-1">
                Storyline / Synopsis
              </label>
              <textarea
                id="movie-synopsis-input"
                rows={4}
                value={synopsis}
                onChange={(e) => setSynopsis(e.target.value)}
                placeholder="Brief summary of the movie or drama series..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Download Quality Links Builder */}
          <div className="border-t border-slate-200 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Download Quality Buttons (480p, 720p, 1080p)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Telegram me user in buttons par click karke movie download ya watch kar sakta hai.
                </p>
              </div>

              <button
                id="add-quality-row-btn"
                type="button"
                onClick={handleAddQuality}
                className="flex items-center gap-1 px-3 py-1 text-xs font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Quality
              </button>
            </div>

            {/* Explanatory Help Card for Telegram File Links vs Direct File */}
            <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3 text-[11px] text-sky-900 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5 text-sky-950">
                <Info className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                Button par click karne se kya open hota hai? (3 Supported Types):
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[10px] leading-tight">
                <li className="p-2 rounded-lg bg-white border border-sky-100">
                  <span className="font-bold text-sky-800 flex items-center gap-1 mb-0.5">
                    ✈️ Telegram Post Link
                  </span>
                  <code>https://t.me/channel/123</code>
                  <div className="text-slate-500 mt-1">Telegram me direct channel post khulega jahan file download kar sakte hain.</div>
                </li>
                <li className="p-2 rounded-lg bg-white border border-sky-100">
                  <span className="font-bold text-emerald-800 flex items-center gap-1 mb-0.5">
                    🌐 Cloud / Drive Link
                  </span>
                  <code>https://drive.google.com/...</code>
                  <div className="text-slate-500 mt-1">Browser me Google Drive / TeraBox / Cloud download link khulega.</div>
                </li>
                <li className="p-2 rounded-lg bg-white border border-sky-100">
                  <span className="font-bold text-purple-800 flex items-center gap-1 mb-0.5">
                    📦 Direct File ID (Telegram)
                  </span>
                  <code>BAACAgU...</code>
                  <div className="text-slate-500 mt-1">Bot chat me direct file bhej dega! (Bot ko koi bhi video bhejkar uska File ID pa sakte hain).</div>
                </li>
              </ul>
            </div>

            {/* Series / Drama / Anime Season Selector Bar */}
            {isSeriesOrDrama && (
              <div className="flex flex-col gap-2.5 p-3 rounded-xl bg-sky-50/90 border border-sky-200 shadow-2xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-bold text-sky-950 flex items-center gap-1.5 mr-1">
                      <Sparkles className="w-3.5 h-3.5 text-sky-600" />
                      Seasons:
                    </span>

                    {availableSeasons.map((sNum) => {
                      const isCurrent = activeSeason === sNum;
                      const isEditingThisSeason = editingSeasonNum === sNum;
                      const seasonLabel = getSeasonLabel(sNum);
                      const seasonEpCount = qualities.reduce((acc, q) => {
                        return acc + (q.episodes?.filter(e => (e.season || 1) === sNum).length || 0);
                      }, 0);

                      return (
                        <div
                          key={sNum}
                          className={`inline-flex items-center rounded-lg transition-all shadow-2xs ${
                            isCurrent
                              ? 'bg-sky-600 text-white ring-2 ring-sky-300'
                              : 'bg-white text-slate-700 hover:bg-sky-100/60 border border-slate-200'
                          }`}
                        >
                          {isEditingThisSeason ? (
                            <div className="flex items-center gap-1 px-2 py-1">
                              <span className="text-xs">🌟</span>
                              <input
                                type="text"
                                autoFocus
                                value={editingSeasonText}
                                onChange={(e) => setEditingSeasonText(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveSeasonLabel(sNum);
                                  } else if (e.key === 'Escape') {
                                    setEditingSeasonNum(null);
                                    setEditingSeasonText('');
                                  }
                                }}
                                onBlur={() => handleSaveSeasonLabel(sNum)}
                                placeholder={`Season ${sNum}`}
                                className="w-28 px-2 py-0.5 text-xs font-bold rounded bg-white text-slate-900 border border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-400"
                              />
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSaveSeasonLabel(sNum);
                                }}
                                className={`p-1 rounded transition-colors cursor-pointer ${
                                  isCurrent ? 'bg-sky-700 text-white hover:bg-sky-800' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                                }`}
                                title="Save season name"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveSeason(sNum);
                                  setSeasonToDeleteConfirm(null);
                                }}
                                className="pl-3 pr-1.5 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                              >
                                <span>🌟 {seasonLabel}</span>
                                <span className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${isCurrent ? 'bg-sky-700/60 text-sky-100' : 'bg-slate-100 text-slate-500'}`}>
                                  {seasonEpCount > 0 ? `${seasonEpCount} Ep` : 'Empty'}
                                </span>
                              </button>

                              {/* Edit season button text */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveSeason(sNum);
                                  setEditingSeasonNum(sNum);
                                  setEditingSeasonText(seasonLabel);
                                }}
                                className={`px-1.5 py-1 text-xs transition-colors cursor-pointer ${
                                  isCurrent
                                    ? 'text-sky-100 hover:text-white'
                                    : 'text-slate-400 hover:text-sky-600'
                                }`}
                                title={`Edit "${seasonLabel}" text`}
                              >
                                <Pencil className="w-3 h-3" />
                              </button>

                              {/* Direct Delete icon on each season tab if multiple seasons exist */}
                              {availableSeasons.length > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSeasonToDeleteConfirm(sNum);
                                  }}
                                  className={`pr-2 pl-0.5 py-1 text-xs transition-colors cursor-pointer ${
                                    isCurrent
                                      ? 'text-sky-200 hover:text-rose-200'
                                      : 'text-slate-400 hover:text-rose-600'
                                  }`}
                                  title={`Delete ${seasonLabel}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}

                    {/* Season Add Button */}
                    <button
                      type="button"
                      id="add-season-btn"
                      onClick={handleAddSeason}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg transition-colors cursor-pointer shadow-2xs"
                      title="Naya season add karein (e.g. Season 2, Season 3)"
                    >
                      <Plus className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Add Season</span>
                    </button>

                    {/* Prominent Season Delete Button (visible when multiple seasons exist) */}
                    {availableSeasons.length > 1 && seasonToDeleteConfirm === null && (
                      <button
                        type="button"
                        id="delete-season-btn"
                        onClick={() => setSeasonToDeleteConfirm(activeSeason)}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-lg transition-colors cursor-pointer shadow-2xs"
                        title={`Delete ${getSeasonLabel(activeSeason)} and all its episodes`}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                        <span>Delete {getSeasonLabel(activeSeason)}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Confirmation when user clicks Delete Season */}
                {seasonToDeleteConfirm !== null && (
                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-xs animate-fade-in">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span className="font-bold text-rose-900">
                        Kya aap sach me <b>{getSeasonLabel(seasonToDeleteConfirm)}</b> aur uske sabhi episodes permanently delete karna chahte hain?
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        id="confirm-delete-season-yes-btn"
                        onClick={() => confirmDeleteSeason(seasonToDeleteConfirm)}
                        className="px-3 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition-colors cursor-pointer shadow-xs"
                      >
                        Yes, Delete {getSeasonLabel(seasonToDeleteConfirm)}
                      </button>
                      <button
                        type="button"
                        id="confirm-delete-season-cancel-btn"
                        onClick={() => setSeasonToDeleteConfirm(null)}
                        className="px-3 py-1.5 text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg cursor-pointer transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-3">
              {qualities.map((q, idx) => {
                const trimmedUrl = (q.url || '').trim();
                const isTelegramLink = trimmedUrl.startsWith('https://t.me/') || trimmedUrl.startsWith('http://t.me/');
                const isFileId = !trimmedUrl.startsWith('http://') && !trimmedUrl.startsWith('https://') && !trimmedUrl.startsWith('tg://') && trimmedUrl.length > 15;
                const isCloudLink = trimmedUrl.startsWith('http://') || trimmedUrl.startsWith('https://');

                const allQEpisodes = q.episodes || [];
                const qEpisodes = allQEpisodes.filter(e => (e.season || 1) === activeSeason);
                const totalEps = qEpisodes.length;
                const PAGE_SIZE = 10;
                const totalPages = Math.max(1, Math.ceil(totalEps / PAGE_SIZE));
                const pageKey = `${idx}_s${activeSeason}`;
                const currentPage = Math.min(Math.max(1, epPages[pageKey] || 1), totalPages);
                const startIndex = (currentPage - 1) * PAGE_SIZE;
                const isExcludedInActiveSeason = isSeriesOrDrama && Boolean(q.excludedSeasons?.includes(activeSeason));

                if (isExcludedInActiveSeason) {
                  return (
                    <div key={idx} className="p-3 rounded-xl bg-slate-100/90 border border-dashed border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-xs text-slate-500 line-through">{q.label || 'Quality'}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                          🚫 {getSeasonLabel(activeSeason)} me disabled hai
                        </span>
                        <span className="text-[11px] text-slate-500">
                          (Doosre seasons me ye quality available rahegi)
                        </span>
                      </div>
                      <div className="flex items-center gap-2 self-end sm:self-auto">
                        <button
                          type="button"
                          onClick={() => handleToggleSeasonQuality(idx, activeSeason)}
                          className="px-2.5 py-1 text-xs font-bold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 rounded-lg transition-colors cursor-pointer shadow-2xs"
                        >
                          ➕ Enable in {getSeasonLabel(activeSeason)}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveQuality(idx)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete Quality completely from ALL seasons"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                }

                const endIndex = Math.min(startIndex + PAGE_SIZE, totalEps);
                const pageEpisodes = qEpisodes.slice(startIndex, endIndex);
                const isExpanded = expandedQualityIdx === idx;

                return (
                  <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                      <div className="w-32 sm:w-36">
                        <input
                          id={`quality-label-${idx}`}
                          type="text"
                          value={q.label}
                          onChange={(e) => handleQualityChange(idx, 'label', e.target.value)}
                          placeholder="e.g. 480p SD"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-semibold"
                        />
                      </div>
                      <div className="flex-1 min-w-[200px]">
                        <input
                          id={`quality-url-${idx}`}
                          type="text"
                          value={q.url}
                          onChange={(e) => handleQualityChange(idx, 'url', e.target.value)}
                          placeholder={isSeriesOrDrama ? 'Default Link or Main File ID (Optional if episodes added below)' : 'Telegram Link (https://t.me/...) / Cloud URL / Telegram File ID'}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-mono"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isSeriesOrDrama && (
                          <button
                            type="button"
                            onClick={() => handleToggleSeasonQuality(idx, activeSeason)}
                            className="px-2 py-1 text-[11px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors cursor-pointer"
                            title={`Ye quality (${q.label}) sirf Season ${activeSeason} se hataein (Season 2 me safe rahegi)`}
                          >
                            Remove from S{activeSeason}
                          </button>
                        )}
                        <button
                          id={`remove-quality-btn-${idx}`}
                          type="button"
                          onClick={() => handleRemoveQuality(idx)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete Quality completely from ALL seasons"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Dynamic Link Type Tag */}
                    {trimmedUrl && (
                      <div className="flex items-center gap-2 text-[10px] pl-1">
                        <span className="text-slate-400">Action:</span>
                        {isTelegramLink ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-sky-700 bg-sky-100 px-2 py-0.5 rounded-md">
                            ✈️ Telegram Post Link — Click karne par Telegram channel post open hoga
                          </span>
                        ) : isFileId ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-md">
                            📦 Telegram File ID — Click karne par Bot seedha chat me ye file send karega!
                          </span>
                        ) : isCloudLink ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">
                            🌐 Web / Cloud Download Link — Click karne par browser download page khulega
                          </span>
                        ) : null}
                      </div>
                    )}

                    {/* Series / Drama / Anime Episode Buttons Manager */}
                    {isSeriesOrDrama && (
                      <div className="mt-2 pt-2 border-t border-slate-200">
                        {/* Quality Episode Accordion Bar */}
                        <div className="flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => setExpandedQualityIdx(isExpanded ? null : idx)}
                            className="flex items-center gap-2 text-xs font-bold text-sky-800 hover:text-sky-950 transition-colors cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-sky-600 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-sky-600 shrink-0" />
                            )}
                            <span className="flex items-center gap-1.5">
                              <Tv className="w-3.5 h-3.5 text-sky-600" />
                              Episodes for {q.label || 'this quality'} ({getSeasonLabel(activeSeason)})
                            </span>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-100 text-sky-700">
                              {totalEps} Episodes {totalEps > 10 ? `(${totalPages} Pages)` : ''}
                            </span>
                          </button>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleAddTenEpisodes(idx, activeSeason)}
                              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-sky-700 bg-sky-100 hover:bg-sky-200 rounded-lg transition-colors cursor-pointer shadow-2xs"
                              title="10 episodes ek click me add karein"
                            >
                              <Plus className="w-3 h-3" />
                              <span>+10 Episodes</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedQualityIdx(idx);
                                setBulkPasteIdx(bulkPasteIdx === idx ? null : idx);
                              }}
                              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                              title="Multiple links copy-paste karein"
                            >
                              <ClipboardList className="w-3 h-3 text-slate-500" />
                              <span>Bulk Paste</span>
                            </button>
                          </div>
                        </div>

                        {/* Expanded Episodes Area */}
                        {isExpanded && (
                          <div className="mt-2.5 p-3 rounded-xl bg-white border border-sky-100 shadow-2xs space-y-3">
                            {/* Bulk Paste Box */}
                            {bulkPasteIdx === idx && (
                              <div className="p-3 rounded-lg bg-sky-50/70 border border-sky-200 space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold text-sky-950 flex items-center gap-1.5">
                                    <ClipboardList className="w-3.5 h-3.5 text-sky-600" />
                                    Bulk Paste {getSeasonLabel(activeSeason)} Episode Links / Telegram File IDs:
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setBulkPasteIdx(null)}
                                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <p className="text-[11px] text-sky-800">
                                  Har line me {getSeasonLabel(activeSeason)} ke ek episode ka link ya Telegram File ID paste karein:
                                </p>
                                <textarea
                                  rows={4}
                                  value={bulkPasteText}
                                  onChange={(e) => setBulkPasteText(e.target.value)}
                                  placeholder={`https://t.me/channel/101\nhttps://t.me/channel/102\nhttps://t.me/channel/103\n...`}
                                  className="w-full p-2 text-xs font-mono rounded-lg border border-sky-300 bg-white focus:ring-2 focus:ring-sky-500 focus:outline-none"
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setBulkPasteIdx(null)}
                                    className="px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleBulkPasteEpisodes(idx, bulkPasteText, activeSeason)}
                                    className="px-3 py-1 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-lg cursor-pointer shadow-2xs"
                                  >
                                    Apply Episodes
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Toolbar: Actions & 10-per-line Pagination Controls */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[11px] font-bold text-slate-700 mr-1">
                                  {totalEps} Episodes ({getSeasonLabel(activeSeason)})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleAddTenEpisodes(idx, activeSeason)}
                                  className="px-2 py-0.5 text-[11px] font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-md transition-colors cursor-pointer"
                                >
                                  ⚡ +10 Episodes
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleAddSingleEpisode(idx, activeSeason)}
                                  className="px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                                >
                                  +1 Ep
                                </button>
                                {totalEps > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleClearEpisodes(idx, activeSeason)}
                                    className="px-2 py-0.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                                  >
                                    Clear S{activeSeason}
                                  </button>
                                )}
                              </div>

                              {/* 10 Episodes Per Page Pagination */}
                              {totalPages > 1 && (
                                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                                  <button
                                    type="button"
                                    disabled={currentPage <= 1}
                                    onClick={() => setEpPages(prev => ({ ...prev, [pageKey]: currentPage - 1 }))}
                                    className="px-2 py-0.5 text-[11px] font-bold text-slate-700 bg-white border border-slate-200 rounded disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer flex items-center gap-0.5"
                                  >
                                    <ChevronLeft className="w-3 h-3" />
                                    <span>Prev</span>
                                  </button>

                                  {/* Page tabs */}
                                  <div className="flex items-center gap-1">
                                    {Array.from({ length: totalPages }, (_, pIdx) => {
                                      const pNum = pIdx + 1;
                                      const pStart = (pNum - 1) * PAGE_SIZE + 1;
                                      const pEnd = Math.min(pNum * PAGE_SIZE, totalEps);
                                      const isActive = pNum === currentPage;
                                      return (
                                        <button
                                          key={pNum}
                                          type="button"
                                          onClick={() => setEpPages(prev => ({ ...prev, [pageKey]: pNum }))}
                                          className={`px-2 py-0.5 text-[10px] font-bold rounded transition-colors cursor-pointer ${
                                            isActive
                                              ? 'bg-sky-600 text-white shadow-2xs'
                                              : 'text-slate-600 hover:bg-white'
                                          }`}
                                          title={`Episodes ${pStart} to ${pEnd}`}
                                        >
                                          Page {pNum} ({pStart}-{pEnd})
                                        </button>
                                      );
                                    })}
                                  </div>

                                  <button
                                    type="button"
                                    disabled={currentPage >= totalPages}
                                    onClick={() => setEpPages(prev => ({ ...prev, [pageKey]: currentPage + 1 }))}
                                    className="px-2 py-0.5 text-[11px] font-bold text-slate-700 bg-white border border-slate-200 rounded disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 cursor-pointer flex items-center gap-0.5"
                                  >
                                    <span>Next</span>
                                    <ChevronRight className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* 10 Episodes List for Current Page */}
                            {totalEps === 0 ? (
                              <div className="py-4 text-center text-xs text-slate-400 space-y-1.5">
                                <p>{getSeasonLabel(activeSeason)} ke liye abhi koi episodes add nahi kiye gaye hain.</p>
                                <button
                                  type="button"
                                  onClick={() => handleAddTenEpisodes(idx, activeSeason)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  Add First 10 Episodes for {getSeasonLabel(activeSeason)} (Ep 1 - 10)
                                </button>
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-1 flex items-center justify-between">
                                  <span>{getSeasonLabel(activeSeason)} Episodes (Showing {startIndex + 1} to {endIndex} of {totalEps}) — 10 per page</span>
                                  <span>Page {currentPage} of {totalPages}</span>
                                </div>

                                {pageEpisodes.map((ep) => {
                                  return (
                                    <div
                                      key={`${ep.season || activeSeason}_${ep.episode}`}
                                      className="flex items-center gap-1.5 p-1.5 rounded-lg bg-slate-50 hover:bg-sky-50/50 border border-slate-200 transition-colors"
                                    >
                                      {/* Episode Title / Number Text */}
                                      <div className="w-32 sm:w-36 shrink-0">
                                        <input
                                          type="text"
                                          value={ep.title || ''}
                                          onChange={(e) => handleUpdateEpisode(idx, ep.episode, 'title', e.target.value, activeSeason)}
                                          placeholder={`Episode ${ep.episode}`}
                                          className="w-full px-2.5 py-1 text-xs font-semibold rounded border border-slate-300 bg-white text-slate-800"
                                        />
                                      </div>

                                      {/* Ep URL or File ID */}
                                      <div className="flex-1 min-w-0">
                                        <input
                                          type="text"
                                          value={ep.url || ''}
                                          onChange={(e) => handleUpdateEpisode(idx, ep.episode, 'url', e.target.value, activeSeason)}
                                          placeholder="Telegram Post Link (https://t.me/...) / Cloud Link / File ID"
                                          className="w-full px-2 py-1 text-xs font-mono rounded border border-slate-300 bg-white"
                                        />
                                      </div>

                                      {/* Remove Ep Actions */}
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveEpisode(idx, ep.episode, activeSeason)}
                                          className="p-1 text-slate-400 hover:text-amber-600 rounded hover:bg-amber-50 transition-colors cursor-pointer"
                                          title={`Remove Episode ${ep.episode} from ${getSeasonLabel(activeSeason)} (this quality)`}
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveEpisodeFromAllQualities(ep.episode, activeSeason)}
                                          className="px-1.5 py-0.5 text-[10px] font-bold text-rose-600 hover:text-white bg-rose-50 hover:bg-rose-600 border border-rose-200 rounded transition-colors cursor-pointer"
                                          title={`Delete Episode ${ep.episode} from ${getSeasonLabel(activeSeason)} across all qualities`}
                                        >
                                          Delete All
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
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
          </div>

          {/* Optional Telegram Channel */}
          <div className="border-t border-slate-100 pt-3">
            <div>
              <label htmlFor="telegram-channel-url-input" className="block text-[11px] font-bold text-slate-700 mb-1">
                📢 Official Telegram Channel Link (Optional)
              </label>
              <input
                id="telegram-channel-url-input"
                type="text"
                value={telegramChannelUrl}
                onChange={(e) => setTelegramChannelUrl(e.target.value)}
                placeholder="https://t.me/your_channel"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-mono"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Subscribers ko Telegram me movie card ke sath &quot;📢 Official Channel&quot; ka button dikhega.
              </p>
            </div>
          </div>

          {/* Auto Broadcast Note */}
          {!editingMovie && autoNotifyEnabled && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <b>Auto-Broadcast Active:</b> Save karte hi sabhi subscribers ko is movie ka notification automatically chala jayega.
              </span>
            </div>
          )}

          {/* Footer Submit */}
          <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200">
            <button
              id="cancel-add-movie-btn"
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              id="submit-add-movie-btn"
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl transition-colors shadow-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                  Saving...
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  {editingMovie ? 'Save Changes' : 'Publish Movie'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
