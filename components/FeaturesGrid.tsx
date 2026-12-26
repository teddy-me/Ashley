'use client';

import React from 'react';
import Link from 'next/link';
import {
  Video,
  Music,
  Zap,
  ShieldCheck,
  CheckCircle2,
  Wrench,
  ArrowUpRight,
  Image as ImageIcon,
} from 'lucide-react';
import { PagePlatform } from '@/lib/platforms';
import { getLocalizedPlatformConfig } from '@/lib/platforms-bn';
import { getLocalizedSeoData } from '@/lib/seo-data';
import type { BanglaPlatformSeoConfig } from '@/lib/seo-data-bn';
import { type Locale, getLocalizedPath } from '@/lib/i18n';
import type { CmsPageContentRecord } from '@/lib/cms-types';
import { usePageVisibility } from '@/components/ActiveLanguagesProvider';
import { isSubpageVisibleInNav } from '@/lib/page-visibility';

interface FeaturesGridProps {
  platform?: PagePlatform;
  locale?: Locale;
  cmsContent?: CmsPageContentRecord;
  section?: 'all' | 'features' | 'guide' | 'troubleshooting';
}

export const FeaturesGrid: React.FC<FeaturesGridProps> = ({
  platform = 'home',
  locale = 'en',
  cmsContent,
  section = 'all',
}) => {
  const isBn = locale === 'bn';
  const pageVisibility = usePageVisibility();
  const platformConfig = getLocalizedPlatformConfig(platform, isBn ? 'bn' : 'en');
  const fallbackSeo = getLocalizedSeoData(platform, isBn ? 'bn' : 'en');
  const seoInfo = cmsContent
    ? {
        ...fallbackSeo,
        featuresSubtitle: cmsContent.featuresSubtitle || fallbackSeo.featuresSubtitle,
        features:
          cmsContent.features.length > 0 ? cmsContent.features : fallbackSeo.features,
        guideBadge: cmsContent.guideBadge || fallbackSeo.guideBadge,
        guideTitle: cmsContent.guideTitle || fallbackSeo.guideTitle,
        guideParagraphs:
          cmsContent.guideParagraphs.length > 0
            ? cmsContent.guideParagraphs
            : fallbackSeo.guideParagraphs,
        supportedFormats:
          cmsContent.supportedFormats.length > 0
            ? cmsContent.supportedFormats
            : fallbackSeo.supportedFormats,
      }
    : fallbackSeo;
  const bnSeo = isBn ? (fallbackSeo as BanglaPlatformSeoConfig) : null;
  const hasTroubleshooting = Boolean(bnSeo && bnSeo.troubleshooting?.length > 0);
  const isHome = platform === 'home';

  if (section === 'troubleshooting' && !hasTroubleshooting) {
    return null;
  }

  const isInstaAudio = platform === 'insta-audio';
  const isInstaPhoto = platform === 'instagram-photo-download';
  const isInstaStory = platform === 'instagram-story-downloader';
  const isInstaDp = platform === 'instagram-dp-downloader';
  const isAudiomack = platform === 'audiomack-downloader';
  const featureIcons = [
    isInstaAudio || isAudiomack ? Music : isInstaPhoto || isInstaDp ? ImageIcon : Video,
    Zap,
    ShieldCheck,
  ];
  const featureStyles = [
    { color: platformConfig.iconColor, bgColor: platformConfig.featureIconBg },
    { color: 'text-amber-500', bgColor: 'bg-amber-500/10' },
    { color: 'text-emerald-500', bgColor: 'bg-emerald-500/10' },
  ];

  const showFeatures = section === 'all' || section === 'features';
  const showGuide = section === 'all' || section === 'guide';
  const showTroubleshooting =
    (section === 'all' || section === 'troubleshooting') && hasTroubleshooting;

  const toolLinks = [
    {
      id: 'facebook',
      href: getLocalizedPath('/facebook', locale),
      title: isBn ? 'ফেসবুক ভিডিও ডাউনলোডার' : 'Facebook Video Downloader',
      desc: isBn
        ? 'পাবলিক FB ভিডিও, রিলস ও Watch ক্লিপ 1080p HD MP4 বা MP3 ফরম্যাটে।'
        : 'Save public FB videos, Reels & Watch clips in 1080p HD MP4 or MP3.',
      accent: 'text-[#1877F2] bg-blue-50 border-blue-100',
    },
    {
      id: 'youtube',
      href: getLocalizedPath('/youtube', locale),
      title: isBn ? 'ইউটিউব ভিডিও ডাউনলোডার' : 'YouTube Video Downloader',
      desc: isBn
        ? 'ইউটিউব ভিডিও, শর্টস ও অডিও 4K/1080p MP4 বা MP3-তে সেভ করুন।'
        : 'Download YouTube videos, Shorts & audio in 4K/1080p MP4 or MP3.',
      accent: 'text-red-600 bg-red-50 border-red-100',
    },
    {
      id: 'instagram',
      href: getLocalizedPath('/instagram', locale),
      title: isBn ? 'ইনস্টাগ্রাম রিলস ডাউনলোডার' : 'Instagram Reels Downloader',
      desc: isBn
        ? 'অরিজিনাল HD কোয়ালিটিতে ইনস্টাগ্রাম রিলস, IGTV ও ভিডিও পোস্ট।'
        : 'Save Instagram Reels, IGTV & video posts in original HD MP4.',
      accent: 'text-[#E1306C] bg-pink-50 border-pink-100',
    },
    {
      id: 'insta-audio',
      href: getLocalizedPath('/insta-audio', locale),
      title: isBn ? 'ইনস্টাগ্রাম অডিও ডাউনলোডার' : 'Instagram Audio Downloader',
      desc: isBn
        ? 'ইনস্টাগ্রাম রিলস ও পোস্ট থেকে ক্লিয়ার MP3 ও অরিজিনাল M4A অডিও।'
        : 'Extract MP3 & original M4A audio from Instagram Reels & posts.',
      accent: 'text-[#E1306C] bg-pink-50 border-pink-100',
    },
    {
      id: 'instagram-photo-download',
      href: getLocalizedPath('/instagram-photo-download', locale),
      title: isBn ? 'ইনস্টাগ্রাম ফটো ডাউনলোডার' : 'Instagram Photo Downloader',
      desc: isBn
        ? 'সিঙ্গেল ছবি ও ক্যারোসেল স্লাইড আলাদাভাবে বা এক ক্লিকে ZIP ফাইলে।'
        : 'Save single photos & multi-slide carousels individually or as ZIP.',
      accent: 'text-[#E1306C] bg-pink-50 border-pink-100',
    },
    {
      id: 'instagram-story-downloader',
      href: getLocalizedPath('/instagram-story-downloader', locale),
      title: isBn ? 'ইনস্টাগ্রাম স্টোরি ডাউনলোডার' : 'Instagram Story Downloader',
      desc: isBn
        ? 'পছন্দের কোয়ালিটি সিলেক্ট করে পাবলিক স্টোরি ও হাইলাইটস সেভ করুন।'
        : 'Pick your preferred quality to save public Stories & Highlights.',
      accent: 'text-[#E1306C] bg-pink-50 border-pink-100',
    },
    {
      id: 'instagram-dp-downloader',
      href: getLocalizedPath('/instagram-dp-downloader', locale),
      title: isBn ? 'ইনস্টাগ্রাম ডিপি ডাউনলোডার 4K' : 'Instagram DP Downloader 4K',
      desc: isBn
        ? 'ইউজারনেম বা প্রোফাইল লিংক দিয়ে ফুল সাইজ HD প্রোফাইল ছবি সেভ করুন।'
        : 'Preview full-size HD profile pictures, name & bio by username or URL.',
      accent: 'text-[#E1306C] bg-pink-50 border-pink-100',
    },
    {
      id: 'audiomack-downloader',
      href: getLocalizedPath('/audiomack-downloader', locale),
      title: isBn ? 'Audiomack MP3 ডাউনলোডার' : 'Audiomack MP3 Downloader',
      desc: isBn
        ? 'লাইভ প্লে, কভার আর্ট ও সর্বোচ্চ কোয়ালিটির MP3 ডাউনলোড করুন।'
        : 'Preview cover art, play tracks live & save highest quality MP3.',
      accent: 'text-[#B36E00] bg-amber-50 border-amber-100',
    },
    {
      id: 'tiktok',
      href: getLocalizedPath('/tiktok', locale),
      title: isBn ? 'টিকটক ভিডিও ডাউনলোডার' : 'TikTok Video Downloader',
      desc: isBn
        ? 'ওয়াটারমার্ক ছাড়াই পরিষ্কার HD ও স্ট্যান্ডার্ড টিকটক MP4।'
        : 'Clean watermark-free TikTok videos in HD & standard MP4.',
      accent: 'text-slate-900 bg-slate-100 border-slate-200',
    },
    {
      id: 'reddit',
      href: getLocalizedPath('/reddit', locale),
      title: isBn ? 'রেডিট ভিডিও ডাউনলোডার' : 'Reddit Video Downloader',
      desc: isBn
        ? 'v.redd.it ভিডিও ও অডিও মার্জ করে সাউন্ডসহ HD MP4 সেভ করুন।'
        : 'Merge v.redd.it video and audio into ready-to-play HD MP4.',
      accent: 'text-[#FF4500] bg-orange-50 border-orange-100',
    },
    {
      id: 'youtube-transcript',
      href: getLocalizedPath('/youtube-transcript', locale),
      title: isBn ? 'ইউটিউব ট্রান্সক্রিপ্ট ডাউনলোডার' : 'YouTube Transcript Downloader',
      desc: isBn
        ? 'টাইমস্ট্যাম্পসহ ক্যাপশন বের, অনুবাদ ও TXT/SRT/VTT/PDF এক্সপোর্ট।'
        : 'Extract time-synced captions, translate & export TXT, SRT, VTT, PDF.',
      accent: 'text-red-600 bg-red-50 border-red-100',
    },
  ];
  const siblingToolLinks = toolLinks.filter(
    (t) => t.id !== platform && isSubpageVisibleInNav(pageVisibility, t.id)
  );

  return (
    <section
      className={`relative z-10 w-full max-w-5xl mx-auto px-4 py-10 border-t border-slate-200/80 ${
        section === 'troubleshooting' ? 'mb-6' : 'mt-2'
      } ${section === 'all' ? 'mb-6 space-y-12' : ''}`}
    >
      {/* Title, Subtitle & Platform-Specific 3 Feature Cards */}
      {showFeatures && (
        <div>
          <div className="text-center mb-6 space-y-1.5">
            <h2 className="text-lg sm:text-xl font-semibold text-[#1E293B] tracking-tight">
              {isBn
                ? isHome
                  ? 'কেন Save Vibe ভিডিও ডাউনলোডার ব্যবহার করবেন?'
                  : `কেন Save Vibe ${platformConfig.name} ডাউনলোডার সেরা?`
                : isHome
                ? 'Why Choose Save Vibe Video Downloader'
                : `Why Choose Save Vibe ${platformConfig.name} Downloader`}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 max-w-lg mx-auto">
              {seoInfo.featuresSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {seoInfo.features.map((feature, idx) => {
              const IconComponent = featureIcons[idx] || Video;
              const style = featureStyles[idx] || featureStyles[0];
              return (
                <div
                  key={idx}
                  className="p-6 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:shadow-md transition-all duration-200 flex flex-col items-center text-center space-y-3"
                >
                  <div className={`p-3 rounded-xl ${style.bgColor} ${style.color}`}>
                    <IconComponent className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-semibold text-[#1E293B]">{feature.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{feature.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Rich Platform Guide & Supported Formats Section */}
      {showGuide && (
        <article className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <span className="inline-block text-[11px] font-semibold uppercase tracking-wider text-[#1877F2] bg-blue-50 border border-blue-100 px-2.5 py-1 rounded-md">
              {seoInfo.guideBadge}
            </span>
            <h2 className="text-xl sm:text-2xl font-semibold text-[#1E293B] tracking-tight">
              {seoInfo.guideTitle}
            </h2>
          </div>

          <div className="space-y-3.5 text-sm text-slate-600 leading-relaxed">
            {seoInfo.guideParagraphs.map((paragraph, pIdx) => (
              <p key={pIdx}>{paragraph}</p>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-3">
              {isInstaAudio
                ? isBn
                  ? 'সাপোর্টেড ইনস্টাগ্রাম লিংক ও অডিও ফরম্যাট'
                  : 'Supported Instagram Links & Audio Formats'
                : isInstaPhoto
                ? isBn
                  ? 'সাপোর্টেড ইনস্টাগ্রাম ফটো ও ZIP ফরম্যাট'
                  : 'Supported Instagram Photo & ZIP Formats'
                : isInstaStory
                ? isBn
                  ? 'সাপোর্টেড ইনস্টাগ্রাম স্টোরি ও কোয়ালিটি অপশন'
                  : 'Supported Instagram Story Links & Qualities'
                : isInstaDp
                ? isBn
                  ? 'সাপোর্টেড প্রোফাইল ইনপুট ও HD ডিপি ফরম্যাট'
                  : 'Supported Profile Inputs & HD DP Formats'
                : isBn
                ? 'সাপোর্টেড লিংক, রেজোলিউশন ও ফরম্যাট'
                : 'Supported Links, Resolutions & Formats'}
            </h3>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {seoInfo.supportedFormats.map((fmt, fIdx) => (
                <li key={fIdx} className="flex items-start gap-2 text-xs text-slate-600">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>{fmt}</span>
                </li>
              ))}
            </ul>
          </div>

          {isHome ? (
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                {isBn
                  ? 'ডেডিকেটেড প্ল্যাটফর্ম টুলসমূহ'
                  : 'Dedicated Platform Video Downloaders'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {toolLinks.map((tool) => (
                  <Link
                    key={tool.id}
                    href={tool.href}
                    className="group p-3.5 rounded-xl bg-slate-50/70 hover:bg-white border border-slate-200/80 hover:border-slate-300 shadow-2xs hover:shadow-sm transition-all flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-md border ${tool.accent}`}
                      >
                        {tool.title}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 shrink-0 transition-colors" />
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{tool.desc}</p>
                  </Link>
                ))}
              </div>
            </div>
          ) : (
            <div className="pt-4 border-t border-slate-100 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                {isBn ? 'অন্যান্য ফ্রি ডাউনলোডার টুল' : 'Explore Other Save Vibe Tools'}
              </h3>
              <div className="flex flex-wrap gap-2">
                {siblingToolLinks.map((tool) => (
                  <Link
                    key={tool.id}
                    href={tool.href}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-xs font-medium text-slate-700 hover:text-slate-900 transition-colors"
                  >
                    <span>{tool.title}</span>
                    <ArrowUpRight className="w-3 h-3 text-slate-400" />
                  </Link>
                ))}
              </div>
            </div>
          )}
        </article>
      )}

      {/* Troubleshooting Guide for Bangla Pages */}
      {showTroubleshooting && bnSeo && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6 sm:p-8 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-amber-50 text-amber-600">
              <Wrench className="w-4 h-4" />
            </div>
            <h2 className="text-lg sm:text-xl font-semibold text-[#1E293B] tracking-tight">
              {bnSeo.troubleshootingTitle}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {bnSeo.troubleshooting.map((item, tIdx) => (
              <div
                key={tIdx}
                className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/70 space-y-2"
              >
                <h3 className="text-xs sm:text-sm font-semibold text-[#1E293B] leading-snug">
                  {item.issue}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">{item.solution}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
