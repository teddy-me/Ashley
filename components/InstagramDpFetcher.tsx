'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  Clipboard,
  X,
  Download,
  AlertCircle,
  RefreshCw,
  Check,
  User,
  BadgeCheck,
  Lock,
  Maximize2,
  ExternalLink,
} from 'lucide-react';
import { SkeletonLoader } from './SkeletonLoader';
import { getLocalizedPlatformConfig } from '@/lib/platforms-bn';
import { Locale, getLocalizedPath } from '@/lib/i18n';
import type { CmsPageContentRecord } from '@/lib/cms-types';

export interface InstagramDpResult {
  username: string;
  fullName: string;
  bio: string;
  isPrivate: boolean;
  isVerified: boolean;
  profileUrl: string;
  privacyNotice?: string;
  followerCount?: number;
  followingCount?: number;
  mediaCount?: number;
  previewUrl: string;
  downloadUrl: string;
  filename: string;
  format: string;
  width?: number;
  height?: number;
}

interface InstagramDpFetcherProps {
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

function formatCompactCount(num: number): string {
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(num);
}

function localizeDpError(raw: string, isBn: boolean, errorCode?: string): string {
  if (!isBn) return raw;
  const lower = raw.toLowerCase();
  if (errorCode === 'IG_DP_USER_NOT_FOUND' || lower.includes('not found')) {
    return 'এই ইনস্টাগ্রাম ইউজারনেমটি খুঁজে পাওয়া যায়নি। অনুগ্রহ করে বানান যাচাই করে আবার চেষ্টা করুন।';
  }
  if (errorCode === 'IG_DP_PRIVATE_ACCOUNT' || lower.includes('private')) {
    return 'এই ইনস্টাগ্রাম অ্যাকাউন্টটি প্রাইভেট এবং এর ফুল সাইজ প্রোফাইল ছবি অ্যাক্সেস করা যায়নি।';
  }
  if (errorCode === 'IG_DP_COOKIES_EXPIRED' || lower.includes('rejected the configured session cookies')) {
    return 'সেট করা ইনস্টাগ্রাম কুকিজ মেয়াদোত্তীর্ণ হয়েছে বা ভেরিফিকেশন চাইছে। অনুগ্রহ করে Admin → Downloader settings-এ নতুন কুকিজ আপডেট করুন।';
  }
  if (errorCode === 'IG_DP_LOGIN_REQUIRED' || lower.includes('session cookies')) {
    return 'প্রোফাইল তথ্য আনতে বৈধ ইনস্টাগ্রাম সেশন কুকিজ প্রয়োজন। Admin → Downloader settings থেকে Instagram cookies যোগ করে আবার চেষ্টা করুন।';
  }
  if (errorCode === 'IG_RATE_LIMITED' || lower.includes('rate') || lower.includes('too many') || lower.includes('429')) {
    return 'ইনস্টাগ্রাম সাময়িকভাবে অতিরিক্ত অনুরোধ সীমিত করেছে। অনুগ্রহ করে এক মিনিট পর আবার চেষ্টা করুন।';
  }
  if (errorCode === 'IG_DP_INVALID_INPUT' || lower.includes('valid instagram username')) {
    return 'অনুগ্রহ করে একটি সঠিক ইনস্টাগ্রাম ইউজারনেম (যেমন: @cristiano) অথবা প্রোফাইল URL দিন। পোস্ট বা রিল লিংক নয়।';
  }
  if (errorCode === 'IG_DP_NO_IMAGE' || lower.includes('default placeholder avatar')) {
    return 'ইনস্টাগ্রাম এই অ্যাকাউন্টের জন্য আসল প্রোফাইল ছবি দেয়নি (ডিফল্ট অবতার এসেছে)। অ্যাকাউন্টটিতে ছবি না থাকতে পারে অথবা কুকিজ/প্রক্সি সীমিত হয়েছে।';
  }
  if (
    errorCode === 'IG_DP_BACKEND_NOT_CONFIGURED' ||
    errorCode === 'IG_DP_BACKEND_AUTH_ERROR' ||
    errorCode === 'IG_DP_BACKEND_ROUTE_MISSING' ||
    errorCode === 'IG_DP_BACKEND_UNREACHABLE'
  ) {
    return 'ব্যাকএন্ড সার্ভারের সাথে সংযোগ বা কনফিগারেশনে সমস্যা হয়েছে। অনুগ্রহ করে VPS ব্যাকএন্ড স্ট্যাটাস ও সেটিংস যাচাই করুন।';
  }
  if (errorCode === 'IG_DP_TIMEOUT' || lower.includes('timed out')) {
    return 'প্রোফাইল পিকচার লোড হতে সময় বেশি লেগেছে। অনুগ্রহ করে আবার চেষ্টা করুন।';
  }
  return 'এই ইনস্টাগ্রাম প্রোফাইল পিকচারটি সংগ্রহ করা যায়নি। ইউজারনেম ও কুকিজ সেটিংস যাচাই করে আবার চেষ্টা করুন।';
}

export const InstagramDpFetcher: React.FC<InstagramDpFetcherProps> = ({
  locale = 'en',
  cmsContent,
  onRecordDownload,
}) => {
  const isBn = locale === 'bn';
  const baseConfig = getLocalizedPlatformConfig('instagram-dp-downloader', isBn ? 'bn' : 'en');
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
  const [result, setResult] = useState<InstagramDpResult | null>(null);
  const [imageLoadError, setImageLoadError] = useState(false);
  const [isZoomOpen, setIsZoomOpen] = useState(false);
  const [hasDownloaded, setHasDownloaded] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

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
    setState('idle');
    setResult(null);
    setErrorMessage('');
    setImageLoadError(false);
    setIsZoomOpen(false);
    setHasDownloaded(false);
  };

  const handleFetch = async (overrideInput?: string) => {
    const query = (overrideInput ?? input).trim();
    if (!query) {
      setErrorMessage(
        isBn
          ? 'অনুগ্রহ করে একটি ইনস্টাগ্রাম ইউজারনেম অথবা প্রোফাইল URL লিখুন।'
          : 'Please enter an Instagram username or profile URL.'
      );
      inputRef.current?.focus();
      return;
    }

    setErrorMessage('');
    setImageLoadError(false);
    setHasDownloaded(false);
    setIsZoomOpen(false);
    setState('loading');
    setResult(null);

    try {
      const res = await fetch('/api/instagram-dp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: query,
          locale,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        const rawErr = json?.error || 'Could not fetch this Instagram profile picture.';
        throw new Error(localizeDpError(rawErr, isBn, json?.errorCode));
      }

      setResult(json.data as InstagramDpResult);
      setState('success');
    } catch (err: unknown) {
      const rawMsg =
        err instanceof Error ? err.message : 'Failed to fetch Instagram profile picture.';
      setErrorMessage(
        isBn && !/[\u0980-\u09FF]/.test(rawMsg)
          ? localizeDpError(rawMsg, true)
          : rawMsg
      );
      setState('error');
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const label =
      result.width && result.height
        ? `DP ${result.width}x${result.height} (${result.format})`
        : `DP HD (${result.format})`;
    onRecordDownload(label);
    triggerBrowserDownload(result.downloadUrl);
    setHasDownloaded(true);
  };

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

      {/* Central Input Form & Action Button */}
      <div className="w-full max-w-2xl mx-auto space-y-3">
        <div className="relative">
          <div
            className={`relative flex items-center bg-white border border-slate-200 rounded-xl shadow-xs hover:shadow-sm focus-within:shadow-md transition-all duration-200 ${platformConfig.focusBorder}`}
          >
            <input
              ref={inputRef}
              type="text"
              inputMode="text"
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
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium text-xs transition-colors border border-slate-200/80 shadow-2xs focus:outline-none focus-visible:ring-2 cursor-pointer"
                title={isBn ? 'ক্লিপবোর্ড থেকে পেস্ট করুন' : 'Paste from clipboard'}
              >
                <Clipboard className={`w-3.5 h-3.5 ${platformConfig.iconColor}`} />
                <span className="hidden sm:inline">{isBn ? 'পেস্ট করুন' : 'Paste'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Fetch Action Button */}
        <button
          type="button"
          onClick={() => handleFetch()}
          disabled={state === 'loading'}
          className={`w-full group relative overflow-hidden text-white font-bold py-3.5 px-6 rounded-xl transition-all duration-200 flex items-center justify-center gap-2.5 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer ${platformConfig.buttonBg}`}
        >
          {state === 'loading' ? (
            <>
              <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              <span>{isBn ? 'প্রোফাইল ছবি খোঁজা হচ্ছে...' : 'Fetching HD DP...'}</span>
            </>
          ) : (
            <>
              <Download className="w-5 h-5 text-white" />
              <span>{isBn ? 'HD ডিপি দেখুন ও ডাউনলোড করুন' : 'Fetch HD DP'}</span>
            </>
          )}
        </button>

        {/* Error Feedback Message */}
        {errorMessage && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center justify-center gap-2 text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 p-3 rounded-xl text-left sm:text-center"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </motion.div>
        )}

        <p className="text-xs text-slate-500 pt-1">
          {isBn
            ? 'ইনস্টাগ্রাম রিলস, ফটো বা স্টোরি ডাউনলোড করতে চান? '
            : 'Need Reels, photos, or Stories instead? '}
          <Link
            href={getLocalizedPath('/instagram', locale)}
            className="font-semibold text-[#E1306C] hover:text-[#c9265e] underline underline-offset-4"
          >
            {isBn ? 'রিলস' : 'Reels'}
          </Link>
          {' · '}
          <Link
            href={getLocalizedPath('/instagram-photo-download', locale)}
            className="font-semibold text-[#E1306C] hover:text-[#c9265e] underline underline-offset-4"
          >
            {isBn ? 'ফটো' : 'Photos'}
          </Link>
          {' · '}
          <Link
            href={getLocalizedPath('/instagram-story-downloader', locale)}
            className="font-semibold text-[#E1306C] hover:text-[#c9265e] underline underline-offset-4"
          >
            {isBn ? 'স্টোরি' : 'Stories'}
          </Link>
        </p>
      </div>

      {/* Dynamic Results Display */}
      <AnimatePresence mode="wait">
        {state === 'loading' && <SkeletonLoader key="skeleton" locale={locale} />}

        {state === 'success' && result && (
          <motion.div
            key="dp-result"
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
                  <User className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      @{result.username}
                    </p>
                    {result.isVerified && (
                      <BadgeCheck
                        className="w-4 h-4 text-[#0095F6] shrink-0"
                        aria-label={isBn ? 'ভেরিফায়েড অ্যাকাউন্ট' : 'Verified account'}
                      />
                    )}
                    {result.isPrivate && (
                      <Lock
                        className="w-3.5 h-3.5 text-amber-600 shrink-0"
                        aria-label={isBn ? 'প্রাইভেট অ্যাকাউন্ট' : 'Private account'}
                      />
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    {result.width && result.height
                      ? `${result.width}×${result.height} • ${result.format}`
                      : `HD • ${result.format}`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200/80 transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isBn ? 'নতুন সার্চ' : 'New Search'}</span>
              </button>
            </div>

            {/* Private account informational banner */}
            {result.isPrivate && (
              <div className="flex items-start gap-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200/80 px-3 py-2.5 rounded-xl">
                <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  {isBn
                    ? 'এই অ্যাকাউন্টটি প্রাইভেট—পোস্ট ও স্টোরি গোপন থাকে, শুধুমাত্র পাবলিক প্রোফাইল পিকচারটি দেখানো হচ্ছে।'
                    : result.privacyNotice ||
                      'This account is private. Only the public profile picture is available.'}
                </span>
              </div>
            )}

            {/* Main Grid: Full-Size Preview + Profile Info & Download */}
            <div className="grid grid-cols-1 sm:grid-cols-[240px_1fr] gap-5 items-start">
              {/* HD Profile Picture Preview */}
              <div className="relative group w-full max-w-[260px] mx-auto sm:mx-0 aspect-square rounded-2xl overflow-hidden bg-slate-100 border border-slate-200">
                {imageLoadError ? (
                  <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center text-slate-500 gap-2">
                    <AlertCircle className="w-6 h-6 text-rose-500" />
                    <p className="text-xs">
                      {isBn
                        ? 'প্রিভিউ লোড করা যায়নি, নিচের বাটন থেকে সরাসরি ডাউনলোড চেষ্টা করুন।'
                        : 'Preview could not load. Use the Download button to save the file directly.'}
                    </p>
                  </div>
                ) : (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={result.previewUrl}
                      alt={`${result.fullName || result.username} Instagram profile picture`}
                      onError={() => setImageLoadError(true)}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setIsZoomOpen(true)}
                      className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900/75 hover:bg-slate-900 text-white text-xs font-medium backdrop-blur-xs transition-colors cursor-pointer"
                      aria-label={isBn ? 'ফুল সাইজে দেখুন' : 'View full size'}
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>{isBn ? 'বড় করুন' : 'Zoom'}</span>
                    </button>
                  </>
                )}
              </div>

              {/* Profile Details & Download Actions */}
              <div className="space-y-4 min-w-0">
                <div className="space-y-1.5">
                  <h2 className="text-lg font-bold text-slate-900 break-words leading-snug">
                    {result.fullName || `@${result.username}`}
                  </h2>
                  <a
                    href={result.profileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#E1306C] hover:underline"
                  >
                    <span>instagram.com/{result.username}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                {/* Stats Row (if returned by Instagram) */}
                {(result.mediaCount !== undefined ||
                  result.followerCount !== undefined ||
                  result.followingCount !== undefined) && (
                  <div className="grid grid-cols-3 gap-2">
                    {result.mediaCount !== undefined && (
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-center">
                        <p className="text-sm font-bold text-slate-900">
                          {formatCompactCount(result.mediaCount)}
                        </p>
                        <p className="text-[11px] text-slate-500">{isBn ? 'পোস্ট' : 'Posts'}</p>
                      </div>
                    )}
                    {result.followerCount !== undefined && (
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-center">
                        <p className="text-sm font-bold text-slate-900">
                          {formatCompactCount(result.followerCount)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {isBn ? 'ফলোয়ার' : 'Followers'}
                        </p>
                      </div>
                    )}
                    {result.followingCount !== undefined && (
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-center">
                        <p className="text-sm font-bold text-slate-900">
                          {formatCompactCount(result.followingCount)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {isBn ? 'ফলোয়িং' : 'Following'}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Bio */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {isBn ? 'বায়ো' : 'Bio'}
                  </p>
                  {result.bio ? (
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
                      {result.bio}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-400 italic">
                      {isBn ? 'কোনো বায়ো দেওয়া নেই।' : 'No bio provided.'}
                    </p>
                  )}
                </div>

                {/* Primary Download Button */}
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={handleDownload}
                    className={`w-full text-white font-bold py-3 px-5 rounded-xl transition-all duration-200 flex items-center justify-center gap-2 text-sm sm:text-base shadow-sm cursor-pointer ${
                      hasDownloaded
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : platformConfig.buttonBg
                    }`}
                  >
                    {hasDownloaded ? (
                      <>
                        <Check className="w-4 h-4 shrink-0" />
                        <span>
                          {isBn
                            ? `ডাউনলোড শুরু হয়েছে (${result.format})`
                            : `Download Started (${result.format})`}
                        </span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 shrink-0" />
                        <span>
                          {(() => {
                            const isHdRes = !result.width || result.width >= 640;
                            const dimsLabel =
                              result.width && result.height
                                ? `${result.width}×${result.height} `
                                : '';
                            if (isBn) {
                              return isHdRes
                                ? `ফুল HD ডিপি ডাউনলোড করুন (${dimsLabel}${result.format})`
                                : `ডিপি ডাউনলোড করুন (${dimsLabel}${result.format})`;
                            }
                            return isHdRes
                              ? `Download HD DP (${dimsLabel}${result.format})`
                              : `Download DP (${dimsLabel}${result.format})`;
                          })()}
                        </span>
                      </>
                    )}
                  </button>

                  {!imageLoadError && (
                    <button
                      type="button"
                      onClick={() => setIsZoomOpen(true)}
                      className="w-full py-2.5 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>{isBn ? 'ফুল সাইজে প্রিভিউ দেখুন' : 'View Full Size Preview'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-Size Image Lightbox Modal */}
      <AnimatePresence>
        {isZoomOpen && result && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsZoomOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-xs cursor-pointer"
              aria-hidden="true"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.18 }}
              role="dialog"
              aria-modal="true"
              aria-label={`@${result.username} full-size profile picture`}
              className="relative z-10 max-w-lg w-full bg-white rounded-2xl overflow-hidden shadow-2xl border border-slate-200"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  @{result.username}
                  {result.width && result.height ? ` (${result.width}×${result.height})` : ''}
                </p>
                <button
                  type="button"
                  onClick={() => setIsZoomOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                  aria-label={isBn ? 'বন্ধ করুন' : 'Close preview'}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="bg-slate-950 flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={result.previewUrl}
                  alt={`${result.fullName || result.username} full size Instagram DP`}
                  className="w-full max-h-[70vh] object-contain"
                />
              </div>
              <div className="p-3 bg-white border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDownload}
                  className={`w-full text-white font-bold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 text-sm cursor-pointer ${platformConfig.buttonBg}`}
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {(() => {
                      const isHdRes = !result.width || result.width >= 640;
                      const dimsLabel =
                        result.width && result.height
                          ? `${result.width}×${result.height} `
                          : '';
                      if (isBn) {
                        return isHdRes
                          ? `ফুল HD ডাউনলোড করুন (${dimsLabel}${result.format})`
                          : `ডাউনলোড করুন (${dimsLabel}${result.format})`;
                      }
                      return isHdRes
                        ? `Download Full HD DP (${dimsLabel}${result.format})`
                        : `Download DP (${dimsLabel}${result.format})`;
                    })()}
                  </span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </section>
  );
};
