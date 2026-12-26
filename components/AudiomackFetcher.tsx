'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  Check,
  Clipboard,
  Clock,
  Disc3,
  Download,
  ExternalLink,
  Image as ImageIcon,
  ListMusic,
  Loader2,
  Maximize2,
  Music,
  Pause,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SkeletonLoader } from './SkeletonLoader';
import { getLocalizedPlatformConfig } from '@/lib/platforms-bn';
import type { Locale } from '@/lib/i18n';
import type { CmsPageContentRecord } from '@/lib/cms-types';
import type {
  AudiomackFormatOption,
  AudiomackResponseData,
  AudiomackTrackResult,
} from '@/app/api/audiomack/route';

interface AudiomackFetcherProps {
  locale?: Locale;
  cmsContent?: CmsPageContentRecord;
  onRecordDownload: (quality: string) => void;
}

function triggerBrowserDownload(href: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.rel = 'noopener noreferrer';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 1500);
}

function formatTimeMMSS(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function localizeAudiomackError(raw: string, isBn: boolean, errorCode?: string): string {
  if (!isBn) return raw;
  const lower = raw.toLowerCase();
  if (errorCode === 'AUDIOMACK_INVALID_URL' || lower.includes('only audiomack')) {
    return 'অনুগ্রহ করে একটি সঠিক Audiomack লিংক (audiomack.com) পেস্ট করুন।';
  }
  if (errorCode === 'AUDIOMACK_NOT_FOUND' || lower.includes('not found') || lower.includes('removed')) {
    return 'এই Audiomack গান বা অ্যালবামটি খুঁজে পাওয়া যায়নি অথবা এটি প্রাইভেট/ডিলিট করা হয়েছে।';
  }
  if (errorCode === 'AUDIOMACK_RATE_LIMITED' || lower.includes('too many')) {
    return 'অতিরিক্ত অনুরোধ পাঠানো হয়েছে। অনুগ্রহ করে এক মিনিট পর আবার চেষ্টা করুন।';
  }
  if (errorCode === 'AUDIOMACK_TIMEOUT' || lower.includes('timed out')) {
    return 'তথ্য আনতে সময় বেশি লেগেছে। অনুগ্রহ করে আবার চেষ্টা করুন।';
  }
  if (
    errorCode === 'AUDIOMACK_BACKEND_NOT_CONFIGURED' ||
    errorCode === 'AUDIOMACK_BACKEND_AUTH_ERROR' ||
    errorCode === 'AUDIOMACK_BACKEND_UNREACHABLE'
  ) {
    return 'yt-dlp ব্যাকএন্ড সার্ভারের সাথে সংযোগ বা কনফিগারেশনে সমস্যা হয়েছে। অনুগ্রহ করে VPS স্ট্যাটাস ও সেটিংস যাচাই করুন।';
  }
  if (errorCode === 'AUDIOMACK_NO_AUDIO' || lower.includes('no downloadable audio')) {
    return 'এই Audiomack লিংক থেকে ডাউনলোডযোগ্য অডিও স্ট্রিম পাওয়া যায়নি।';
  }
  return 'এই Audiomack লিংকটি থেকে তথ্য সংগ্রহ করা যায়নি। লিংকটি পাবলিক ও সঠিক কি না যাচাই করুন।';
}

export const AudiomackFetcher: React.FC<AudiomackFetcherProps> = ({
  locale = 'en',
  cmsContent,
  onRecordDownload,
}) => {
  const isBn = locale === 'bn';
  const baseConfig = getLocalizedPlatformConfig('audiomack-downloader', isBn ? 'bn' : 'en');
  const platformConfig = cmsContent
    ? {
        ...baseConfig,
        heroTitle: cmsContent.heroTitle || baseConfig.heroTitle,
        heroSubtitle: cmsContent.heroSubtitle || baseConfig.heroSubtitle,
        placeholder: cmsContent.placeholder || baseConfig.placeholder,
      }
    : baseConfig;

  const [input, setInput] = useState('');
  const [state, setState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [data, setData] = useState<AudiomackResponseData | null>(null);
  const [activeTrackIndex, setActiveTrackIndex] = useState(0);
  const [coverLoadError, setCoverLoadError] = useState(false);
  const [isCoverZoomOpen, setIsCoverZoomOpen] = useState(false);
  const [downloadedId, setDownloadedId] = useState<string | null>(null);
  const [coverDownloaded, setCoverDownloaded] = useState(false);

  // Live audio player state
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [audioError, setAudioError] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const activeTrack: AudiomackTrackResult | null =
    data && data.tracks[activeTrackIndex] ? data.tracks[activeTrackIndex] : null;

  const resetPlayerState = () => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setMediaDuration(0);
    setAudioError('');
  };

  useEffect(() => {
    const el = audioRef.current;
    return () => {
      if (el) {
        el.pause();
      }
    };
  }, []);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setInput(text.trim());
        setErrorMessage('');
      }
    } catch {
      inputRef.current?.focus();
    }
  };

  const handleClear = () => {
    setInput('');
    setErrorMessage('');
    inputRef.current?.focus();
  };

  const handleReset = () => {
    resetPlayerState();
    setState('idle');
    setData(null);
    setActiveTrackIndex(0);
    setErrorMessage('');
    setCoverLoadError(false);
    setIsCoverZoomOpen(false);
    setDownloadedId(null);
    setCoverDownloaded(false);
  };

  const handleFetch = async (overrideInput?: string) => {
    const url = (overrideInput ?? input).trim();
    if (!url) {
      setErrorMessage(
        isBn
          ? 'অনুগ্রহ করে একটি Audiomack গান, অ্যালবাম বা প্লেলিস্টের লিংক পেস্ট করুন।'
          : 'Please paste an Audiomack song, album, or playlist URL.'
      );
      inputRef.current?.focus();
      return;
    }

    resetPlayerState();
    setErrorMessage('');
    setCoverLoadError(false);
    setIsCoverZoomOpen(false);
    setDownloadedId(null);
    setCoverDownloaded(false);
    setActiveTrackIndex(0);
    setState('loading');
    setData(null);

    try {
      const res = await fetch('/api/audiomack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, locale }),
      });

      const json = await res.json();
      if (!res.ok || !json?.success || !json?.data) {
        const rawErr = json?.error || 'Could not fetch this Audiomack track.';
        throw new Error(localizeAudiomackError(rawErr, isBn, json?.errorCode));
      }

      setData(json.data as AudiomackResponseData);
      setState('success');
    } catch (err: unknown) {
      const rawMsg =
        err instanceof Error ? err.message : 'Failed to extract Audiomack track.';
      setErrorMessage(
        isBn && !/[\u0980-\u09FF]/.test(rawMsg)
          ? localizeAudiomackError(rawMsg, true)
          : rawMsg
      );
      setState('error');
    }
  };

  const handleSelectTrack = (index: number) => {
    if (index === activeTrackIndex) return;
    resetPlayerState();
    setCoverLoadError(false);
    setDownloadedId(null);
    setCoverDownloaded(false);
    setActiveTrackIndex(index);
  };

  const handleTogglePlay = async () => {
    const el = audioRef.current;
    if (!el || !activeTrack) return;
    setAudioError('');

    if (!el.paused) {
      el.pause();
      setIsPlaying(false);
      return;
    }

    try {
      setIsBuffering(true);
      await el.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
      setAudioError(
        isBn
          ? 'লাইভ প্লেব্যাক শুরু করা যায়নি। নিচের ডাউনলোড বাটন থেকে সরাসরি অডিও সেভ করতে পারেন।'
          : 'Live preview could not start. You can still download the audio directly below.'
      );
    } finally {
      setIsBuffering(false);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(e.target.value);
    const el = audioRef.current;
    if (!el || !Number.isFinite(nextTime)) return;
    el.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const handleToggleMute = () => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
  };

  const handleDownloadAudio = (option: AudiomackFormatOption) => {
    onRecordDownload(`Audiomack ${option.format}${option.bitrate ? ` ${option.bitrate}k` : ''}`);
    triggerBrowserDownload(option.downloadUrl);
    setDownloadedId(option.id);
    setTimeout(() => {
      setDownloadedId((curr) => (curr === option.id ? null : curr));
    }, 3500);
  };

  const handleDownloadCover = () => {
    if (!activeTrack?.coverDownloadUrl) return;
    onRecordDownload(`Audiomack Cover ${activeTrack.coverExt}`);
    triggerBrowserDownload(activeTrack.coverDownloadUrl);
    setCoverDownloaded(true);
    setTimeout(() => setCoverDownloaded(false), 3000);
  };

  const effectiveDuration =
    mediaDuration > 0
      ? mediaDuration
      : activeTrack?.durationSeconds || 0;

  const progressPercent =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100)) : 0;

  const formattedArtists = activeTrack
    ? activeTrack.featuring.length > 0
      ? `${activeTrack.artist} · feat. ${activeTrack.featuring.join(', ')}`
      : activeTrack.artist
    : '';

  return (
    <section className="relative z-10 w-full max-w-3xl mx-auto text-center pt-10 sm:pt-12 md:pt-14 pb-8 sm:pb-10 px-4">
      {/* Hero Header */}
      <div className="space-y-3 sm:space-y-3.5 mb-7 sm:mb-8">
        <h1
          className={`max-w-3xl mx-auto font-bold text-[#1E293B] tracking-[-0.025em] text-balance ${
            isBn
              ? 'text-[27px] sm:text-[38px] lg:text-[42px] leading-[1.3] sm:leading-[1.24]'
              : 'text-[28px] sm:text-[40px] lg:text-[46px] leading-[1.16] sm:leading-[1.14]'
          }`}
        >
          {platformConfig.heroTitle}
        </h1>

        <p className="max-w-xl mx-auto text-sm sm:text-[17px] text-slate-600 font-normal leading-relaxed">
          {platformConfig.heroSubtitle}
        </p>
      </div>

      {/* URL Input & Action Button */}
      <div className="w-full max-w-2xl mx-auto space-y-3">
        <div
          className={`relative flex items-center bg-white border border-slate-200 rounded-xl shadow-xs hover:shadow-sm focus-within:shadow-md transition-all duration-200 ${platformConfig.focusBorder}`}
        >
          <input
            ref={inputRef}
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (errorMessage) setErrorMessage('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleFetch();
              }
            }}
            placeholder={platformConfig.placeholder}
            aria-label={platformConfig.placeholder}
            className="w-full py-4 pl-4 pr-24 bg-transparent text-slate-900 placeholder:text-slate-400 text-sm sm:text-base font-normal rounded-xl focus:outline-none"
          />

          <div className="absolute right-3 flex items-center gap-1.5">
            {input && (
              <button
                type="button"
                onClick={handleClear}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label={isBn ? 'মুছে ফেলুন' : 'Clear input'}
                title={isBn ? 'মুছে ফেলুন' : 'Clear text'}
              >
                <X className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={handlePaste}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium text-xs transition-colors border border-slate-200/80 shadow-2xs focus:outline-none focus-visible:ring-2 cursor-pointer whitespace-nowrap shrink-0"
              title={isBn ? 'ক্লিপবোর্ড থেকে পেস্ট করুন' : 'Paste from clipboard'}
            >
              <Clipboard className={`w-3.5 h-3.5 ${platformConfig.iconColor}`} />
              <span className="hidden sm:inline">{isBn ? 'পেস্ট করুন' : 'Paste'}</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleFetch()}
          disabled={state === 'loading'}
          className={`w-full text-white font-semibold py-3.5 px-6 rounded-xl transition-all duration-200 flex items-center justify-center gap-2.5 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer ${platformConfig.buttonBg}`}
        >
          {state === 'loading' ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin text-white" />
              <span>{isBn ? 'গানের তথ্য খোঁজা হচ্ছে...' : 'Fetching Audio Track...'}</span>
            </>
          ) : (
            <>
              <Music className="w-5 h-5 text-white" />
              <span>{isBn ? 'গান ও MP3 লিংক আনুন' : 'Fetch Audio & MP3'}</span>
            </>
          )}
        </button>

        {errorMessage && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            role="alert"
            className="flex items-center justify-center gap-2 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 p-3 rounded-xl text-left sm:text-center"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </motion.div>
        )}

        <p className="text-xs text-slate-500 pt-1">
          {isBn
            ? 'সাপোর্টেড: audiomack.com গান, অ্যালবাম ও প্লেলিস্ট লিংক'
            : 'Supports audiomack.com song, album, and playlist links'}
        </p>
      </div>

      {/* Results Area */}
      <AnimatePresence mode="wait">
        {state === 'loading' && <SkeletonLoader key="loading" locale={locale} />}

        {state === 'success' && data && activeTrack && (
          <motion.div
            key="audiomack-result"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-2xl mx-auto mt-7 p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-xs text-slate-900 text-left space-y-5"
          >
            {/* Top utility row */}
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
                <span className="font-semibold text-slate-800 whitespace-nowrap shrink-0">
                  {data.isCollection
                    ? data.collectionType === 'playlist'
                      ? isBn
                        ? 'প্লেলিস্ট'
                        : 'Playlist'
                      : isBn
                      ? 'অ্যালবাম'
                      : 'Album'
                    : isBn
                    ? 'সিঙ্গেল ট্র্যাক'
                    : 'Track'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums truncate">
                  {activeTrack.duration}
                </span>
                {activeTrack.bestDownload.bitrate ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums whitespace-nowrap shrink-0">
                      {activeTrack.bestDownload.format} {activeTrack.bestDownload.bitrate} kbps
                    </span>
                  </>
                ) : null}
              </div>

              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isBn ? 'নতুন লিংক' : 'New Link'}</span>
              </button>
            </div>

            {/* Cover Art + Track Metadata Split */}
            <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-5 items-stretch">
              {/* Cover Art Slot */}
              <div className="flex flex-col gap-2.5 w-full max-w-[240px] mx-auto sm:mx-0">
                <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-slate-900 border border-slate-200/80">
                  {activeTrack.coverPreviewUrl && !coverLoadError ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeTrack.coverPreviewUrl}
                        alt={`${activeTrack.title} cover art by ${activeTrack.artist}`}
                        referrerPolicy="no-referrer"
                        onError={() => setCoverLoadError(true)}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setIsCoverZoomOpen(true)}
                        aria-label={isBn ? 'কভার আর্ট বড় করে দেখুন' : 'View full size cover art'}
                        className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-black/70 hover:bg-black/85 text-white text-[11px] font-medium backdrop-blur-xs transition-colors cursor-pointer"
                      >
                        <Maximize2 className="w-3 h-3" />
                        <span>{isBn ? 'বড় করুন' : 'Zoom'}</span>
                      </button>
                    </>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 via-slate-900 to-amber-950 text-amber-400 p-4 text-center gap-2">
                      <Disc3 className="w-10 h-10 opacity-85" />
                      <span className="text-[11px] font-medium text-slate-300 line-clamp-2">
                        {activeTrack.title}
                      </span>
                    </div>
                  )}
                </div>

                {/* Full-Resolution Cover Art Download Button */}
                {activeTrack.coverDownloadUrl && (
                  <button
                    type="button"
                    onClick={handleDownloadCover}
                    className={`w-full py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      coverDownloaded
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    {coverDownloaded ? (
                      <>
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>{isBn ? 'কভার সেভ হচ্ছে' : 'Cover Saving'}</span>
                      </>
                    ) : (
                      <>
                        <ImageIcon className="w-3.5 h-3.5 shrink-0 text-[#C97B00]" />
                        <span className="truncate">
                          {isBn
                            ? `কভার আর্ট (${activeTrack.coverWidth ? `${activeTrack.coverWidth}px` : 'HD'})`
                            : `Cover Art (${activeTrack.coverWidth ? `${activeTrack.coverWidth}px` : activeTrack.coverExt})`}
                        </span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Metadata Column */}
              <div className="flex flex-col justify-between gap-4 min-w-0">
                <div className="space-y-3 min-w-0">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-slate-900 leading-snug tracking-tight break-words">
                      {activeTrack.title}
                    </h2>
                    <p className="mt-1 text-sm sm:text-base font-medium text-slate-700 break-words">
                      {formattedArtists}
                    </p>
                  </div>

                  {/* Clean Metadata Rows (zero-pill unboxed typography) */}
                  <dl className="grid grid-cols-1 gap-2 pt-2 border-t border-slate-100 text-xs sm:text-sm">
                    <div className="flex items-baseline justify-between gap-4">
                      <dt className="text-slate-500 shrink-0">
                        {isBn ? 'শিল্পী' : 'Artist'}
                      </dt>
                      <dd className="text-slate-900 font-medium text-right break-words">
                        {activeTrack.artist}
                      </dd>
                    </div>

                    {activeTrack.featuring.length > 0 && (
                      <div className="flex items-baseline justify-between gap-4">
                        <dt className="text-slate-500 shrink-0">
                          {isBn ? 'ফিচারিং' : 'Featuring'}
                        </dt>
                        <dd className="text-slate-900 font-medium text-right break-words">
                          {activeTrack.featuring.join(', ')}
                        </dd>
                      </div>
                    )}

                    {(activeTrack.album || data.collectionTitle) && (
                      <div className="flex items-baseline justify-between gap-4">
                        <dt className="text-slate-500 shrink-0">
                          {data.collectionType === 'playlist'
                            ? isBn
                              ? 'প্লেলিস্ট'
                              : 'Playlist'
                            : isBn
                            ? 'অ্যালবাম'
                            : 'Album'}
                        </dt>
                        <dd className="text-slate-900 font-medium text-right break-words">
                          {activeTrack.album || data.collectionTitle}
                        </dd>
                      </div>
                    )}

                    <div className="flex items-baseline justify-between gap-4">
                      <dt className="text-slate-500 shrink-0 inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>{isBn ? 'সময়কাল' : 'Duration'}</span>
                      </dt>
                      <dd className="text-slate-900 font-semibold font-mono tabular-nums text-right">
                        {activeTrack.duration}
                      </dd>
                    </div>
                  </dl>
                </div>

                {activeTrack.url && (
                  <div className="pt-1">
                    <a
                      href={activeTrack.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B36E00] hover:text-[#8F5800] hover:underline underline-offset-4"
                    >
                      <span>{isBn ? 'Audiomack-এ খুলুন' : 'Open on Audiomack'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>
            </div>

            {/* Live In-Page Audio Player */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              {/* Hidden native audio element wired to signed streaming proxy */}
              <audio
                key={activeTrack.playUrl}
                ref={audioRef}
                src={activeTrack.playUrl}
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setMediaDuration(d);
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onWaiting={() => setIsBuffering(true)}
                onCanPlay={() => setIsBuffering(false)}
                onPlaying={() => {
                  setIsBuffering(false);
                  setIsPlaying(true);
                }}
                onPause={() => setIsPlaying(false)}
                onEnded={() => {
                  setIsPlaying(false);
                  setCurrentTime(0);
                }}
                onError={() => {
                  setIsBuffering(false);
                  setIsPlaying(false);
                  setAudioError(
                    isBn
                      ? 'এই ট্র্যাকটির লাইভ প্রিভিউ লোড হয়নি—নিচের ডাউনলোড বাটন ব্যবহার করে সরাসরি সেভ করুন।'
                      : 'Live audio preview could not load—use the Download button below to save the track.'
                  );
                }}
              />

              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={
                    isPlaying
                      ? isBn
                        ? 'গান থামান'
                        : 'Pause audio'
                      : isBn
                      ? 'লাইভ প্লে করুন'
                      : 'Play live preview'
                  }
                  className="w-11 h-11 rounded-full bg-slate-900 hover:bg-[#C97B00] text-white flex items-center justify-center transition-colors duration-150 shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFA200]"
                >
                  {isBuffering ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-5 h-5" />
                  ) : (
                    <Play className="w-5 h-5 ml-0.5" />
                  )}
                </button>

                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 truncate">
                      {isPlaying
                        ? isBn
                          ? 'এখন বাজছে'
                          : 'Now Playing'
                        : isBn
                        ? 'লাইভ প্রিভিউ শুনুন'
                        : 'Live Preview'}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                      {formatTimeMMSS(currentTime)} /{' '}
                      {effectiveDuration > 0 ? formatTimeMMSS(effectiveDuration) : activeTrack.duration}
                    </span>
                  </div>

                  <div className="relative flex items-center">
                    <input
                      type="range"
                      min={0}
                      max={effectiveDuration > 0 ? effectiveDuration : 100}
                      step={0.1}
                      value={Math.min(currentTime, effectiveDuration > 0 ? effectiveDuration : 100)}
                      onChange={handleSeek}
                      disabled={effectiveDuration <= 0}
                      aria-label={isBn ? 'অডিও প্রোগ্রেস বার' : 'Audio seek slider'}
                      className="w-full h-1.5 rounded-full appearance-none bg-slate-200 accent-[#E08A00] cursor-pointer disabled:opacity-50"
                      style={{
                        background: `linear-gradient(to right, #E08A00 ${progressPercent}%, #E2E8F0 ${progressPercent}%)`,
                      }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={isMuted ? (isBn ? 'সাউন্ড চালু করুন' : 'Unmute') : isBn ? 'মিউট করুন' : 'Mute'}
                  className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer shrink-0"
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>

              {audioError && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
                  {audioError}
                </p>
              )}
            </div>

            {/* Primary Highest-Quality Download Button (directly below player) */}
            <div className="space-y-3 pt-1">
              <button
                type="button"
                onClick={() => handleDownloadAudio(activeTrack.bestDownload)}
                className={`w-full py-3.5 px-5 rounded-xl text-white font-semibold text-sm sm:text-base flex items-center justify-center gap-2.5 transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
                  downloadedId === activeTrack.bestDownload.id
                    ? 'bg-emerald-600 hover:bg-emerald-700 focus-visible:ring-emerald-500'
                    : platformConfig.buttonBg
                }`}
              >
                {downloadedId === activeTrack.bestDownload.id ? (
                  <>
                    <Check className="w-5 h-5 shrink-0" />
                    <span>
                      {isBn
                        ? `ডাউনলোড শুরু হয়েছে (${activeTrack.bestDownload.format})`
                        : `Download Started (${activeTrack.bestDownload.format})`}
                    </span>
                  </>
                ) : (
                  <>
                    <Download className="w-5 h-5 shrink-0" />
                    <span className="truncate">
                      {isBn
                        ? `সর্বোচ্চ কোয়ালিটি ডাউনলোড (${activeTrack.bestDownload.format}${activeTrack.bestDownload.bitrate ? ` ${activeTrack.bestDownload.bitrate} kbps` : ''})`
                        : `Download Highest Quality (${activeTrack.bestDownload.format}${activeTrack.bestDownload.bitrate ? ` ${activeTrack.bestDownload.bitrate} kbps` : ''})`}
                    </span>
                  </>
                )}
              </button>

              {/* All Quality Download Links (Highest quality first) */}
              <div className="divide-y divide-slate-100 border border-slate-200/90 rounded-xl overflow-hidden">
                {activeTrack.formats.map((opt) => {
                  const isDone = downloadedId === opt.id;
                  return (
                    <div
                      key={opt.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 bg-white hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                          {opt.label}
                        </p>
                        <p className="text-[11px] sm:text-xs text-slate-500 tabular-nums">
                          {opt.format}
                          <span aria-hidden="true"> · </span>
                          {opt.size}
                          {opt.isHighest && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="text-[#B36E00] font-medium">
                                {isBn ? 'সেরা কোয়ালিটি' : 'Best available'}
                              </span>
                            </>
                          )}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDownloadAudio(opt)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          isDone
                            ? 'bg-emerald-600 text-white'
                            : opt.isHighest
                            ? 'bg-slate-900 hover:bg-[#C97B00] text-white'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                        }`}
                      >
                        {isDone ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>{isBn ? 'শুরু হয়েছে' : 'Started'}</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5" />
                            <span>{isBn ? 'ডাউনলোড' : 'Download'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Album / Playlist Tracklist Selector */}
            {data.isCollection && data.tracks.length > 1 && (
              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <ListMusic className="w-4 h-4 text-[#C97B00]" />
                  <span>
                    {data.collectionTitle || (isBn ? 'ট্র্যাকলিস্ট' : 'Tracklist')}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="text-slate-500 font-normal tabular-nums">
                    {isBn ? `${data.tracks.length}টি গান` : `${data.tracks.length} tracks`}
                  </span>
                </div>

                <ul className="divide-y divide-slate-100 max-h-64 overflow-y-auto border border-slate-200/80 rounded-xl">
                  {data.tracks.map((track, idx) => {
                    const isSelected = idx === activeTrackIndex;
                    return (
                      <li key={track.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectTrack(idx)}
                          className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-amber-50/80 text-slate-900'
                              : 'bg-white hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="text-xs font-mono tabular-nums text-slate-400 w-5 shrink-0">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0">
                              <p
                                className={`text-xs sm:text-sm truncate ${
                                  isSelected ? 'font-semibold text-slate-900' : 'font-medium'
                                }`}
                              >
                                {track.title}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {track.artist}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                            {track.duration}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-Size Cover Art Lightbox */}
      <AnimatePresence>
        {isCoverZoomOpen && activeTrack?.coverPreviewUrl && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsCoverZoomOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-xs cursor-pointer"
              aria-hidden="true"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              role="dialog"
              aria-modal="true"
              aria-label={`${activeTrack.title} cover art preview`}
              className="relative z-10 max-w-lg w-full bg-white rounded-2xl overflow-hidden shadow-2xl border border-slate-200"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {activeTrack.title}
                  {activeTrack.coverWidth && activeTrack.coverHeight
                    ? ` (${activeTrack.coverWidth}×${activeTrack.coverHeight})`
                    : ''}
                </p>
                <button
                  type="button"
                  onClick={() => setIsCoverZoomOpen(false)}
                  aria-label={isBn ? 'বন্ধ করুন' : 'Close preview'}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="bg-slate-950 flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={activeTrack.coverPreviewUrl}
                  alt={`${activeTrack.title} full resolution cover art`}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[70vh] object-contain"
                />
              </div>
              {activeTrack.coverDownloadUrl && (
                <div className="p-3 bg-white border-t border-slate-100">
                  <button
                    type="button"
                    onClick={handleDownloadCover}
                    className={`w-full text-white font-semibold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 text-sm cursor-pointer ${platformConfig.buttonBg}`}
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {isBn
                        ? `ফুল রেজোলিউশন কভার ডাউনলোড (${activeTrack.coverExt})`
                        : `Download Full-Resolution Cover (${activeTrack.coverExt})`}
                    </span>
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </section>
  );
};
