'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import JSZip from 'jszip';
import {
  Clipboard,
  X,
  Download,
  AlertCircle,
  Archive,
  RefreshCw,
  Check,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Play,
} from 'lucide-react';
import { SkeletonLoader } from './SkeletonLoader';
import { getLocalizedPlatformConfig } from '@/lib/platforms-bn';
import { Locale, getLocalizedPath } from '@/lib/i18n';
import type { CmsPageContentRecord } from '@/lib/cms-types';

export interface InstagramPhotoSlide {
  index: number;
  id: string;
  type: 'image' | 'video';
  previewUrl: string;
  downloadUrl: string;
  width?: number;
  height?: number;
  format: string;
  filename: string;
}

export interface InstagramPhotoResult {
  id: string;
  shortcode: string;
  originalUrl: string;
  title: string;
  author: string;
  username: string;
  caption: string;
  totalSlides: number;
  zipFilename: string;
  thumbnail: string;
  slides: InstagramPhotoSlide[];
}

interface InstagramPhotoFetcherProps {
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

function localizePhotoError(raw: string, isBn: boolean): string {
  if (!isBn) return raw;
  const lower = raw.toLowerCase();
  if (lower.includes('private') || lower.includes('login')) {
    return 'এই পোস্টটি প্রাইভেট বা লগইন-সীমাবদ্ধ। শুধুমাত্র পাবলিক ইনস্টাগ্রাম পোস্টের লিংক ব্যবহার করুন।';
  }
  if (lower.includes('audio')) {
    return 'ইনস্টাগ্রাম অডিও পেজ লিংকে কোনো ছবি নেই। অনুগ্রহ করে ফটো বা ক্যারোসেল পোস্টের লিংক দিন।';
  }
  if (lower.includes('valid') && lower.includes('instagram')) {
    return 'অনুগ্রহ করে একটি সঠিক ইনস্টাগ্রাম ফটো বা ক্যারোসেল পোস্টের লিংক পেস্ট করুন।';
  }
  if (lower.includes('rate') || lower.includes('too many') || lower.includes('429')) {
    return 'অতিরিক্ত অনুরোধের কারণে সাময়িক বিলম্ব হচ্ছে। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।';
  }
  if (lower.includes('timed out') || lower.includes('timeout')) {
    return 'ছবিগুলো লোড হতে সময় বেশি লেগেছে। অনুগ্রহ করে আবার চেষ্টা করুন।';
  }
  return 'এই ইনস্টাগ্রাম পোস্ট থেকে ছবি সংগ্রহ করা যায়নি। পোস্টটি পাবলিক ও লিংকটি সঠিক কি না যাচাই করুন।';
}

export const InstagramPhotoFetcher: React.FC<InstagramPhotoFetcherProps> = ({
  locale = 'en',
  cmsContent,
  onRecordDownload,
}) => {
  const isBn = locale === 'bn';
  const baseConfig = getLocalizedPlatformConfig('instagram-photo-download', isBn ? 'bn' : 'en');
  const platformConfig = cmsContent
    ? {
        ...baseConfig,
        heroTitle: cmsContent.heroTitle || baseConfig.heroTitle,
        heroSubtitle: cmsContent.heroSubtitle || baseConfig.heroSubtitle,
        placeholder: cmsContent.placeholder || baseConfig.placeholder,
      }
    : baseConfig;

  const [url, setUrl] = useState('');
  const [state, setState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [result, setResult] = useState<InstagramPhotoResult | null>(null);

  const [zipping, setZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [zipDone, setZipDone] = useState(false);
  const [zipError, setZipError] = useState('');
  const [downloadedIds, setDownloadedIds] = useState<Record<string, boolean>>({});
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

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
    setZipError('');
    setZipDone(false);
    setZipProgress({ done: 0, total: 0 });
    setDownloadedIds({});
    setLightboxIndex(null);
  };

  const handleFetch = async (targetUrl?: string) => {
    const linkToFetch = (targetUrl ?? url).trim();

    if (!linkToFetch) {
      setErrorMessage(
        isBn
          ? 'অনুগ্রহ করে একটি সঠিক ইনস্টাগ্রাম ফটো বা ক্যারোসেল পোস্টের লিংক পেস্ট করুন।'
          : 'Please paste a valid Instagram photo or carousel post link.'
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
            ? 'এটি ইনস্টাগ্রাম লিংক নয়। অনুগ্রহ করে একটি সঠিক instagram.com পোস্টের লিংক পেস্ট করুন।'
            : 'Please paste a valid Instagram link (instagram.com/p/... or /reel/...).'
        );
        inputRef.current?.focus();
        return;
      }
    } catch {
      setErrorMessage(
        isBn
          ? 'অনুগ্রহ করে একটি সঠিক http:// বা https:// ইনস্টাগ্রাম লিংক পেস্ট করুন।'
          : 'Please enter a valid http:// or https:// Instagram URL.'
      );
      inputRef.current?.focus();
      return;
    }

    setErrorMessage('');
    setZipError('');
    setZipDone(false);
    setDownloadedIds({});
    setLightboxIndex(null);
    setState('loading');
    setResult(null);

    try {
      const res = await fetch('/api/instagram-photos', {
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
          json?.error || 'Could not load photos from this Instagram link. Please check the URL.';
        throw new Error(localizePhotoError(rawErr, isBn));
      }

      setResult(json.data as InstagramPhotoResult);
      setState('success');
    } catch (err: unknown) {
      const rawMsg =
        err instanceof Error ? err.message : 'Failed to process Instagram photo link.';
      setErrorMessage(
        isBn && !/[\u0980-\u09FF]/.test(rawMsg)
          ? localizePhotoError(rawMsg, true)
          : rawMsg
      );
      setState('error');
    }
  };

  const handleDownloadSingle = (slide: InstagramPhotoSlide) => {
    onRecordDownload(`Photo #${slide.index} (${slide.format})`);
    triggerBrowserDownload(slide.downloadUrl, slide.filename);
    setDownloadedIds((prev) => ({ ...prev, [slide.id]: true }));
  };

  const handleDownloadAllZip = async () => {
    if (!result || zipping || result.slides.length === 0) return;

    setZipping(true);
    setZipDone(false);
    setZipError('');
    setZipProgress({ done: 0, total: result.slides.length });

    try {
      const zip = new JSZip();
      let successCount = 0;

      // Download in small parallel batches for speed without overwhelming the proxy
      const batchSize = 3;
      for (let i = 0; i < result.slides.length; i += batchSize) {
        const batch = result.slides.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (slide) => {
            try {
              const res = await fetch(slide.previewUrl, { cache: 'no-store' });
              if (!res.ok) return;
              const blob = await res.blob();
              if (blob.size > 0) {
                zip.file(slide.filename, blob);
                successCount += 1;
              }
            } catch {
              // skip failed slide and continue zipping remaining slides
            } finally {
              setZipProgress((prev) => ({
                done: Math.min(prev.total, prev.done + 1),
                total: prev.total,
              }));
            }
          })
        );
      }

      if (successCount === 0) {
        throw new Error(
          isBn
            ? 'ZIP তৈরির জন্য ছবিগুলো ডাউনলোড করা যায়নি। দয়া করে আবার চেষ্টা করুন।'
            : 'Could not download slide images to build the ZIP archive. Please try again.'
        );
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const blobUrl = URL.createObjectURL(zipBlob);
      triggerBrowserDownload(blobUrl, result.zipFilename);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);

      onRecordDownload(`All Photos ZIP (${successCount} files)`);
      setZipDone(true);
    } catch (err: unknown) {
      setZipError(
        err instanceof Error
          ? err.message
          : isBn
          ? 'ZIP ফাইল তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : 'Failed to create ZIP archive. Please try again.'
      );
    } finally {
      setZipping(false);
    }
  };

  const activeLightboxSlide =
    result && lightboxIndex !== null ? result.slides[lightboxIndex] || null : null;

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

      {/* Central Input Form & Download Action */}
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

        {/* Action Button */}
        <button
          type="button"
          onClick={() => handleFetch()}
          disabled={state === 'loading'}
          className={`w-full group relative overflow-hidden text-white font-bold py-3.5 px-6 rounded-xl transition-all duration-200 flex items-center justify-center gap-2.5 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-75 disabled:cursor-not-allowed ${platformConfig.buttonBg}`}
        >
          {state === 'loading' ? (
            <>
              <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              <span>{isBn ? 'ছবিগুলো লোড হচ্ছে...' : 'Fetching Photos...'}</span>
            </>
          ) : (
            <>
              <Download className="w-5 h-5 text-white" />
              <span>{isBn ? 'ডাউনলোড করুন' : 'Download'}</span>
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
          {isBn ? 'ইনস্টাগ্রাম রিলস বা ভিডিও ডাউনলোড করতে চান? ' : 'Need Instagram Reels or videos instead? '}
          <Link
            href={getLocalizedPath('/instagram', locale)}
            className="font-semibold text-[#E1306C] hover:text-[#c9265e] underline underline-offset-4"
          >
            {isBn ? 'ইনস্টাগ্রাম ভিডিও ডাউনলোডার খুলুন' : 'Open Instagram Video Downloader'}
          </Link>
        </p>
      </div>

      {/* Dynamic Results Display */}
      <AnimatePresence mode="wait">
        {state === 'loading' && <SkeletonLoader key="skeleton" locale={locale} />}

        {state === 'success' && result && (
          <motion.div
            key="photo-result"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-2xl mx-auto mt-6 p-4 sm:p-6 rounded-2xl bg-white border border-[#E2E8F0] shadow-xs text-slate-900 text-left"
          >
            {/* Top Header Row */}
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-pink-50 text-[#E1306C] shrink-0">
                  <ImageIcon className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 truncate">{result.author}</p>
                  <p className="text-[11px] text-slate-500">
                    {isBn
                      ? `মোট ${result.totalSlides}টি স্লাইড পাওয়া গেছে`
                      : `${result.totalSlides} ${result.totalSlides === 1 ? 'slide' : 'slides'} found`}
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

            {/* FIRST OPTION: Download All (N File ZIP) */}
            <div className="mb-5 space-y-2">
              <button
                type="button"
                onClick={handleDownloadAllZip}
                disabled={zipping}
                className={`w-full relative overflow-hidden text-white font-bold py-3.5 px-5 rounded-xl transition-all duration-200 flex items-center justify-center gap-2.5 text-sm sm:text-base shadow-sm cursor-pointer disabled:opacity-80 disabled:cursor-not-allowed ${platformConfig.buttonBg}`}
              >
                {zipping ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                    <span>
                      {isBn
                        ? `ZIP তৈরি হচ্ছে (${zipProgress.done}/${zipProgress.total})...`
                        : `Creating ZIP (${zipProgress.done}/${zipProgress.total})...`}
                    </span>
                  </>
                ) : zipDone ? (
                  <>
                    <Check className="w-5 h-5 shrink-0" />
                    <span>{`Download All (${result.totalSlides} File ZIP)`}</span>
                  </>
                ) : (
                  <>
                    <Archive className="w-5 h-5 shrink-0" />
                    <span>{`Download All (${result.totalSlides} File ZIP)`}</span>
                  </>
                )}
              </button>

              {zipError && (
                <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{zipError}</span>
                </div>
              )}

              {zipDone && !zipError && (
                <p className="text-[11px] text-emerald-600 font-medium text-center">
                  {isBn
                    ? `${result.totalSlides}টি ছবি একটি ZIP ফাইলে সফলভাবে ডাউনলোড শুরু হয়েছে।`
                    : `ZIP archive with ${result.totalSlides} ${result.totalSlides === 1 ? 'file' : 'files'} is ready and downloading.`}
                </p>
              )}
            </div>

            {/* Optional Post Caption */}
            {result.caption && (
              <p className="text-xs text-slate-600 leading-relaxed mb-4 line-clamp-2 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
                {result.caption}
              </p>
            )}

            {/* SLIDE PICTURES GRID: 2 pictures per row, each with a small Download button below */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              {result.slides.map((slide, idx) => {
                const isSaved = Boolean(downloadedIds[slide.id]);
                return (
                  <div
                    key={slide.id}
                    className="flex flex-col rounded-xl border border-slate-200/90 bg-slate-50/40 overflow-hidden shadow-2xs hover:shadow-sm transition-shadow"
                  >
                    {/* Thumbnail Image */}
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      className="relative aspect-[4/5] w-full bg-slate-100 overflow-hidden group cursor-pointer focus:outline-none"
                      aria-label={isBn ? `স্লাইড ${slide.index} বড় করে দেখুন` : `Preview slide ${slide.index}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={slide.previewUrl}
                        alt={`Instagram slide ${slide.index} by ${result.author}`}
                        loading={idx < 4 ? 'eager' : 'lazy'}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/65 text-white text-[11px] font-semibold backdrop-blur-xs">
                        {slide.index}/{result.totalSlides}
                      </span>
                      {slide.type === 'video' && (
                        <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-semibold backdrop-blur-xs">
                          <Play className="w-2.5 h-2.5 fill-white" />
                          <span>{isBn ? 'কভার' : 'Cover'}</span>
                        </span>
                      )}
                    </button>

                    {/* Small Download Button directly beneath each photo */}
                    <div className="p-2 bg-white border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => handleDownloadSingle(slide)}
                        className={`w-full py-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          isSaved
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                            : 'bg-[#E1306C] hover:bg-[#c9265e] active:bg-[#b52054] text-white'
                        }`}
                      >
                        {isSaved ? (
                          <>
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>{isBn ? 'সেভ হয়েছে' : 'Saved'}</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5 shrink-0" />
                            <span>{isBn ? 'ডাউনলোড' : 'Download'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Lightbox Image Preview Modal */}
      <AnimatePresence>
        {activeLightboxSlide && result && lightboxIndex !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setLightboxIndex(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-xs cursor-pointer"
              aria-hidden="true"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              className="relative z-10 max-w-2xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
                <span className="text-xs font-semibold text-slate-800">
                  {isBn
                    ? `ছবি ${activeLightboxSlide.index} / ${result.totalSlides}`
                    : `Slide ${activeLightboxSlide.index} of ${result.totalSlides}`}
                </span>
                <button
                  type="button"
                  onClick={() => setLightboxIndex(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                  aria-label={isBn ? 'বন্ধ করুন' : 'Close preview'}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="relative bg-slate-950 flex items-center justify-center max-h-[70vh]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={activeLightboxSlide.previewUrl}
                  alt={`Slide ${activeLightboxSlide.index}`}
                  className="max-h-[70vh] w-auto object-contain"
                />

                {result.slides.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxIndex(
                          (lightboxIndex - 1 + result.slides.length) % result.slides.length
                        )
                      }
                      className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white cursor-pointer"
                      aria-label={isBn ? 'আগের ছবি' : 'Previous slide'}
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLightboxIndex((lightboxIndex + 1) % result.slides.length)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white cursor-pointer"
                      aria-label={isBn ? 'পরের ছবি' : 'Next slide'}
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}
              </div>

              <div className="p-3 bg-white border-t border-slate-200 flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-500 truncate">
                  {activeLightboxSlide.format}
                  {activeLightboxSlide.width && activeLightboxSlide.height
                    ? ` • ${activeLightboxSlide.width}×${activeLightboxSlide.height}`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={() => handleDownloadSingle(activeLightboxSlide)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E1306C] hover:bg-[#c9265e] text-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isBn ? 'ডাউনলোড করুন' : 'Download'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </section>
  );
};
