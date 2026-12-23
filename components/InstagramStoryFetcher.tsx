'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  Clipboard,
  X,
  Download,
  AlertCircle,
  RefreshCw,
  Check,
  Film,
  Image as ImageIcon,
  Music,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react';
import { SkeletonLoader } from './SkeletonLoader';
import { extractAudioInBrowser } from '@/lib/client-ffmpeg';
import { getLocalizedPlatformConfig } from '@/lib/platforms-bn';
import { Locale, getLocalizedPath } from '@/lib/i18n';
import type { CmsPageContentRecord } from '@/lib/cms-types';

export interface StoryQualityOption {
  id: string;
  label: string;
  sublabel: string;
  qualityKey: string;
  kind: 'video' | 'image' | 'audio';
  format: string;
  width?: number;
  height?: number;
  fileSize?: string;
  downloadUrl: string;
  previewUrl: string;
  filename: string;
  isDefault?: boolean;
  requiresMp3Extract?: boolean;
  sourceVideoUrl?: string;
}

export interface InstagramStoryItem {
  id: string;
  index: number;
  type: 'video' | 'image';
  username: string;
  caption: string;
  takenAt?: number;
  duration?: number;
  thumbnailUrl: string;
  previewUrl: string;
  qualities: StoryQualityOption[];
}

export interface InstagramStoryResult {
  id: string;
  originalUrl: string;
  author: string;
  username: string;
  totalStories: number;
  stories: InstagramStoryItem[];
}

type PreferredQuality = 'auto' | '1080p' | '720p' | 'sd';

interface InstagramStoryFetcherProps {
  locale?: Locale;
  cmsContent?: CmsPageContentRecord;
  onRecordDownload: (quality: string) => void;
}

function triggerBrowserDownload(href: string, filename: string): void {
  const isBlobUrl = href.startsWith('blob:');
  const a = document.createElement('a');
  a.href = href;
  if (isBlobUrl) {
    a.setAttribute('download', filename);
  }
  a.rel = 'noopener noreferrer';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 1500);
}

function pickInitialQualityId(
  options: StoryQualityOption[],
  preferred: PreferredQuality
): string {
  if (options.length === 0) return '';
  if (preferred === '1080p') {
    const match = options.find((o) => o.qualityKey === '1080p' || o.qualityKey === 'original');
    if (match) return match.id;
  } else if (preferred === '720p') {
    const match = options.find((o) => o.qualityKey === '720p' || o.qualityKey === 'hd');
    if (match) return match.id;
  } else if (preferred === 'sd') {
    const sdOptions = options.filter((o) => o.kind !== 'audio');
    const match =
      sdOptions.find((o) => ['540p', '480p', '360p', 'sd', 'medium', 'compact'].includes(o.qualityKey)) ||
      sdOptions[sdOptions.length - 1];
    if (match) return match.id;
  }
  return options.find((o) => o.isDefault)?.id || options[0].id;
}

function localizeStoryError(raw: string, isBn: boolean): string {
  if (!isBn) return raw;
  const lower = raw.toLowerCase();
  if (lower.includes('private') || lower.includes('login')) {
    return 'এই স্টোরিটি প্রাইভেট বা লগইন-সীমাবদ্ধ। শুধুমাত্র পাবলিক ইনস্টাগ্রাম স্টোরির লিংক ব্যবহার করুন।';
  }
  if (lower.includes('expired')) {
    return 'এই স্টোরিটির মেয়াদ শেষ হয়ে গেছে। স্টোরিটি হাইলাইটে থাকলে হাইলাইট লিংক পেস্ট করুন।';
  }
  if (lower.includes('valid') || lower.includes('recognize')) {
    return 'অনুগ্রহ করে একটি সঠিক ইনস্টাগ্রাম স্টোরি বা হাইলাইট লিংক পেস্ট করুন (instagram.com/stories/...)।';
  }
  if (lower.includes('rate') || lower.includes('too many') || lower.includes('429')) {
    return 'অতিরিক্ত অনুরোধের কারণে সাময়িক বিলম্ব হচ্ছে। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।';
  }
  if (lower.includes('timed out') || lower.includes('timeout')) {
    return 'স্টোরি লোড হতে সময় বেশি লেগেছে। অনুগ্রহ করে আবার চেষ্টা করুন।';
  }
  return 'এই ইনস্টাগ্রাম স্টোরিটি সংগ্রহ করা যায়নি। অ্যাকাউন্টটি পাবলিক এবং লিংকটি সঠিক ও সক্রিয় কি না যাচাই করুন।';
}

export const InstagramStoryFetcher: React.FC<InstagramStoryFetcherProps> = ({
  locale = 'en',
  cmsContent,
  onRecordDownload,
}) => {
  const isBn = locale === 'bn';
  const baseConfig = getLocalizedPlatformConfig('instagram-story-downloader', isBn ? 'bn' : 'en');
  const platformConfig = cmsContent
    ? {
        ...baseConfig,
        heroTitle: cmsContent.heroTitle || baseConfig.heroTitle,
        heroSubtitle: cmsContent.heroSubtitle || baseConfig.heroSubtitle,
        placeholder: cmsContent.placeholder || baseConfig.placeholder,
      }
    : baseConfig;

  const [url, setUrl] = useState('');
  const [preferredQuality, setPreferredQuality] = useState<PreferredQuality>('auto');
  const [state, setState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [result, setResult] = useState<InstagramStoryResult | null>(null);
  const [activeStoryIndex, setActiveStoryIndex] = useState(0);
  const [selectedQualityId, setSelectedQualityId] = useState('');

  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const [savedQualityIds, setSavedQualityIds] = useState<Record<string, boolean>>({});

  const inputRef = useRef<HTMLInputElement>(null);
  const blobUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const activeStory = result ? result.stories[activeStoryIndex] || result.stories[0] : null;

  // Enhance video stories with an optional browser-extracted MP3 audio option
  const activeQualityOptions: StoryQualityOption[] = useMemo(() => {
    if (!activeStory) return [];
    const baseOptions = activeStory.qualities || [];
    if (activeStory.type !== 'video') return baseOptions;

    const primaryVideo = baseOptions.find((q) => q.kind === 'video');
    if (!primaryVideo) return baseOptions;

    const hasAudio = baseOptions.some((q) => q.kind === 'audio');
    if (hasAudio) return baseOptions;

    const baseName = primaryVideo.filename.replace(/\.[^.]+$/, '');
    return [
      ...baseOptions,
      {
        id: `mp3_${activeStory.id}`,
        label: isBn ? 'MP3 অডিও (স্টোরি সাউন্ড)' : 'MP3 Audio (Story Sound)',
        sublabel: isBn ? 'MP3 • 192 kbps অডিও এক্সট্রাক্ট' : 'MP3 • 192 kbps Audio Extract',
        qualityKey: 'mp3',
        kind: 'audio',
        format: 'MP3',
        downloadUrl: primaryVideo.previewUrl,
        previewUrl: primaryVideo.previewUrl,
        filename: `${baseName}_audio.mp3`,
        requiresMp3Extract: true,
        sourceVideoUrl: primaryVideo.previewUrl,
      },
    ];
  }, [activeStory, isBn]);

  const selectedOption =
    activeQualityOptions.find((o) => o.id === selectedQualityId) || activeQualityOptions[0] || null;

  const isUrlRecognized = useMemo(() => {
    const trimmed = url.trim();
    if (!trimmed) return false;
    const match = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
    if (!match) return false;
    try {
      const host = new URL(match[0]).hostname.toLowerCase();
      return (
        host === 'instagram.com' ||
        host.endsWith('.instagram.com') ||
        host === 'instagr.am' ||
        host.endsWith('.instagr.am')
      );
    } catch {
      return false;
    }
  }, [url]);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        setErrorMessage('');
      }
    } catch {
      inputRef.current?.focus();
    }
  };

  const handleClear = () => {
    setUrl('');
    setErrorMessage('');
    inputRef.current?.focus();
  };

  const handleReset = () => {
    setState('idle');
    setResult(null);
    setErrorMessage('');
    setDownloadError('');
    setDownloadProgress(null);
    setActiveStoryIndex(0);
    setSelectedQualityId('');
    setSavedQualityIds({});
  };

  const handleSelectStory = (idx: number) => {
    if (!result) return;
    const nextStory = result.stories[idx];
    if (!nextStory) return;
    setActiveStoryIndex(idx);
    setDownloadError('');
    setDownloadProgress(null);
    setSelectedQualityId(pickInitialQualityId(nextStory.qualities, preferredQuality));
  };

  const handleFetch = async (targetUrl?: string) => {
    const linkToFetch = (targetUrl ?? url).trim();

    if (!linkToFetch) {
      setErrorMessage(
        isBn
          ? 'অনুগ্রহ করে একটি সঠিক ইনস্টাগ্রাম স্টোরি বা হাইলাইট লিংক পেস্ট করুন।'
          : 'Please paste a valid Instagram Story or Highlight link.'
      );
      inputRef.current?.focus();
      return;
    }

    const match = linkToFetch.match(/https?:\/\/[^\s"'<>]+/i);
    const candidate = match ? match[0] : linkToFetch;
    try {
      const parsed = new URL(candidate);
      const host = parsed.hostname.toLowerCase();
      const isIgHost =
        host === 'instagram.com' ||
        host.endsWith('.instagram.com') ||
        host === 'instagr.am' ||
        host.endsWith('.instagr.am');
      if (!isIgHost) {
        setErrorMessage(
          isBn
            ? 'এটি ইনস্টাগ্রাম লিংক নয়। অনুগ্রহ করে একটি সঠিক instagram.com/stories/... লিংক পেস্ট করুন।'
            : 'Please paste a valid Instagram link (instagram.com/stories/... or Highlight URL).'
        );
        inputRef.current?.focus();
        return;
      }
    } catch {
      setErrorMessage(
        isBn
          ? 'অনুগ্রহ করে একটি সঠিক http:// বা https:// ইনস্টাগ্রাম স্টোরি লিংক পেস্ট করুন।'
          : 'Please enter a valid http:// or https:// Instagram Story URL.'
      );
      inputRef.current?.focus();
      return;
    }

    setErrorMessage('');
    setDownloadError('');
    setDownloadProgress(null);
    setSavedQualityIds({});
    setState('loading');
    setResult(null);

    try {
      const res = await fetch('/api/instagram-stories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: linkToFetch,
          locale,
        }),
      });

      const json = await res.json();

      if (!res.ok || !json.success || !json.data) {
        const rawErr =
          json?.error ||
          'Could not load this Instagram Story. Please verify the link is public and active.';
        throw new Error(localizeStoryError(rawErr, isBn));
      }

      const data = json.data as InstagramStoryResult;
      setResult(data);
      setActiveStoryIndex(0);
      const firstStory = data.stories[0];
      setSelectedQualityId(
        firstStory ? pickInitialQualityId(firstStory.qualities, preferredQuality) : ''
      );
      setState('success');
    } catch (err: unknown) {
      const rawMsg =
        err instanceof Error ? err.message : 'Failed to process Instagram Story link.';
      setErrorMessage(
        isBn && !/[\u0980-\u09FF]/.test(rawMsg)
          ? localizeStoryError(rawMsg, true)
          : rawMsg
      );
      setState('error');
    }
  };

  const handleDownloadSelected = async () => {
    if (!selectedOption || !activeStory || isDownloading) return;

    setDownloadError('');
    setDownloadProgress(null);

    const savedKey = `${activeStory.id}:${selectedOption.id}`;

    if (selectedOption.requiresMp3Extract && selectedOption.sourceVideoUrl) {
      setIsDownloading(true);
      setDownloadProgress(8);
      try {
        const { blob, ext } = await extractAudioInBrowser({
          mediaUrl: selectedOption.sourceVideoUrl,
          mediaProxyUrl: selectedOption.sourceVideoUrl,
          filename: selectedOption.filename,
          targetFormat: 'mp3',
          inputExt: 'mp4',
          onProgress: (p) => {
            setDownloadProgress(Math.min(99, Math.max(8, Math.round(p.percent))));
          },
        });
        const finalName = selectedOption.filename.replace(/\.[^.]+$/, `.${ext}`);
        const blobUrl = URL.createObjectURL(blob);
        blobUrlsRef.current.push(blobUrl);
        triggerBrowserDownload(blobUrl, finalName);
        setSavedQualityIds((prev) => ({ ...prev, [savedKey]: true }));
        onRecordDownload(`Story MP3 Audio`);
      } catch (err: unknown) {
        setDownloadError(
          err instanceof Error
            ? err.message
            : isBn
            ? 'MP3 অডিও তৈরি করা যায়নি। অনুগ্রহ করে MP4 কোয়ালিটি নির্বাচন করে ডাউনলোড করুন।'
            : 'Could not extract MP3 audio from this story. Please try downloading an MP4 quality instead.'
        );
      } finally {
        setIsDownloading(false);
        setDownloadProgress(null);
      }
      return;
    }

    onRecordDownload(`Story ${selectedOption.label} (${selectedOption.format})`);
    triggerBrowserDownload(selectedOption.downloadUrl, selectedOption.filename);
    setSavedQualityIds((prev) => ({ ...prev, [savedKey]: true }));
  };

  const isSelectedSaved =
    Boolean(activeStory && selectedOption && savedQualityIds[`${activeStory.id}:${selectedOption.id}`]);

  const qualityPrefs: Array<{ id: PreferredQuality; label: string }> = [
    { id: 'auto', label: isBn ? 'বেস্ট HD' : 'Best HD' },
    { id: '1080p', label: '1080p' },
    { id: '720p', label: '720p' },
    { id: 'sd', label: isBn ? 'SD / সেভার' : 'SD Saver' },
  ];

  return (
    <section className="relative z-10 w-full max-w-3xl mx-auto text-center pt-10 sm:pt-12 md:pt-14 pb-8 sm:pb-10 px-4">
      {/* Hero Header Section */}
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

      {/* Central Input Form, Quality Preference & Download Action */}
      <div className="w-full max-w-2xl mx-auto space-y-3">
        <div className="relative">
          <div
            className={`relative flex items-center bg-white border border-slate-200 rounded-xl shadow-xs hover:shadow-sm focus-within:shadow-md transition-all duration-200 ${platformConfig.focusBorder}`}
          >
            <input
              ref={inputRef}
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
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
              {url && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                  aria-label={isBn ? 'লিংক মুছে ফেলুন' : 'Clear input'}
                  title={isBn ? 'মুছে ফেলুন' : 'Clear text'}
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={handlePaste}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium text-xs transition-colors border border-slate-200/80 shadow-2xs focus:outline-none focus-visible:ring-2"
                title={isBn ? 'ক্লিপবোর্ড থেকে পেস্ট করুন' : 'Paste link from clipboard'}
              >
                <Clipboard className={`w-3.5 h-3.5 ${platformConfig.iconColor}`} />
                <span className="hidden sm:inline">{isBn ? 'পেস্ট করুন' : 'Paste'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Preferred Download Quality Selector right below the link input */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-white border transition-colors ${
            isUrlRecognized ? 'border-pink-200 bg-pink-50/30' : 'border-slate-200/90'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#E1306C]" />
            <span>{isBn ? 'ডাউনলোড কোয়ালিটি:' : 'Download Quality:'}</span>
          </span>
          <div className="flex items-center gap-1.5" role="radiogroup" aria-label={isBn ? 'পছন্দের কোয়ালিটি' : 'Preferred quality'}>
            {qualityPrefs.map((pref) => {
              const active = preferredQuality === pref.id;
              return (
                <button
                  key={pref.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setPreferredQuality(pref.id);
                    if (activeStory) {
                      setSelectedQualityId(
                        pickInitialQualityId(activeQualityOptions, pref.id)
                      );
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#E1306C] text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  {pref.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Action Button */}
        <button
          type="button"
          onClick={() => handleFetch()}
          disabled={state === 'loading'}
          className={`w-full group relative overflow-hidden text-white font-bold py-3.5 px-6 rounded-xl transition-all duration-200 flex items-center justify-center gap-2.5 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer ${platformConfig.buttonBg}`}
        >
          {state === 'loading' ? (
            <>
              <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              <span>{isBn ? 'স্টোরি লোড হচ্ছে...' : 'Fetching Story...'}</span>
            </>
          ) : (
            <>
              <Download className="w-5 h-5 text-white" />
              <span>{isBn ? 'স্টোরি লোড করুন' : 'Load Story'}</span>
            </>
          )}
        </button>

        {/* Error Feedback Message */}
        {errorMessage && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center justify-center gap-2 text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 p-3 rounded-xl"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </motion.div>
        )}

        <p className="text-xs text-slate-500 pt-1">
          {isBn ? 'ইনস্টাগ্রাম রিলস বা ছবি ডাউনলোড করতে চান? ' : 'Need Instagram Reels or photos instead? '}
          <Link
            href={getLocalizedPath('/instagram', locale)}
            className="font-semibold text-[#E1306C] hover:text-[#c9265e] underline underline-offset-4"
          >
            {isBn ? 'ইনস্টাগ্রাম ভিডিও ডাউনলোডার' : 'Instagram Video Downloader'}
          </Link>
          {' · '}
          <Link
            href={getLocalizedPath('/instagram-photo-download', locale)}
            className="font-semibold text-[#E1306C] hover:text-[#c9265e] underline underline-offset-4"
          >
            {isBn ? 'ফটো ডাউনলোডার' : 'Photo Downloader'}
          </Link>
        </p>
      </div>

      {/* Dynamic Results Display */}
      <AnimatePresence mode="wait">
        {state === 'loading' && <SkeletonLoader key="skeleton" locale={locale} />}

        {state === 'success' && result && activeStory && (
          <motion.div
            key="story-result"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-2xl mx-auto mt-6 p-4 sm:p-6 rounded-2xl bg-white border border-[#E2E8F0] shadow-xs text-slate-900 text-left space-y-5"
          >
            {/* Header Row */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-pink-50 text-[#E1306C] shrink-0">
                  {activeStory.type === 'video' ? (
                    <Film className="w-4 h-4" />
                  ) : (
                    <ImageIcon className="w-4 h-4" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{result.author}</p>
                  <p className="text-xs text-slate-500">
                    {activeStory.type === 'video'
                      ? isBn
                        ? 'ভিডিও স্টোরি'
                        : 'Video Story'
                      : isBn
                      ? 'ফটো স্টোরি'
                      : 'Photo Story'}
                    {result.totalStories > 1
                      ? ` • ${activeStoryIndex + 1}/${result.totalStories}`
                      : ''}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200/80 transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isBn ? 'নতুন লিংক' : 'New Link'}</span>
              </button>
            </div>

            {/* Multiple Story / Highlight Selector Strip */}
            {result.stories.length > 1 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-600">
                  {isBn
                    ? `মোট ${result.totalStories}টি স্টোরি পাওয়া গেছে — যেকোনোটি নির্বাচন করুন`
                    : `${result.totalStories} stories found — pick one to download`}
                </p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {result.stories.map((story, idx) => {
                    const isActive = idx === activeStoryIndex;
                    return (
                      <button
                        key={story.id}
                        type="button"
                        onClick={() => handleSelectStory(idx)}
                        className={`relative w-14 h-20 rounded-lg overflow-hidden shrink-0 border-2 transition-all cursor-pointer ${
                          isActive
                            ? 'border-[#E1306C] ring-2 ring-pink-200'
                            : 'border-slate-200 opacity-75 hover:opacity-100'
                        }`}
                        aria-label={isBn ? `স্টোরি ${idx + 1}` : `Story ${idx + 1}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={story.thumbnailUrl}
                          alt={`Story ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/70 text-white text-[10px] font-semibold">
                          {idx + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Preview + Quality Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-5 items-start">
              {/* Story Preview */}
              <div className="w-full max-w-[240px] mx-auto sm:mx-0 rounded-xl overflow-hidden bg-slate-950 border border-slate-200 aspect-[9/16] relative">
                {activeStory.type === 'video' ? (
                  <video
                    key={activeStory.id}
                    src={activeStory.previewUrl}
                    poster={activeStory.thumbnailUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={activeStory.thumbnailUrl}
                    alt={`Instagram story by ${result.author}`}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>

              {/* Quality Selection List + Download Button */}
              <div className="space-y-3.5 min-w-0">
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-slate-900">
                    {isBn ? 'ডাউনলোড কোয়ালিটি নির্বাচন করুন' : 'Select Download Quality'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {isBn
                      ? 'নিচে উপলব্ধ ফরম্যাট ও রেজোলিউশন থেকে আপনার পছন্দেরটি সিলেক্ট করে ডাউনলোড করুন।'
                      : 'Choose from the available formats and resolutions below, then tap Download.'}
                  </p>
                </div>

                {activeStory.caption && (
                  <p className="text-xs text-slate-600 line-clamp-2 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
                    {activeStory.caption}
                  </p>
                )}

                <div
                  className="space-y-2"
                  role="radiogroup"
                  aria-label={isBn ? 'ডাউনলোড কোয়ালিটি তালিকা' : 'Available download qualities'}
                >
                  {activeQualityOptions.map((opt) => {
                    const isSelected = selectedOption?.id === opt.id;
                    const Icon =
                      opt.kind === 'video'
                        ? Film
                        : opt.kind === 'audio'
                        ? Music
                        : ImageIcon;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => {
                          setSelectedQualityId(opt.id);
                          setDownloadError('');
                        }}
                        className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[#E1306C] bg-pink-50/50 ring-1 ring-[#E1306C]/30'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`inline-flex items-center justify-center w-8 h-8 rounded-lg shrink-0 ${
                              isSelected
                                ? 'bg-[#E1306C] text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                              {opt.label}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">{opt.sublabel}</p>
                          </div>
                        </div>

                        <span
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'border-[#E1306C] bg-[#E1306C] text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Progress Bar for MP3 extraction */}
                {isDownloading && downloadProgress !== null && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                      <span>{isBn ? 'MP3 অডিও তৈরি হচ্ছে...' : 'Converting to MP3...'}</span>
                      <span>{downloadProgress}%</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#833AB4] via-[#FD1D1D] to-[#F77737] transition-all duration-200"
                        style={{ width: `${downloadProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {downloadError && (
                  <div className="flex items-center gap-2 text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{downloadError}</span>
                  </div>
                )}

                {/* Primary Download Button for Selected Quality */}
                <button
                  type="button"
                  onClick={handleDownloadSelected}
                  disabled={!selectedOption || isDownloading}
                  className={`w-full text-white font-bold py-3 px-5 rounded-xl transition-all duration-200 flex items-center justify-center gap-2 text-sm sm:text-base shadow-sm cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed ${
                    isSelectedSaved
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : platformConfig.buttonBg
                  }`}
                >
                  {isDownloading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>{isBn ? 'প্রস্তুত হচ্ছে...' : 'Preparing...'}</span>
                    </>
                  ) : isSelectedSaved ? (
                    <>
                      <Check className="w-4 h-4 shrink-0" />
                      <span>
                        {isBn
                          ? `ডাউনলোড শুরু হয়েছে (${selectedOption?.format})`
                          : `Downloaded (${selectedOption?.label})`}
                      </span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4 shrink-0" />
                      <span>
                        {isBn
                          ? `ডাউনলোড করুন${selectedOption ? ` (${selectedOption.format})` : ''}`
                          : `Download ${selectedOption?.label || 'Story'}`}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
