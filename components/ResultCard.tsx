'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowDown,
  Play,
  Music,
  Check,
  Copy,
  RefreshCw,
  X,
  ExternalLink,
} from 'lucide-react';
import { PLATFORMS, PagePlatform, PlatformType } from '@/lib/platforms';
import { extractAudioInBrowser, mergeVideoAndAudioInBrowser } from '@/lib/client-ffmpeg';
import type { Locale } from '@/lib/i18n';
import {
  DownloadProcessingCard,
  DownloadProcessingState,
} from './DownloadProcessingCard';

export interface QualityItem {
  id: string;
  quality: string;
  label: string;
  sublabel: string;
  url: string;
  downloadUrl: string;
  qualityLabel: string;
  format: string;
  badge?: string;
  requiresClientMerge?: boolean;
  videoUrl?: string;
  audioUrl?: string;
  videoProxyUrl?: string;
  audioProxyUrl?: string;
  vcodec?: string;
  acodec?: string;
  videoExt?: string;
  audioExt?: string;
}

export interface QualityInfo {
  quality: string;
  url: string;
  downloadUrl: string;
  size: string;
  format: string;
  requiresClientMerge?: boolean;
  videoUrl?: string;
  audioUrl?: string;
  videoProxyUrl?: string;
  audioProxyUrl?: string;
  vcodec?: string;
  acodec?: string;
  videoExt?: string;
  audioExt?: string;
}

export interface VideoData {
  id: string;
  originalUrl: string;
  title: string;
  author: string;
  views: string;
  duration: string;
  thumbnail: string;
  platform?: string;
  isSingleQuality?: boolean;
  previewUrl?: string;
  bestVideoUrl?: string;
  bestAudioUrl?: string | null;
  qualityList?: QualityItem[];
  qualities: {
    hd: QualityInfo;
    sd?: QualityInfo;
    audio?: QualityInfo;
  };
}

interface DownloadOption {
  type: string;
  mainTitle: string;
  subDetails: string;
  downloadUrl: string;
  qualityLabel: string;
  format: string;
  requiresClientMerge?: boolean;
  videoUrl?: string;
  audioUrl?: string;
  videoProxyUrl?: string;
  audioProxyUrl?: string;
  rawSubDetails?: string;
  vcodec?: string;
  acodec?: string;
  videoExt?: string;
  audioExt?: string;
  extractAudioFormat?: 'm4a' | 'mp3';
  sourceMediaUrl?: string;
  sourceMediaProxyUrl?: string;
  sourceInputExt?: string;
}

interface ResultCardProps {
  data: VideoData;
  platform?: PagePlatform;
  locale?: Locale;
  audioOnly?: boolean;
  onReset: () => void;
  onRecordDownload: (quality: string) => void;
}

function formatBytesHuman(bytes: number): string | null {
  if (!Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function extractFormatAndSize(opt: DownloadOption): {
  formatBadge: string;
  fileSize: string | null;
} {
  const formatUpper = (opt.format || (opt.type === 'audio' ? 'M4A' : 'MP4')).toUpperCase();
  const resMatch =
    opt.type.match(/(\d+p\d*|4k|2k)/i) || opt.qualityLabel?.match(/(\d+p\d*|4k|2k)/i);

  let formatBadge = `${opt.qualityLabel || opt.type} ${formatUpper}`;
  if (opt.type === 'audio') {
    formatBadge = `${formatUpper} Audio`;
  } else if (resMatch) {
    formatBadge = `${resMatch[1].toLowerCase()} ${formatUpper}`;
  } else if (opt.type === 'hd') {
    formatBadge = `HD ${formatUpper}`;
  } else if (opt.type === 'sd') {
    formatBadge = `SD ${formatUpper}`;
  }

  const sizeMatch = opt.subDetails.match(/(\d+(?:\.\d+)?\s*(?:KB|MB|GB|B))\b/i);
  const fileSize = sizeMatch ? sizeMatch[1].toUpperCase() : null;

  return { formatBadge, fileSize };
}

const AUDIO_FORMATS = new Set(['M4A', 'MP3', 'AAC', 'OPUS', 'OGG', 'WAV', 'FLAC', 'WEBA']);

function isAudioOption(opt: Pick<DownloadOption, 'type' | 'format' | 'mainTitle' | 'qualityLabel'>): boolean {
  const fmt = (opt.format || '').toUpperCase().trim();
  const idLower = (opt.type || '').toLowerCase();
  const labelLower = `${opt.mainTitle} ${opt.qualityLabel}`.toLowerCase();
  return (
    idLower === 'audio' ||
    idLower.startsWith('audio_') ||
    idLower.endsWith('_audio') ||
    AUDIO_FORMATS.has(fmt) ||
    labelLower.includes('audio only') ||
    labelLower.includes('শুধুমাত্র অডিও')
  );
}

function extractRealFileSize(text?: string): string | null {
  if (!text) return null;
  const match = text.match(/\b(\d+(?:\.\d+)?\s*(?:KB|MB|GB))\b/i);
  return match ? match[1].toUpperCase() : null;
}

function extractResolutionKey(text: string): string | null {
  const match = text.match(/\b(2160p|1440p|1080p|720p|540p|480p|360p|240p|144p|4k|2k)\b/i);
  if (!match) return null;
  const raw = match[1].toLowerCase();
  if (raw === '4k') return '2160p';
  if (raw === '2k') return '1440p';
  return raw;
}

function getResolutionDescriptor(resKey: string, isBn: boolean): string {
  switch (resKey) {
    case '2160p':
      return '2160p 4K Ultra HD';
    case '1440p':
      return '1440p 2K HD';
    case '1080p':
      return '1080p Full HD';
    case '720p':
      return '720p HD';
    case '540p':
      return '540p SD';
    case '480p':
      return '480p SD';
    case '360p':
      return isBn ? '360p স্ট্যান্ডার্ড' : '360p Standard';
    case '240p':
      return isBn ? '240p লো কোয়ালিটি' : '240p Low';
    case '144p':
      return isBn ? '144p ডেটা সেভার' : '144p Data Saver';
    default:
      return resKey;
  }
}

function buildCleanSubDetails(
  opt: Pick<DownloadOption, 'type' | 'format' | 'mainTitle' | 'qualityLabel' | 'rawSubDetails' | 'subDetails'>,
  isAudio: boolean,
  isTikTok: boolean,
  isBn: boolean
): string {
  const formatUpper = (opt.format || (isAudio ? 'M4A' : 'MP4')).toUpperCase().trim();
  const realSize = extractRealFileSize(opt.rawSubDetails || opt.subDetails);

  if (isAudio) {
    const parts = [formatUpper, isBn ? 'অডিও' : 'Audio'];
    if (realSize) parts.push(realSize);
    return parts.join(' • ');
  }

  if (isTikTok) {
    const parts = [formatUpper, isBn ? 'ওয়াটারমার্ক ছাড়া' : 'No Watermark'];
    if (realSize) parts.push(realSize);
    return parts.join(' • ');
  }

  const resKey = extractResolutionKey(`${opt.type} ${opt.qualityLabel} ${opt.mainTitle}`);
  if (resKey) {
    const parts = [formatUpper, getResolutionDescriptor(resKey, isBn)];
    if (realSize) parts.push(realSize);
    return parts.join(' • ');
  }

  const cleanLabel = (opt.qualityLabel || opt.mainTitle || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\b(mp4|webm|mov|video\s*\+\s*audio|audio\s*included|direct\s*mp4|hd\s*video)\b/gi, '')
    .replace(/[•|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const parts = [formatUpper];
  if (cleanLabel) {
    parts.push(cleanLabel);
  }
  if (realSize) {
    parts.push(realSize);
  }
  return parts.join(' • ');
}

function getOptionDedupKey(opt: DownloadOption, isAudio: boolean): string {
  const formatUpper = (opt.format || (isAudio ? 'M4A' : 'MP4')).toUpperCase().trim();
  if (isAudio) {
    return `audio:${formatUpper}`;
  }
  const resKey = extractResolutionKey(`${opt.type} ${opt.qualityLabel} ${opt.mainTitle}`);
  if (resKey) {
    return `video:${formatUpper}:${resKey}`;
  }
  const normalizedTitle = (opt.mainTitle || opt.qualityLabel || opt.type)
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return `video:${formatUpper}:${normalizedTitle || opt.type.toLowerCase()}`;
}

function deduplicateOptions(options: DownloadOption[]): DownloadOption[] {
  const map = new Map<string, DownloadOption>();
  for (const candidate of options) {
    const audio = isAudioOption(candidate);
    const key = getOptionDedupKey(candidate, audio);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, candidate);
      continue;
    }
    const existingHasSize = Boolean(extractRealFileSize(existing.rawSubDetails || existing.subDetails));
    const candidateHasSize = Boolean(extractRealFileSize(candidate.rawSubDetails || candidate.subDetails));
    if (!existingHasSize && candidateHasSize) {
      map.set(key, candidate);
    }
  }
  return Array.from(map.values());
}

function triggerFileDownload(href: string, filename: string): void {
  const isBlobUrl = href.startsWith('blob:');
  const isBackendAttachment =
    href.startsWith('/') ||
    href.includes('/api/merge') ||
    href.includes('/api/proxy') ||
    href.includes('/api/download');

  const a = document.createElement('a');
  a.href = href;
  if (!isBlobUrl && !isBackendAttachment) {
    a.target = '_blank';
  }
  a.rel = 'noopener noreferrer';
  if (isBlobUrl) {
    a.setAttribute('download', filename);
  }
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
  }, 1500);
}

export const ResultCard: React.FC<ResultCardProps> = ({
  data,
  platform = 'facebook',
  locale = 'en',
  audioOnly = false,
  onReset,
  onRecordDownload,
}) => {
  const isBn = locale === 'bn';
  const detectedFromData = data.platform?.toLowerCase() as PlatformType | undefined;
  const resolvedPlatform: PlatformType =
    detectedFromData && detectedFromData in PLATFORMS
      ? detectedFromData
      : platform === 'insta-audio' ||
        platform === 'instagram-photo-download' ||
        platform === 'instagram-story-downloader' ||
        platform === 'instagram-dp-downloader'
      ? 'instagram'
      : platform !== 'home' && platform in PLATFORMS
      ? (platform as PlatformType)
      : 'facebook';
  const platformConfig = PLATFORMS[resolvedPlatform] || PLATFORMS.facebook;
  const [copiedLink, setCopiedLink] = useState(false);
  const [mediaTab, setMediaTab] = useState<'video' | 'audio'>(audioOnly ? 'audio' : 'video');
  const [mergedBlobs, setMergedBlobs] = useState<Record<string, { url: string; filename: string }>>({});
  const [preparedDownloads, setPreparedDownloads] = useState<Record<string, string>>({});
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isProcessingOpen, setIsProcessingOpen] = useState(false);
  const [processingState, setProcessingState] = useState<DownloadProcessingState | null>(null);

  const mergedBlobUrlsRef = useRef<string[]>([]);
  const activeOptionRef = useRef<DownloadOption | null>(null);
  const readyDownloadRef = useRef<{ url: string; filename: string } | null>(null);
  const sessionCounterRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearProcessingTimersAndRequests = () => {
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  useEffect(() => {
    const urls = mergedBlobUrlsRef.current;
    return () => {
      clearProcessingTimersAndRequests();
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const isTikTok = platform === 'tiktok' || data.platform === 'TikTok';

  const getOptionTarget = (opt: DownloadOption) => {
    const formatExt = opt.format || 'mp4';
    const cleanExt = formatExt.toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
    const safeExt = `.${cleanExt}`;
    const cleanTitle = data.title.replace(/[^\w.\-]/g, '_').slice(0, 30) || 'SaveVibe_Media';
    const targetFilename = `${cleanTitle}_${opt.type}${safeExt}`;

    const fallbackDirectUrl =
      opt.type === 'hd'
        ? data.qualities.hd.url
        : opt.type === 'sd'
        ? data.qualities.sd?.url || data.qualities.hd.url
        : opt.type === 'audio'
        ? data.qualities.audio?.url || data.qualities.hd.url
        : data.qualities.hd.url;

    const rawTargetUrl = opt.downloadUrl || fallbackDirectUrl;
    const isAlreadyProxiedOrMerged =
      rawTargetUrl.startsWith('/api/') ||
      rawTargetUrl.includes('/api/merge') ||
      rawTargetUrl.includes('/api/proxy') ||
      rawTargetUrl.includes('/api/download');

    const finalDownloadUrl =
      !isAlreadyProxiedOrMerged && /^https?:\/\//i.test(rawTargetUrl)
        ? `/api/download?url=${encodeURIComponent(rawTargetUrl)}&filename=${encodeURIComponent(targetFilename)}&dl=1`
        : rawTargetUrl;

    return {
      cleanTitle,
      targetFilename,
      finalDownloadUrl,
    };
  };

  const handleCloseProcessingCard = () => {
    sessionCounterRef.current += 1;
    clearProcessingTimersAndRequests();
    setIsProcessingOpen(false);
  };

  const handleConfirmDownload = () => {
    const ready = readyDownloadRef.current;
    const activeOpt = activeOptionRef.current;
    if (!ready || !activeOpt) return;

    onRecordDownload(activeOpt.qualityLabel);
    triggerFileDownload(ready.url, ready.filename);
    setProcessingState((prev) => (prev ? { ...prev, downloadStarted: true } : prev));
  };

  const startProcessingOption = async (opt: DownloadOption) => {
    const {
      type,
      requiresClientMerge,
      videoUrl,
      audioUrl,
      videoProxyUrl,
      audioProxyUrl,
      vcodec,
      acodec,
      videoExt,
      audioExt,
      extractAudioFormat,
      sourceMediaUrl,
      sourceMediaProxyUrl,
      sourceInputExt,
    } = opt;

    const { cleanTitle, targetFilename, finalDownloadUrl } = getOptionTarget(opt);
    const { formatBadge, fileSize } = extractFormatAndSize(opt);

    clearProcessingTimersAndRequests();
    const sessionId = ++sessionCounterRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    activeOptionRef.current = opt;
    readyDownloadRef.current = null;
    setIsProcessingOpen(true);

    const isStale = () => sessionCounterRef.current !== sessionId;

    // Path 1: Server-side FFmpeg merge
    if (!requiresClientMerge && finalDownloadUrl.includes('/api/merge?')) {
      const alreadyPrepared = preparedDownloads[type];
      if (alreadyPrepared) {
        readyDownloadRef.current = { url: alreadyPrepared, filename: targetFilename };
        setProcessingState({
          id: `${type}-${sessionId}`,
          title: data.title,
          thumbnail: data.thumbnail,
          formatBadge,
          fileSize,
          percent: 100,
          statusText: 'Ready to download',
          isComplete: true,
          error: null,
          downloadStarted: false,
        });
        return;
      }

      setProcessingState({
        id: `${type}-${sessionId}`,
        title: data.title,
        thumbnail: data.thumbnail,
        formatBadge,
        fileSize,
        percent: 10,
        statusText: 'Preparing video...',
        isComplete: false,
        error: null,
        downloadStarted: false,
      });

      let currentPercent = 10;
      progressTimerRef.current = setInterval(() => {
        if (isStale()) return;
        const step = currentPercent < 40 ? 6 : currentPercent < 70 ? 3 : 1;
        currentPercent = Math.min(88, currentPercent + step);
        setProcessingState((prev) =>
          prev && !prev.isComplete && !prev.error
            ? {
                ...prev,
                percent: currentPercent,
                statusText:
                  currentPercent < 38 ? 'Preparing video...' : 'Merging video & audio...',
              }
            : prev
        );
      }, 420);

      try {
        const prepareUrl = finalDownloadUrl
          .replace('/api/merge?', '/api/merge/prepare?')
          .replace(/&dl=\d+/, '');

        let prepRes = await fetch(prepareUrl, {
          method: 'POST',
          cache: 'no-store',
          signal: controller.signal,
        });

        if ([502, 503, 504, 524].includes(prepRes.status)) {
          if (!isStale()) {
            setProcessingState((prev) =>
              prev
                ? {
                    ...prev,
                    percent: Math.max(prev.percent, 88),
                    statusText: 'Finalizing video...',
                  }
                : prev
            );
          }
          await new Promise((resolve) => setTimeout(resolve, 1200));
          if (isStale()) return;
          prepRes = await fetch(prepareUrl, {
            method: 'POST',
            cache: 'no-store',
            signal: controller.signal,
          });
        }

        const prepJson = await prepRes.json().catch(() => null);
        if (isStale()) return;

        if (!prepRes.ok || !prepJson?.success) {
          throw new Error(
            isBn
              ? 'ভিডিও ডাউনলোড প্রস্তুত করা যায়নি। অনুগ্রহ করে লিংকটি আবার দিন।'
              : prepJson?.detail ||
                  prepJson?.error ||
                  'Failed to prepare video download. Please fetch the link again.'
          );
        }

        if (progressTimerRef.current) {
          clearInterval(progressTimerRef.current);
          progressTimerRef.current = null;
        }

        setPreparedDownloads((prev) => ({
          ...prev,
          [type]: finalDownloadUrl,
        }));
        readyDownloadRef.current = { url: finalDownloadUrl, filename: targetFilename };

        setProcessingState((prev) =>
          prev
            ? {
                ...prev,
                percent: 100,
                statusText: 'Ready to download',
                isComplete: true,
                error: null,
              }
            : prev
        );
      } catch (err: unknown) {
        if (progressTimerRef.current) {
          clearInterval(progressTimerRef.current);
          progressTimerRef.current = null;
        }
        if (isStale() || (err instanceof Error && err.name === 'AbortError')) return;

        if (err instanceof TypeError) {
          readyDownloadRef.current = { url: finalDownloadUrl, filename: targetFilename };
          setProcessingState((prev) =>
            prev
              ? {
                  ...prev,
                  percent: 100,
                  statusText: 'Ready to download',
                  isComplete: true,
                  error: null,
                }
              : prev
          );
        } else {
          const msg = isBn
            ? 'ভিডিও ডাউনলোড প্রস্তুত করা যায়নি। অনুগ্রহ করে লিংকটি আবার যাচাই করুন।'
            : err instanceof Error
            ? err.message
            : 'Failed to prepare video download.';
          setProcessingState((prev) => (prev ? { ...prev, error: msg } : prev));
        }
      }
      return;
    }

    // Path 2: Client-side FFmpeg.wasm merge
    if (requiresClientMerge && videoUrl && audioUrl) {
      const cachedBlob = mergedBlobs[type];
      if (cachedBlob) {
        readyDownloadRef.current = cachedBlob;
        setProcessingState({
          id: `${type}-${sessionId}`,
          title: data.title,
          thumbnail: data.thumbnail,
          formatBadge,
          fileSize,
          percent: 100,
          statusText: 'Ready to download',
          isComplete: true,
          error: null,
          downloadStarted: false,
        });
        return;
      }

      setProcessingState({
        id: `${type}-${sessionId}`,
        title: data.title,
        thumbnail: data.thumbnail,
        formatBadge,
        fileSize,
        percent: 5,
        statusText: 'Preparing video...',
        isComplete: false,
        error: null,
        downloadStarted: false,
      });

      try {
        const { blob, ext: mergedExt } = await mergeVideoAndAudioInBrowser({
          videoUrl,
          audioUrl,
          videoProxyUrl,
          audioProxyUrl,
          filename: targetFilename,
          vcodec,
          acodec,
          videoExt,
          audioExt,
          onProgress: (progress) => {
            if (isStale()) return;
            const stageText =
              progress.stage === 'loading'
                ? 'Preparing video...'
                : progress.stage === 'downloading'
                ? 'Downloading video streams...'
                : progress.stage === 'merging'
                ? 'Merging video & audio...'
                : 'Finalizing video...';
            const nextPct = Math.min(99, Math.max(5, Math.round(progress.percent)));
            setProcessingState((prev) =>
              prev && !prev.isComplete && !prev.error
                ? {
                    ...prev,
                    percent: nextPct,
                    statusText: stageText,
                  }
                : prev
            );
          },
        });

        const finalFilename = `${cleanTitle}_${type}.${mergedExt}`;
        const blobUrl = URL.createObjectURL(blob);
        mergedBlobUrlsRef.current.push(blobUrl);

        if (isStale()) {
          return;
        }

        const exactSize = formatBytesHuman(blob.size) || fileSize;
        setMergedBlobs((prev) => ({
          ...prev,
          [type]: { url: blobUrl, filename: finalFilename },
        }));
        readyDownloadRef.current = { url: blobUrl, filename: finalFilename };

        setProcessingState((prev) =>
          prev
            ? {
                ...prev,
                fileSize: exactSize,
                percent: 100,
                statusText: 'Ready to download',
                isComplete: true,
                error: null,
              }
            : prev
        );
      } catch (err: unknown) {
        if (isStale()) return;
        const msg = isBn
          ? 'ব্রাউজারে ভিডিও মার্জ করা যায়নি। অনুগ্রহ করে লিংকটি আবার দিন।'
          : err instanceof Error
          ? err.message
          : 'Failed to merge video streams.';
        setProcessingState((prev) => (prev ? { ...prev, error: msg } : prev));
      }
      return;
    }

    // Path 2B: Client-side audio extraction (M4A lossless copy or MP3 192 kbps conversion)
    if (extractAudioFormat && sourceMediaUrl) {
      const cachedBlob = mergedBlobs[type];
      if (cachedBlob) {
        readyDownloadRef.current = cachedBlob;
        setProcessingState({
          id: `${type}-${sessionId}`,
          title: data.title,
          thumbnail: data.thumbnail,
          formatBadge,
          fileSize,
          percent: 100,
          statusText: isBn ? 'ডাউনলোডের জন্য প্রস্তুত' : 'Ready to download',
          isComplete: true,
          error: null,
          downloadStarted: false,
        });
        return;
      }

      setProcessingState({
        id: `${type}-${sessionId}`,
        title: data.title,
        thumbnail: data.thumbnail,
        formatBadge,
        fileSize,
        percent: 5,
        statusText:
          extractAudioFormat === 'mp3'
            ? isBn
              ? 'MP3 অডিও কনভার্টার প্রস্তুত হচ্ছে...'
              : 'Preparing MP3 converter...'
            : isBn
            ? 'অডিও প্রস্তুত হচ্ছে...'
            : 'Preparing audio...',
        isComplete: false,
        error: null,
        downloadStarted: false,
      });

      try {
        const { blob, ext: actualExt } = await extractAudioInBrowser({
          mediaUrl: sourceMediaUrl,
          mediaProxyUrl: sourceMediaProxyUrl,
          filename: targetFilename,
          targetFormat: extractAudioFormat,
          inputExt: sourceInputExt || 'mp4',
          onProgress: (progress) => {
            if (isStale()) return;
            const stageText =
              progress.stage === 'loading'
                ? isBn
                  ? 'অডিও ইঞ্জিন লোড হচ্ছে...'
                  : 'Loading audio engine...'
                : progress.stage === 'downloading'
                ? isBn
                  ? 'অডিও সোর্স ডাউনলোড হচ্ছে...'
                  : 'Downloading audio source...'
                : progress.stage === 'merging'
                ? extractAudioFormat === 'mp3'
                  ? isBn
                    ? 'MP3-তে কনভার্ট হচ্ছে...'
                    : 'Converting to MP3...'
                  : isBn
                  ? 'M4A অডিও আলাদা করা হচ্ছে...'
                  : 'Extracting M4A audio...'
                : isBn
                ? 'ফাইল প্রস্তুত হচ্ছে...'
                : 'Finalizing audio...';
            const nextPct = Math.min(99, Math.max(5, Math.round(progress.percent)));
            setProcessingState((prev) =>
              prev && !prev.isComplete && !prev.error
                ? {
                    ...prev,
                    percent: nextPct,
                    statusText: stageText,
                  }
                : prev
            );
          },
        });

        const finalFilename = `${cleanTitle}_audio.${actualExt}`;
        const blobUrl = URL.createObjectURL(blob);
        mergedBlobUrlsRef.current.push(blobUrl);

        if (isStale()) {
          return;
        }

        const exactSize = formatBytesHuman(blob.size) || fileSize;
        setMergedBlobs((prev) => ({
          ...prev,
          [type]: { url: blobUrl, filename: finalFilename },
        }));
        readyDownloadRef.current = { url: blobUrl, filename: finalFilename };

        setProcessingState((prev) =>
          prev
            ? {
                ...prev,
                formatBadge: `${actualExt.toUpperCase()} Audio`,
                fileSize: exactSize,
                percent: 100,
                statusText: isBn ? 'ডাউনলোডের জন্য প্রস্তুত' : 'Ready to download',
                isComplete: true,
                error: null,
              }
            : prev
        );
      } catch (err: unknown) {
        if (isStale()) return;
        const msg = isBn
          ? 'এই ইনস্টাগ্রাম পোস্ট থেকে অডিও আলাদা করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : err instanceof Error
          ? err.message
          : 'Failed to extract audio from this Instagram post.';
        setProcessingState((prev) => (prev ? { ...prev, error: msg } : prev));
      }
      return;
    }

    // Path 3: Direct / proxied stream preparation before final user-triggered download
    setProcessingState({
      id: `${type}-${sessionId}`,
      title: data.title,
      thumbnail: data.thumbnail,
      formatBadge,
      fileSize,
      percent: 14,
      statusText: 'Preparing video...',
      isComplete: false,
      error: null,
      downloadStarted: false,
    });

    let detectedSize = fileSize;
    let probeDone = !finalDownloadUrl.startsWith('/api/download');
    let probeError: string | null = null;

    if (finalDownloadUrl.startsWith('/api/download')) {
      fetch(finalDownloadUrl, {
        method: 'HEAD',
        cache: 'no-store',
        signal: controller.signal,
      })
        .then((res) => {
          if (isStale()) return;
          if (!res.ok && [400, 403, 404, 410, 413].includes(res.status)) {
            probeError = isBn
              ? 'ডাউনলোড লিংকটির মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার লিংক দিন।'
              : 'Download link expired. Please fetch the video link again.';
          } else if (res.ok) {
            const len = Number(res.headers.get('content-length') || 0);
            const human = formatBytesHuman(len);
            if (human && !detectedSize) {
              detectedSize = human;
            }
          }
        })
        .catch(() => {
          // Non-fatal probe failure; allow direct download attempt
        })
        .finally(() => {
          probeDone = true;
        });
    }

    let stepPercent = 14;
    progressTimerRef.current = setInterval(() => {
      if (isStale()) return;

      if (probeError) {
        if (progressTimerRef.current) {
          clearInterval(progressTimerRef.current);
          progressTimerRef.current = null;
        }
        setProcessingState((prev) => (prev ? { ...prev, error: probeError } : prev));
        return;
      }

      if (stepPercent < 86) {
        stepPercent = Math.min(86, stepPercent + 18);
        setProcessingState((prev) =>
          prev
            ? {
                ...prev,
                fileSize: detectedSize,
                percent: stepPercent,
                statusText: 'Preparing video...',
              }
            : prev
        );
        return;
      }

      if (probeDone) {
        if (progressTimerRef.current) {
          clearInterval(progressTimerRef.current);
          progressTimerRef.current = null;
        }
        readyDownloadRef.current = { url: finalDownloadUrl, filename: targetFilename };
        setProcessingState((prev) =>
          prev
            ? {
                ...prev,
                fileSize: detectedSize,
                percent: 100,
                statusText: 'Ready to download',
                isComplete: true,
                error: null,
              }
            : prev
        );
      }
    }, 170);
  };

  const handleRetryProcessing = () => {
    if (activeOptionRef.current) {
      startProcessingOption(activeOptionRef.current);
    }
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(data.originalUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const fallbackOptions: DownloadOption[] = isTikTok
    ? [
        {
          type: 'sd',
          mainTitle: isBn
            ? 'স্ট্যান্ডার্ড কোয়ালিটি (ওয়াটারমার্ক ছাড়া)'
            : 'Standard quality (without watermark)',
          subDetails: isBn
            ? `MP4 • ওয়াটারমার্ক-মুক্ত • ${data.qualities.sd?.size || 'স্ট্যান্ডার্ড MP4'}`
            : `MP4 • Watermark-Free • ${data.qualities.sd?.size || 'Standard MP4'}`,
          downloadUrl: data.qualities.sd?.downloadUrl || data.qualities.hd.downloadUrl,
          qualityLabel: 'Standard quality (without watermark)',
          format: data.qualities.sd?.format || 'MP4',
          requiresClientMerge: data.qualities.sd?.requiresClientMerge,
          videoUrl: data.qualities.sd?.videoUrl,
          audioUrl: data.qualities.sd?.audioUrl,
          videoProxyUrl: data.qualities.sd?.videoProxyUrl,
          audioProxyUrl: data.qualities.sd?.audioProxyUrl,
          vcodec: data.qualities.sd?.vcodec,
          acodec: data.qualities.sd?.acodec,
          videoExt: data.qualities.sd?.videoExt,
          audioExt: data.qualities.sd?.audioExt,
        },
        {
          type: 'hd',
          mainTitle: isBn
            ? 'উচ্চ মানের HD (ওয়াটারমার্ক ছাড়া)'
            : 'High quality (without watermark)',
          subDetails: isBn
            ? `MP4 • ওয়াটারমার্ক-মুক্ত • ${data.qualities.hd.size || 'HD MP4'}`
            : `MP4 • Watermark-Free • ${data.qualities.hd.size || 'HD MP4'}`,
          downloadUrl: data.qualities.hd.downloadUrl,
          qualityLabel: 'High quality (without watermark)',
          format: data.qualities.hd.format || 'MP4',
          requiresClientMerge: data.qualities.hd.requiresClientMerge,
          videoUrl: data.qualities.hd.videoUrl,
          audioUrl: data.qualities.hd.audioUrl,
          videoProxyUrl: data.qualities.hd.videoProxyUrl,
          audioProxyUrl: data.qualities.hd.audioProxyUrl,
          vcodec: data.qualities.hd.vcodec,
          acodec: data.qualities.hd.acodec,
          videoExt: data.qualities.hd.videoExt,
          audioExt: data.qualities.hd.audioExt,
        },
      ]
    : [
        {
          type: 'hd',
          mainTitle: isBn
            ? 'উচ্চ মানের কোয়ালিটি (HD)'
            : data.qualities.hd.quality || 'High Quality',
          subDetails: `${data.qualities.hd.format || 'MP4'} • ${data.qualities.hd.size}`,
          downloadUrl: data.qualities.hd.downloadUrl,
          qualityLabel: data.qualities.hd.quality || 'High Quality',
          format: data.qualities.hd.format || 'MP4',
          requiresClientMerge: data.qualities.hd.requiresClientMerge,
          videoUrl: data.qualities.hd.videoUrl,
          audioUrl: data.qualities.hd.audioUrl,
          videoProxyUrl: data.qualities.hd.videoProxyUrl,
          audioProxyUrl: data.qualities.hd.audioProxyUrl,
          vcodec: data.qualities.hd.vcodec,
          acodec: data.qualities.hd.acodec,
          videoExt: data.qualities.hd.videoExt,
          audioExt: data.qualities.hd.audioExt,
        },
        ...(data.qualities.sd?.downloadUrl
          ? [
              {
                type: 'sd',
                mainTitle: isBn
                  ? 'স্ট্যান্ডার্ড কোয়ালিটি (SD)'
                  : data.qualities.sd.quality || 'Standard Quality',
                subDetails: `${data.qualities.sd.format || 'MP4'} • ${data.qualities.sd.size}`,
                downloadUrl: data.qualities.sd.downloadUrl,
                qualityLabel: data.qualities.sd.quality || 'Standard Quality',
                format: data.qualities.sd.format || 'MP4',
                requiresClientMerge: data.qualities.sd.requiresClientMerge,
                videoUrl: data.qualities.sd.videoUrl,
                audioUrl: data.qualities.sd.audioUrl,
                videoProxyUrl: data.qualities.sd.videoProxyUrl,
                audioProxyUrl: data.qualities.sd.audioProxyUrl,
                vcodec: data.qualities.sd.vcodec,
                acodec: data.qualities.sd.acodec,
                videoExt: data.qualities.sd.videoExt,
                audioExt: data.qualities.sd.audioExt,
              },
            ]
          : []),
        ...(data.qualities.audio?.downloadUrl
          ? [
              {
                type: 'audio',
                mainTitle: isBn
                  ? `${data.qualities.audio.format || 'M4A'} (শুধুমাত্র অডিও)`
                  : `${data.qualities.audio.format || 'M4A'} (Audio Only)`,
                subDetails: isBn
                  ? `${data.qualities.audio.format || 'M4A'} • অডিও ট্র্যাক • ${data.qualities.audio.size}`
                  : `${data.qualities.audio.format || 'M4A'} • Audio Track • ${data.qualities.audio.size}`,
                downloadUrl: data.qualities.audio.downloadUrl,
                qualityLabel: 'Audio Only',
                format: data.qualities.audio.format || 'M4A',
              },
            ]
          : []),
      ];

  const effectiveQualityList = data.qualityList;

  const rawDownloadOptions: DownloadOption[] =
    effectiveQualityList && effectiveQualityList.length > 0
      ? effectiveQualityList.map((item) => {
          const formatText = (item.format || (item.id === 'audio' ? 'M4A' : 'MP4')).toUpperCase();
          let mainTitle = '';
          if (isTikTok) {
            if (isBn && item.id === 'hd') mainTitle = 'উচ্চ মানের HD (ওয়াটারমার্ক ছাড়া)';
            else if (isBn && item.id === 'sd') mainTitle = 'স্ট্যান্ডার্ড কোয়ালিটি (ওয়াটারমার্ক ছাড়া)';
            else mainTitle = item.label;
          } else if (item.id === '2160p' || /^2160p\b/i.test(item.id)) {
            mainTitle = '2160p (4K Ultra HD)';
          } else if (item.id === '1440p' || /^1440p\b/i.test(item.id)) {
            mainTitle = '1440p (2K Quad HD)';
          } else if (item.id === '1080p' || /^1080p\b/i.test(item.id)) {
            mainTitle = '1080p (Full HD)';
          } else if (item.id === '720p' || /^720p\b/i.test(item.id)) {
            mainTitle = '720p (HD)';
          } else if (item.id === '540p' || /^540p\b/i.test(item.id)) {
            mainTitle = '540p (SD)';
          } else if (item.id === '480p' || /^480p\b/i.test(item.id)) {
            mainTitle = '480p (SD)';
          } else if (item.id === '360p' || /^360p\b/i.test(item.id)) {
            mainTitle = isBn ? '360p (স্ট্যান্ডার্ড)' : '360p (Standard)';
          } else if (item.id === '240p' || /^240p\b/i.test(item.id)) {
            mainTitle = isBn ? '240p (লো কোয়ালিটি)' : '240p (Low)';
          } else if (item.id === '144p' || /^144p\b/i.test(item.id)) {
            mainTitle = isBn ? '144p (ডেটা সেভার)' : '144p (Data Saver)';
          } else if (item.id === 'audio' || AUDIO_FORMATS.has(formatText)) {
            mainTitle = isBn ? `${formatText} (শুধুমাত্র অডিও)` : `${formatText} (Audio Only)`;
          } else {
            mainTitle = item.label;
          }

          const draftOpt = {
            type: item.id,
            mainTitle,
            subDetails: item.sublabel || '',
            rawSubDetails: item.sublabel || '',
            downloadUrl: item.downloadUrl,
            qualityLabel: item.qualityLabel,
            format: formatText,
            requiresClientMerge: item.requiresClientMerge,
            videoUrl: item.videoUrl,
            audioUrl: item.audioUrl,
            videoProxyUrl: item.videoProxyUrl,
            audioProxyUrl: item.audioProxyUrl,
            vcodec: item.vcodec,
            acodec: item.acodec,
            videoExt: item.videoExt,
            audioExt: item.audioExt,
          };

          return {
            ...draftOpt,
            subDetails: buildCleanSubDetails(draftOpt, isAudioOption(draftOpt), isTikTok, isBn),
          };
        })
      : fallbackOptions.map((opt) => {
          const formatText = (opt.format || (opt.type === 'audio' ? 'M4A' : 'MP4')).toUpperCase();
          const draftOpt = {
            ...opt,
            format: formatText,
            rawSubDetails: opt.subDetails,
          };
          return {
            ...draftOpt,
            subDetails: buildCleanSubDetails(draftOpt, isAudioOption(draftOpt), isTikTok, isBn),
          };
        });

  if (
    data.qualities.audio?.downloadUrl &&
    !rawDownloadOptions.some((opt) => isAudioOption(opt))
  ) {
    const audioFormat = (data.qualities.audio.format || 'M4A').toUpperCase();
    const audioDraft: DownloadOption = {
      type: 'audio',
      mainTitle: isBn
        ? `${audioFormat} (শুধুমাত্র অডিও)`
        : `${audioFormat} (Audio Only)`,
      subDetails: data.qualities.audio.size || '',
      rawSubDetails: data.qualities.audio.size || '',
      downloadUrl: data.qualities.audio.downloadUrl,
      qualityLabel: `${audioFormat} Audio Only`,
      format: audioFormat,
    };
    rawDownloadOptions.push({
      ...audioDraft,
      subDetails: buildCleanSubDetails(audioDraft, true, isTikTok, isBn),
    });
  }

  const uniqueOptions = deduplicateOptions(rawDownloadOptions);
  const videoOptions = uniqueOptions.filter((opt) => !isAudioOption(opt));
  const rawAudioOptions = uniqueOptions.filter((opt) => isAudioOption(opt));

  // Build dedicated audio-only options (M4A original + MP3 browser-converted) for /insta-audio
  const audioOnlyOptions: DownloadOption[] = (() => {
    if (!audioOnly) return [];

    const isDirectNonMerge = (url?: string) =>
      Boolean(url && !url.includes('/api/merge?'));

    const directAudioObj = data.qualities.audio?.downloadUrl
      ? data.qualities.audio
      : undefined;
    const directAudioFromList = rawAudioOptions.find((o) => isDirectNonMerge(o.downloadUrl));

    const directAudioUrl =
      (directAudioObj && isDirectNonMerge(directAudioObj.downloadUrl)
        ? directAudioObj.downloadUrl
        : undefined) || directAudioFromList?.downloadUrl;

    const directAudioInlineUrl =
      (directAudioObj && isDirectNonMerge(directAudioObj.url)
        ? directAudioObj.url
        : undefined) || directAudioUrl;

    const directAudioExt = (
      directAudioObj?.format ||
      directAudioFromList?.format ||
      'm4a'
    )
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '') || 'm4a';

    const directAudioSize = extractRealFileSize(
      directAudioObj?.size || directAudioFromList?.rawSubDetails || directAudioFromList?.subDetails
    );

    // Fallback progressive MP4 stream when Instagram returns combined video+audio only
    const fallbackVideoCandidate =
      (data.qualities.sd &&
      !data.qualities.sd.requiresClientMerge &&
      isDirectNonMerge(data.qualities.sd.downloadUrl)
        ? data.qualities.sd
        : undefined) ||
      (data.qualities.hd &&
      !data.qualities.hd.requiresClientMerge &&
      isDirectNonMerge(data.qualities.hd.downloadUrl)
        ? data.qualities.hd
        : undefined);

    const bestMergeAudioFallback =
      (data.bestAudioUrl && isDirectNonMerge(data.bestAudioUrl)
        ? data.bestAudioUrl
        : undefined) ||
      data.qualityList?.find((q) => q.audioUrl && isDirectNonMerge(q.audioUrl))?.audioUrl;

    const audioSourceUrl =
      directAudioInlineUrl ||
      directAudioUrl ||
      bestMergeAudioFallback ||
      fallbackVideoCandidate?.downloadUrl ||
      (isDirectNonMerge(data.previewUrl) ? data.previewUrl : undefined);

    const audioSourceProxyUrl =
      fallbackVideoCandidate?.videoProxyUrl ||
      (audioSourceUrl && audioSourceUrl.startsWith('/api/download') ? audioSourceUrl : undefined);

    const sourceExt =
      directAudioInlineUrl || directAudioUrl || bestMergeAudioFallback
        ? directAudioExt
        : (fallbackVideoCandidate?.format || 'mp4').toLowerCase();

    const list: DownloadOption[] = [];

    if (directAudioUrl && (directAudioExt === 'm4a' || directAudioExt === 'mp4' || directAudioExt === 'aac')) {
      list.push({
        type: 'audio_m4a',
        mainTitle: isBn ? 'M4A অরিজিনাল অডিও (তাৎক্ষণিক)' : 'M4A - Original Audio (Instant)',
        subDetails: [
          'M4A',
          isBn ? 'অরিজিনাল কোয়ালিটি' : 'Original Quality',
          ...(directAudioSize ? [directAudioSize] : []),
        ].join(' • '),
        downloadUrl: directAudioUrl,
        qualityLabel: 'M4A Original Audio',
        format: 'M4A',
      });
    } else if (audioSourceUrl) {
      list.push({
        type: 'audio_m4a',
        mainTitle: isBn ? 'M4A অরিজিনাল অডিও' : 'M4A - Original Audio',
        subDetails: isBn
          ? 'M4A • লসলেস অডিও এক্সট্রাক্ট'
          : 'M4A • Lossless Audio Extract',
        downloadUrl: audioSourceUrl,
        qualityLabel: 'M4A Original Audio',
        format: 'M4A',
        extractAudioFormat: 'm4a',
        sourceMediaUrl: audioSourceUrl,
        sourceMediaProxyUrl: audioSourceProxyUrl,
        sourceInputExt: sourceExt,
      });
    }

    if (audioSourceUrl) {
      list.push({
        type: 'audio_mp3',
        mainTitle: isBn ? 'MP3 ইউনিভার্সাল অডিও (192 kbps)' : 'MP3 - High Quality Audio (192 kbps)',
        subDetails: isBn
          ? 'MP3 • সব ডিভাইসে সাপোর্টেড'
          : 'MP3 • Universal Compatibility',
        downloadUrl: audioSourceUrl,
        qualityLabel: 'MP3 Audio 192kbps',
        format: 'MP3',
        extractAudioFormat: 'mp3',
        sourceMediaUrl: audioSourceUrl,
        sourceMediaProxyUrl: audioSourceProxyUrl,
        sourceInputExt: sourceExt,
      });
    }

    return list;
  })();

  const audioOptions = audioOnly ? audioOnlyOptions : rawAudioOptions;
  const effectiveTab: 'video' | 'audio' = audioOnly
    ? 'audio'
    : mediaTab === 'video' && videoOptions.length === 0 && audioOptions.length > 0
    ? 'audio'
    : mediaTab;
  const visibleOptions = effectiveTab === 'video' ? videoOptions : audioOptions;

  const firstMergedBlob = Object.values(mergedBlobs)[0]?.url;
  const isNonMergeUrl = (url?: string) => Boolean(url && !url.includes('/api/merge'));
  const directAudioPreviewSrc =
    firstMergedBlob ||
    (isNonMergeUrl(data.qualities.audio?.url) ? data.qualities.audio?.url : undefined) ||
    (isNonMergeUrl(data.qualities.audio?.downloadUrl)
      ? data.qualities.audio?.downloadUrl
      : undefined) ||
    (isNonMergeUrl(data.bestAudioUrl || undefined) ? data.bestAudioUrl || undefined : undefined);

  const previewVideoSrc =
    (!audioOnly ? firstMergedBlob : undefined) ||
    (isNonMergeUrl(data.previewUrl) ? data.previewUrl : undefined) ||
    (isNonMergeUrl(data.qualities.sd?.url) && !data.qualities.sd?.requiresClientMerge
      ? data.qualities.sd?.url
      : undefined) ||
    (isNonMergeUrl(data.qualities.hd.url) && !data.qualities.hd.requiresClientMerge
      ? data.qualities.hd.url
      : undefined);
  const canPreviewVideo = Boolean(previewVideoSrc);
  const isPreviewVideoOnly = false;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="w-full max-w-xl mx-auto mt-6 p-5 sm:p-6 rounded-2xl bg-[#FFFFFF] border border-[#E2E8F0] shadow-xs text-slate-900"
    >
      {/* Top Header Row */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <span className="text-xs font-medium text-slate-500 font-sans">
          {audioOnly
            ? isBn
              ? 'অডিও ফরম্যাট নির্বাচন করুন'
              : 'Select Audio Format'
            : isBn
            ? 'ডাউনলোড কোয়ালিটি নির্বাচন করুন'
            : 'Download Quality'}
        </span>
        <button
          onClick={onReset}
          className="text-xs font-medium text-slate-600 hover:text-[#2563EB] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-[#F8FAFC] transition-colors font-sans whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {isBn ? 'আরেকটি লিংক দিন' : 'Fetch Another'}
        </button>
      </div>

      {/* 1. Video Preview Thumbnail */}
      <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-slate-900 border border-[#E2E8F0]">
        <img
          src={data.thumbnail}
          alt={data.title}
          className="w-full h-full object-cover"
          referrerPolicy="no-referrer"
        />

        {/* Soft contrast overlay */}
        <div className="absolute inset-0 bg-black/20 hover:bg-black/30 transition-colors" />

        {/* Centered Play Button (only when a lightweight non-merge preview exists) */}
        {canPreviewVideo && (
          <button
            onClick={() => setIsPreviewOpen(true)}
            className="absolute inset-0 flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] cursor-pointer"
            aria-label={isBn ? 'ভিডিও প্রিভিউ দেখুন' : 'Preview video'}
          >
            <div className="w-12 h-12 rounded-full bg-black/55 border border-white/25 text-white flex items-center justify-center hover:bg-black/70 transition-colors">
              <Play className="w-5 h-5 fill-white ml-0.5 text-white" />
            </div>
          </button>
        )}

        {/* Duration badge at bottom right */}
        {data.duration && (
          <div className="absolute bottom-2.5 right-2.5 bg-black/70 text-white text-[11px] font-sans px-2 py-0.5 rounded-md font-medium tabular-nums">
            {data.duration}
          </div>
        )}
      </div>

      {/* 2. Clean Metadata (Title and Creator Name Only) */}
      <div className="mt-4 mb-4 text-left space-y-1">
        <h2 className="text-base sm:text-lg font-semibold text-slate-900 leading-snug tracking-tight font-sans">
          {data.title}
        </h2>
        <p className="text-sm text-slate-500 font-normal font-sans">
          {data.author || platformConfig.name}
        </p>
      </div>

      {/* Inline Audio Preview Player for Audio-Only Mode */}
      {audioOnly && directAudioPreviewSrc && (
        <div className="mb-4 p-3 rounded-xl bg-pink-50/70 border border-pink-200/70 space-y-1.5 text-left">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E1306C]">
            <Music className="w-3.5 h-3.5" />
            <span>{isBn ? 'অডিও প্রিভিউ' : 'Audio Preview'}</span>
          </div>
          <audio
            controls
            preload="metadata"
            src={directAudioPreviewSrc}
            className="w-full h-9"
          />
        </div>
      )}

      {/* 3. Video / Audio Segmented Toggle (hidden on dedicated audio-only pages) */}
      {!audioOnly && (
        <div
          role="tablist"
          aria-label={isBn ? 'মিডিয়া ফরম্যাট নির্বাচন করুন' : 'Select media format'}
          className="grid grid-cols-2 gap-1 p-1 mb-3 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'video'}
            onClick={() => setMediaTab('video')}
            className={`h-9 px-3 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
              effectiveTab === 'video'
                ? 'bg-[#FFFFFF] text-[#2563EB] shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Video
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'audio'}
            onClick={() => setMediaTab('audio')}
            className={`h-9 px-3 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
              effectiveTab === 'audio'
                ? 'bg-[#FFFFFF] text-[#2563EB] shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Audio
          </button>
        </div>
      )}

      {/* 4. Filtered Download Quality List */}
      <div role="tabpanel" className="space-y-2">
        {visibleOptions.length > 0 ? (
          visibleOptions.map((opt) => {
            const { finalDownloadUrl } = getOptionTarget(opt);
            const readyBlob = mergedBlobs[opt.type];
            const preparedUrl = preparedDownloads[opt.type];

            const isServerMerge = !opt.requiresClientMerge && finalDownloadUrl.includes('/api/merge?');
            const isReadyClientMerge = Boolean((opt.requiresClientMerge || opt.extractAudioFormat) && readyBlob);
            const isReadyServerMerge = Boolean(isServerMerge && preparedUrl);
            const isReadyToSave = isReadyClientMerge || isReadyServerMerge;

            return (
              <button
                key={opt.type}
                type="button"
                onClick={() => startProcessingOption(opt)}
                className="w-full group bg-[#F8FAFC] hover:bg-[#F1F5F9] active:bg-[#E2E8F0]/70 text-slate-900 px-4 py-3 rounded-xl border border-[#E2E8F0] transition-colors duration-150 flex items-center justify-between gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] cursor-pointer"
              >
                {/* Left side: Clear Quality Title & Non-Truncated Format Details */}
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="font-semibold text-sm text-slate-800 font-sans leading-snug">
                    {opt.mainTitle}
                  </span>
                  <span className="text-xs text-slate-500 font-normal font-sans mt-0.5 leading-snug break-words">
                    {isReadyToSave
                      ? isBn
                        ? `${opt.format} • প্রস্তুত — সেভ করতে ক্লিক করুন`
                        : `${opt.format} • Ready to Save`
                      : opt.subDetails}
                  </span>
                </div>

                {/* Right side: Ocean Blue Download Action Button */}
                <div
                  className={`w-9 h-9 rounded-full text-white flex items-center justify-center shrink-0 transition-colors ${
                    isReadyToSave
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-[#2563EB] group-hover:bg-[#1D4ED8]'
                  }`}
                >
                  {isReadyToSave ? (
                    <Check className="w-4 h-4 text-white" />
                  ) : (
                    <ArrowDown className="w-4 h-4 text-white" />
                  )}
                </div>
              </button>
            );
          })
        ) : (
          <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] px-4 py-6 text-center text-sm text-slate-500 font-sans">
            {effectiveTab === 'audio'
              ? isBn
                ? 'এই ভিডিওর জন্য আলাদা অডিও ফরম্যাট পাওয়া যায়নি।'
                : 'No separate audio format is available for this video.'
              : isBn
              ? 'এই লিংকের জন্য কোনো ভিডিও ফরম্যাট পাওয়া যায়নি।'
              : 'No video format is available for this link.'}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="mt-5 pt-3.5 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-slate-500 font-sans">
        <button
          onClick={handleCopyLink}
          className="flex items-center gap-1.5 hover:text-[#2563EB] transition-colors font-medium cursor-pointer"
        >
          {copiedLink ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              <span className="text-emerald-600 font-medium">
                {isBn ? 'ক্লিপবোর্ডে কপি হয়েছে!' : 'Copied to Clipboard!'}
              </span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>{isBn ? 'লিংক কপি করুন' : 'Copy Link'}</span>
            </>
          )}
        </button>

        <a
          href={previewVideoSrc || data.originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 hover:text-[#2563EB] transition-colors font-medium text-slate-500 text-xs"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>{isBn ? 'ডিরেক্ট লিংক' : 'Direct Link'}</span>
        </a>
      </div>

      {/* Video Preview Modal */}
      <AnimatePresence>
        {isPreviewOpen && previewVideoSrc && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setIsPreviewOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-2xl bg-slate-900 rounded-2xl overflow-hidden shadow-2xl border border-slate-800"
            >
              <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-900">
                <div className="min-w-0 pr-3">
                  <span className="text-xs sm:text-sm font-medium text-white truncate block max-w-md">
                    {data.title}
                  </span>
                  {isPreviewVideoOnly && (
                    <span className="text-[11px] text-slate-400 block mt-0.5">
                      {isBn
                        ? 'মিউট প্রিভিউ — অডিওসহ সেভ করতে HD অপশন ডাউনলোড করুন'
                        : 'Muted preview — download an HD option to merge audio in your browser'}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => setIsPreviewOpen(false)}
                  className="p-1.5 rounded-full hover:bg-slate-800 text-slate-400 hover:text-white transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="aspect-video w-full bg-black relative flex items-center justify-center">
                <video
                  src={previewVideoSrc}
                  controls
                  autoPlay
                  className="w-full h-full object-contain"
                  poster={data.thumbnail}
                >
                  {isBn
                    ? 'আপনার ব্রাউজার HTML ভিডিও প্লেব্যাক সমর্থন করে না।'
                    : 'Your browser does not support HTML video playback.'}
                </video>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Minimal Download Processing Card Modal */}
      <DownloadProcessingCard
        isOpen={isProcessingOpen}
        state={processingState}
        onClose={handleCloseProcessingCard}
        onDownload={handleConfirmDownload}
        onRetry={handleRetryProcessing}
      />
    </motion.div>
  );
};
