import React, { useMemo, useRef, useState } from 'react';
import {
  Zap,
  FolderOpen,
  FileText,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Search,
  Edit3,
  Trash2,
} from 'lucide-react';
import { Episode, TVShow } from '../types';
import {
  compareDriveFilesByName,
  compareEpisodes,
  getEffectiveEpisodeNumber,
  parseSeasonEpisodeFromFilename,
  sortEpisodesList,
} from '../lib/episodeSorting';

export interface ParsedBulkEpisode {
  episodeNumber: number;
  manualEpisodeNumber?: number;
  sourceFilename?: string;
  seasonNumber?: number;
  title: string;
  duration: string;
  videoUrl: string;
}

export type BulkTitleStyle = 'episode' | 'ep' | 'part';

export function formatAutoEpisodeTitle(epNum: number, style: BulkTitleStyle = 'episode'): string {
  if (style === 'ep') return `Ep ${epNum}`;
  if (style === 'part') return `Part ${epNum}`;
  return `Episode ${epNum}`;
}

/**
 * Parses arbitrary pasted text or .txt/.csv content into Episode entries with NO limit.
 * Supports:
 * - "Episode 1 - https://drive.google.com/..."
 * - "Ep 5: https://..."
 * - "My Title,https://..." (CSV)
 * - Bare URLs one per line: "https://drive.google.com/..."
 */
export function parseBulkEpisodeLines(
  rawText: string,
  startingEpisodeNumber: number,
  defaultDuration = '45min',
  titleStyle: BulkTitleStyle = 'episode'
): ParsedBulkEpisode[] {
  const startNum = Math.max(1, Math.floor(Number(startingEpisodeNumber) || 1));
  const lines = (rawText || '').split(/\r?\n/);
  const urlGlobalRegex = /https?:\/\/[^\s"'<>|,;]+/gi;
  const rawItems: Array<{
    videoUrl: string;
    labelPart: string;
    parsedSeason: number | null;
    parsedEpisode: number | null;
  }> = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Extract EVERY link on the line (handles both 1-link-per-line and space/comma-separated pastes)
    const matches = Array.from(line.matchAll(urlGlobalRegex));
    if (matches.length === 0) continue;

    if (matches.length === 1) {
      const m = matches[0];
      const videoUrl = m[0].replace(/[),;]+$/, '').trim();

      let labelPart = line.slice(0, m.index ?? 0).trim();
      labelPart = labelPart.replace(/[-–—:|,\t]+$/, '').replace(/^["']|["']$/g, '').trim();

      if (labelPart.includes(',')) {
        const cols = labelPart
          .split(',')
          .map((c) => c.trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean);
        const textCol = cols.find((c) => !/^\d+$/.test(c));
        labelPart = textCol || cols[0] || '';
      }

      const parsedSE = labelPart
        ? parseSeasonEpisodeFromFilename(labelPart)
        : { seasonNumber: null, episodeNumber: null };

      rawItems.push({
        videoUrl,
        labelPart,
        parsedSeason: parsedSE.seasonNumber,
        parsedEpisode: parsedSE.episodeNumber,
      });
    } else {
      for (const m of matches) {
        const videoUrl = m[0].replace(/[),;]+$/, '').trim();
        if (!videoUrl) continue;
        rawItems.push({
          videoUrl,
          labelPart: '',
          parsedSeason: null,
          parsedEpisode: null,
        });
      }
    }
  }

  // Sort globally by Season ASC -> Episode ASC -> Natural filename sort ASC (never paste/Drive order)
  const hasAnyParsedNum = rawItems.some(
    (item) => item.parsedSeason !== null || item.parsedEpisode !== null
  );
  const orderedItems = hasAnyParsedNum
    ? [...rawItems].sort((a, b) =>
        compareEpisodes(
          {
            seasonNumber: a.parsedSeason ?? undefined,
            episodeNumber: a.parsedEpisode ?? undefined,
            sourceFilename: a.labelPart || undefined,
            title: a.labelPart || undefined,
          },
          {
            seasonNumber: b.parsedSeason ?? undefined,
            episodeNumber: b.parsedEpisode ?? undefined,
            sourceFilename: b.labelPart || undefined,
            title: b.labelPart || undefined,
          },
          1,
          1
        )
      )
    : rawItems;

  const usedNumbersBySeason = new Map<number, Set<number>>();
  let fallbackCursor = startNum;

  const parsed: ParsedBulkEpisode[] = orderedItems.map((item) => {
    const bucketSeason = item.parsedSeason ?? 1;
    if (!usedNumbersBySeason.has(bucketSeason)) {
      usedNumbersBySeason.set(bucketSeason, new Set<number>());
    }
    const usedInSeason = usedNumbersBySeason.get(bucketSeason)!;

    let epNum: number;
    if (item.parsedEpisode !== null && !usedInSeason.has(item.parsedEpisode)) {
      epNum = item.parsedEpisode;
    } else {
      while (usedInSeason.has(fallbackCursor)) {
        fallbackCursor += 1;
      }
      epNum = fallbackCursor;
      fallbackCursor += 1;
    }
    usedInSeason.add(epNum);

    const title = item.labelPart || formatAutoEpisodeTitle(epNum, titleStyle);
    return {
      episodeNumber: epNum,
      ...(item.labelPart ? { sourceFilename: item.labelPart } : {}),
      ...(item.parsedSeason !== null ? { seasonNumber: item.parsedSeason } : {}),
      title,
      duration: defaultDuration.trim() || '45min',
      videoUrl: item.videoUrl,
    };
  });

  // Final pass ensures Season ASC -> Episode ASC -> Natural filename sort ASC
  return parsed.sort((a, b) => compareEpisodes(a, b, 1, 1));
}

interface BulkAddEpisodesPanelProps {
  existingShow?: TVShow | null;
  showTitle: string;
  posterUrl: string;
  onSaveBulk: (params: {
    seasonNumber: number;
    episodes: ParsedBulkEpisode[];
  }) => Promise<number>;
  onEditSingleEpisode?: (seasonNumber: number, ep: Episode) => void;
  onDeleteSingleEpisode?: (seasonNumber: number, ep: Episode) => void;
  onUpdateEpisodeNumber?: (seasonNumber: number, ep: Episode, newEpNum: number) => Promise<void>;
}

export const BulkAddEpisodesPanel: React.FC<BulkAddEpisodesPanelProps> = ({
  existingShow,
  showTitle,
  posterUrl,
  onSaveBulk,
  onEditSingleEpisode,
  onDeleteSingleEpisode,
  onUpdateEpisodeNumber,
}) => {
  const seasons = existingShow?.seasons || [];
  const defaultSeasonNumber =
    seasons.length > 0 ? seasons[seasons.length - 1].seasonNumber : 1;
  const maxEpInDefaultSeason = (() => {
    const sea = seasons.find((s) => s.seasonNumber === defaultSeasonNumber);
    if (!sea || sea.episodes.length === 0) return 0;
    return Math.max(...sea.episodes.map((e) => Number(e.episodeNumber) || 0));
  })();

  const [seasonNumber, setSeasonNumber] = useState<number>(defaultSeasonNumber);
  const [startingEpisodeNumber, setStartingEpisodeNumber] = useState<number>(
    maxEpInDefaultSeason + 1
  );
  const [rawLinksText, setRawLinksText] = useState<string>('');
  const [titleStyle, setTitleStyle] = useState<BulkTitleStyle>('episode');
  const [folderUrl, setFolderUrl] = useState<string>('');
  const [importingFolder, setImportingFolder] = useState<boolean>(false);
  const [detectedEpisodes, setDetectedEpisodes] = useState<ParsedBulkEpisode[] | null>(null);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [episodeSearch, setEpisodeSearch] = useState<string>('');
  const [visibleEpCount, setVisibleEpCount] = useState<number>(60);
  const [manualEpDrafts, setManualEpDrafts] = useState<Record<string, string>>({});
  const [savingManualEpId, setSavingManualEpId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Build season dropdown options (existing seasons + next new season)
  const seasonOptions = useMemo(() => {
    const nums = new Set<number>(seasons.map((s) => s.seasonNumber));
    nums.add(1);
    const maxSeason = nums.size > 0 ? Math.max(...Array.from(nums)) : 1;
    nums.add(maxSeason + 1);
    if (seasonNumber > 0) nums.add(seasonNumber);
    return Array.from(nums).sort((a, b) => a - b);
  }, [seasons, seasonNumber]);

  const liveParsed = useMemo(
    () => parseBulkEpisodeLines(rawLinksText, startingEpisodeNumber, '45min', titleStyle),
    [rawLinksText, startingEpisodeNumber, titleStyle]
  );

  const handleSeasonChange = (nextSeason: number) => {
    setSeasonNumber(nextSeason);
    const targetSea = seasons.find((s) => s.seasonNumber === nextSeason);
    if (targetSea && targetSea.episodes.length > 0) {
      const maxEp = Math.max(...targetSea.episodes.map((e) => Number(e.episodeNumber) || 0));
      setStartingEpisodeNumber(maxEp + 1);
    } else {
      setStartingEpisodeNumber(1);
    }
    setDetectedEpisodes(null);
    setConfirmOpen(false);
    setVisibleEpCount(60);
  };

  const handleAutoDetectLinks = () => {
    setErrorMsg('');
    setSuccessMsg('');
    const parsed = parseBulkEpisodeLines(rawLinksText, startingEpisodeNumber, '45min', titleStyle);
    if (parsed.length === 0) {
      setErrorMsg('No valid http:// or https:// links detected. Paste one link per line.');
      setDetectedEpisodes(null);
      return;
    }
    setDetectedEpisodes(parsed);
  };

  const handleImportDriveFolder = async () => {
    const cleanUrl = folderUrl.trim();
    if (!cleanUrl) {
      setErrorMsg('Paste a Google Drive folder link first.');
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setImportingFolder(true);
    try {
      const res = await fetch(`/api/drive-folder-videos?url=${encodeURIComponent(cleanUrl)}`);
      const data = (await res.json()) as {
        ok?: boolean;
        count?: number;
        files?: Array<{ id: string; name: string; url: string }>;
        error?: string;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.files) || data.files.length === 0) {
        setErrorMsg(
          data.error ||
            'Could not import folder. Make sure the Google Drive folder is set to "Anyone with the link".'
        );
        return;
      }

      const sortedFiles = [...data.files].sort(compareDriveFilesByName);
      const start = Math.max(1, Number(startingEpisodeNumber) || 1);
      const formattedLines = sortedFiles.map((file, idx) => {
        const cleanName = (file.name || '').replace(/\.[^/.]+$/, '').trim();
        const label = cleanName && cleanName !== 'Episode' ? cleanName : `Episode ${start + idx}`;
        return `${label} - ${file.url}`;
      });

      setRawLinksText((prev) => (prev.trim() ? `${prev.trim()}\n${formattedLines.join('\n')}` : formattedLines.join('\n')));
      setDetectedEpisodes(null);
      setSuccessMsg(
        `Imported ${sortedFiles.length} videos from Google Drive folder (sorted by Season & Episode using natural sort). Review and click Create Episodes.`
      );
    } catch {
      setErrorMsg('Network error reading Google Drive folder. Try pasting links or uploading a .txt/.csv file.');
    } finally {
      setImportingFolder(false);
    }
  };

  const handleUploadTextFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setSuccessMsg('');

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseBulkEpisodeLines(content, startingEpisodeNumber, '45min', titleStyle);
      if (parsed.length === 0) {
        setErrorMsg(`No valid links found inside "${file.name}".`);
        return;
      }
      setRawLinksText((prev) => (prev.trim() ? `${prev.trim()}\n${content.trim()}` : content.trim()));
      setDetectedEpisodes(null);
      setSuccessMsg(`Loaded ${parsed.length} episode links from "${file.name}". Click Create All Episodes to save.`);
    };
    reader.onerror = () => {
      setErrorMsg(`Could not read "${file.name}".`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRequestCreate = () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (!showTitle.trim()) {
      setErrorMsg('Enter the TV Show Title above before creating episodes.');
      return;
    }
    if (!existingShow && !posterUrl.trim()) {
      setErrorMsg('Enter the Poster URL above before creating a new TV Show.');
      return;
    }
    const items = detectedEpisodes ?? liveParsed;
    if (items.length === 0) {
      setErrorMsg('Paste at least one episode link (one per line) before creating episodes.');
      return;
    }
    setDetectedEpisodes(items);
    setConfirmOpen(true);
  };

  const handleConfirmCreate = async () => {
    const items = detectedEpisodes ?? liveParsed;
    if (items.length === 0) return;

    setSaving(true);
    setErrorMsg('');
    try {
      const savedCount = await onSaveBulk({
        seasonNumber,
        episodes: items,
      });
      setConfirmOpen(false);
      setRawLinksText('');
      setDetectedEpisodes(null);
      setSuccessMsg(`${savedCount} Episodes added successfully ✅`);
      setStartingEpisodeNumber((prev) => prev + savedCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save bulk episodes.');
      setConfirmOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const currentSeasonObj = seasons.find((s) => s.seasonNumber === seasonNumber);
  const filteredExistingEps = useMemo(() => {
    const list = sortEpisodesList(currentSeasonObj?.episodes || [], seasonNumber);
    const q = episodeSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (ep) =>
        `ep ${ep.episodeNumber}`.includes(q) ||
        `episode ${ep.episodeNumber}`.includes(q) ||
        String(ep.episodeNumber).includes(q) ||
        String(getEffectiveEpisodeNumber(ep)).includes(q) ||
        (ep.title || '').toLowerCase().includes(q) ||
        (ep.sourceFilename || '').toLowerCase().includes(q)
    );
  }, [currentSeasonObj, episodeSearch, seasonNumber]);

  const handleSaveManualEpisodeNum = async (ep: Episode) => {
    if (!onUpdateEpisodeNumber) return;
    const rawDraft = manualEpDrafts[ep.id];
    const parsed = Math.floor(Number(rawDraft));
    if (!Number.isFinite(parsed) || parsed < 1) {
      setErrorMsg('Enter a valid Episode Number (1 or higher).');
      return;
    }
    setSavingManualEpId(ep.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await onUpdateEpisodeNumber(seasonNumber, ep, parsed);
      setManualEpDrafts((prev) => {
        const next = { ...prev };
        delete next[ep.id];
        return next;
      });
      setSuccessMsg(`Updated "${ep.title}" to Episode ${parsed} (manual override saved).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save manual Episode Number.');
    } finally {
      setSavingManualEpId(null);
    }
  };

  const previewList = detectedEpisodes ?? liveParsed;

  return (
    <div className="space-y-4 text-xs">
      {/* Status banners */}
      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-950/60 border border-red-500 text-red-200 font-semibold flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-red-300 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/60 text-emerald-200 font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="flex-1">{successMsg}</span>
        </div>
      )}

      {/* Simple Bulk Form: Season Number, Starting Episode Number, Episode Title Style */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-2xl bg-[#181822] border border-white/10">
        <div>
          <label className="block text-gray-300 font-semibold mb-1">Season Number</label>
          <select
            value={seasonNumber}
            onChange={(e) => handleSeasonChange(Number(e.target.value))}
            className="w-full bg-black/50 text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-semibold"
          >
            {seasonOptions.map((n) => {
              const epCount = seasons.find((s) => s.seasonNumber === n)?.episodes.length || 0;
              return (
                <option key={n} value={n}>
                  Season {n} {epCount > 0 ? `(${epCount} eps)` : ''}
                </option>
              );
            })}
          </select>
        </div>

        <div>
          <label className="block text-gray-300 font-semibold mb-1">
            Starting Episode Number
          </label>
          <input
            type="number"
            min={1}
            value={startingEpisodeNumber}
            onChange={(e) => {
              setStartingEpisodeNumber(Math.max(1, Number(e.target.value) || 1));
              setDetectedEpisodes(null);
            }}
            className="w-full bg-black/50 text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-mono font-bold"
          />
        </div>

        <div>
          <label className="block text-gray-300 font-semibold mb-1">
            Episode Title Style (auto)
          </label>
          <select
            value={titleStyle}
            onChange={(e) => {
              setTitleStyle(e.target.value as BulkTitleStyle);
              setDetectedEpisodes(null);
            }}
            className="w-full bg-black/50 text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-semibold"
          >
            <option value="episode">Episode 1, Episode 2...</option>
            <option value="ep">Ep 1, Ep 2...</option>
            <option value="part">Part 1, Part 2...</option>
          </select>
        </div>
      </div>

      {/* Big Paste Links Box — PRIMARY */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-gray-200 font-bold">
            Paste Links — ONE link per line, ONE per episode
          </label>
          <span className="text-[11px] font-bold text-emerald-400 tabular-nums">
            {liveParsed.length} {liveParsed.length === 1 ? 'episode' : 'episodes'} ready
          </span>
        </div>

        <textarea
          rows={10}
          value={rawLinksText}
          onChange={(e) => {
            setRawLinksText(e.target.value);
            setDetectedEpisodes(null);
            setConfirmOpen(false);
          }}
          placeholder={`Paste here:\nhttps://drive.google.com/...\nhttps://drive.google.com/...\nhttps://drive.google.com/...\n\n(No limit — 5, 50, 200, 500, 1000+ episodes. Empty lines skipped automatically.)`}
          className="w-full bg-black/60 text-white p-3.5 rounded-2xl border border-white/15 focus:outline-none focus:border-[#E50914] font-mono text-[11px] leading-relaxed resize-y"
        />

        <p className="text-[10px] text-gray-400">
          Auto-fill: Same Drive link is automatically used for <strong>480p</strong>, <strong>720p</strong>, <strong>1080p</strong> &amp; <strong>Download Link</strong>. Description left blank. No limit.
        </p>
      </div>

      {/* Primary Action Button: Create All Episodes */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleRequestCreate}
          disabled={saving || liveParsed.length === 0}
          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#E50914] hover:bg-red-700 disabled:opacity-50 text-white font-extrabold text-xs shadow-lg shadow-red-600/30 cursor-pointer"
        >
          <Zap className="w-4 h-4 fill-white" />
          <span>
            Create All Episodes {liveParsed.length > 0 ? `(${liveParsed.length})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={handleAutoDetectLinks}
          className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 font-semibold border border-white/10 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span>Preview</span>
        </button>
      </div>

      {/* Confirmation Preview Dialog */}
      {confirmOpen && (
        <div className="p-4 rounded-2xl bg-red-950/50 border border-red-500/70 space-y-3">
          <p className="text-sm font-extrabold text-white">
            You are about to create {previewList.length} Episodes in Season {seasonNumber}. Continue?
          </p>
          <p className="text-[11px] text-gray-300">
            Episodes {previewList[0]?.episodeNumber}–
            {previewList[previewList.length - 1]?.episodeNumber} ({formatAutoEpisodeTitle(previewList[0]?.episodeNumber || 1, titleStyle)}, {formatAutoEpisodeTitle((previewList[0]?.episodeNumber || 1) + 1, titleStyle)}...) will be saved to{' '}
            <strong>{showTitle}</strong>. Same link auto-fills 480p, 720p, 1080p &amp; Download Link. Description left blank.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleConfirmCreate()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-black font-extrabold cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{saving ? 'Creating...' : 'Yes'}</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Detected Preview Strip */}
      {previewList.length > 0 && !confirmOpen && (
        <div className="p-3 rounded-xl bg-[#181822] border border-white/10 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-gray-300 font-semibold">
            <span>
              Ready: Ep {previewList[0].episodeNumber} → Ep{' '}
              {previewList[previewList.length - 1].episodeNumber} in Season {seasonNumber}
            </span>
            <span className="text-emerald-400 font-bold">{previewList.length} total</span>
          </div>
          <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
            {previewList.slice(0, 5).map((ep) => (
              <div
                key={ep.episodeNumber}
                className="flex items-center justify-between gap-2 text-[11px] text-gray-300 bg-black/40 px-2.5 py-1 rounded-lg"
              >
                <span className="truncate">
                  <strong className="text-red-400">Ep {ep.episodeNumber}:</strong> {ep.title}
                </span>
                <span className="text-[10px] text-gray-500 font-mono truncate max-w-[160px]">
                  {ep.videoUrl}
                </span>
              </div>
            ))}
            {previewList.length > 5 && (
              <p className="text-[10px] text-gray-400 text-center pt-1">
                ...and {previewList.length - 5} more episodes ready to create
              </p>
            )}
          </div>
        </div>
      )}

      {/* Optional Faster Import (Google Drive Folder / .txt / .csv) */}
      <div className="p-3 rounded-2xl bg-[#181822]/70 border border-white/10 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-gray-300 flex items-center gap-1.5 text-[11px]">
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            <span>Optional: Import Drive Folder or .txt / .csv</span>
          </span>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-white font-semibold cursor-pointer text-[11px]">
            <FileText className="w-3 h-3 text-emerald-400" />
            <span>Upload .txt / .csv</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.csv,text/plain,text/csv"
              onChange={handleUploadTextFile}
              className="hidden"
            />
          </label>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="url"
            value={folderUrl}
            onChange={(e) => setFolderUrl(e.target.value)}
            placeholder="Public Google Drive Folder link (optional)"
            className="flex-1 bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none focus:border-amber-400 font-mono text-[11px]"
          />
          <button
            type="button"
            onClick={() => void handleImportDriveFolder()}
            disabled={importingFolder}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-bold cursor-pointer shrink-0 text-[11px]"
          >
            {importingFolder ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FolderOpen className="w-3.5 h-3.5" />
            )}
            <span>{importingFolder ? 'Importing...' : 'Import Folder'}</span>
          </button>
        </div>
      </div>

      {/* Existing Season Episode List (Searchable + Smooth Scroll for 1000+ episodes) */}
      {existingShow && (currentSeasonObj?.episodes.length || 0) > 0 && (
        <div className="pt-3 border-t border-white/10 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="font-bold text-gray-200">
              Season {seasonNumber} Episodes ({currentSeasonObj?.episodes.length || 0})
            </span>
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={episodeSearch}
                onChange={(e) => {
                  setEpisodeSearch(e.target.value);
                  setVisibleEpCount(60);
                }}
                placeholder="Search Episode..."
                className="w-full bg-black/50 text-white pl-8 pr-3 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] text-[11px]"
              />
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
            {filteredExistingEps.slice(0, visibleEpCount).map((ep) => {
              const effectiveNum = getEffectiveEpisodeNumber(ep);
              const draftVal =
                manualEpDrafts[ep.id] !== undefined
                  ? manualEpDrafts[ep.id]
                  : String(ep.manualEpisodeNumber ?? ep.episodeNumber ?? effectiveNum);
              const hasManualOverride =
                typeof ep.manualEpisodeNumber === 'number' && ep.manualEpisodeNumber > 0;
              return (
              <div
                key={ep.id}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#181822] border border-white/5"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-white truncate">
                    Ep {ep.manualEpisodeNumber ?? ep.episodeNumber} · {ep.title}
                    {hasManualOverride && (
                      <span className="ml-1.5 text-[9px] font-bold text-amber-300 uppercase">
                        Manual
                      </span>
                    )}
                  </p>
                  <p className="text-[10px] text-gray-400 truncate font-mono">
                    {ep.duration} · {ep.videoUrl}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onUpdateEpisodeNumber && (
                    <div className="flex items-center gap-1 bg-black/50 px-1.5 py-1 rounded-lg border border-white/10">
                      <span className="text-[10px] text-gray-400 font-semibold">Ep #</span>
                      <input
                        type="number"
                        min={1}
                        value={draftVal}
                        onChange={(e) =>
                          setManualEpDrafts((prev) => ({
                            ...prev,
                            [ep.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveManualEpisodeNum(ep);
                          }
                        }}
                        aria-label={`Manual episode number for ${ep.title}`}
                        className="w-12 bg-transparent text-white font-mono text-[11px] font-bold text-center focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={savingManualEpId === ep.id}
                        onClick={() => void handleSaveManualEpisodeNum(ep)}
                        className="px-1.5 py-0.5 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black text-[10px] font-extrabold cursor-pointer"
                        title="Save manual Episode Number override"
                      >
                        {savingManualEpId === ep.id ? '...' : 'Set'}
                      </button>
                    </div>
                  )}
                  {onEditSingleEpisode && (
                    <button
                      type="button"
                      onClick={() => onEditSingleEpisode(seasonNumber, ep)}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-200 cursor-pointer"
                      title={`Edit Ep ${ep.episodeNumber}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onDeleteSingleEpisode && (
                    <button
                      type="button"
                      onClick={() => onDeleteSingleEpisode(seasonNumber, ep)}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/25 text-gray-400 hover:text-red-400 cursor-pointer"
                      title={`Delete Ep ${ep.episodeNumber}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              );
            })}

            {filteredExistingEps.length > visibleEpCount && (
              <button
                type="button"
                onClick={() => setVisibleEpCount((prev) => prev + 100)}
                className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-200 font-bold border border-white/10 cursor-pointer"
              >
                Load More ({filteredExistingEps.length - visibleEpCount} remaining)
              </button>
            )}

            {filteredExistingEps.length === 0 && (
              <p className="text-center text-gray-400 py-4">No episodes match &quot;{episodeSearch}&quot;.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
