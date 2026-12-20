'use client';

import React from 'react';
import {
  Video,
  Zap,
  ShieldCheck,
  CheckCircle2,
  Wrench,
} from 'lucide-react';
import { PagePlatform } from '@/lib/platforms';
import { getLocalizedPlatformConfig } from '@/lib/platforms-bn';
import { getLocalizedSeoData } from '@/lib/seo-data';
import type { BanglaPlatformSeoConfig } from '@/lib/seo-data-bn';
import type { Locale } from '@/lib/i18n';
import type { CmsPageContentRecord } from '@/lib/cms-types';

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

  const featureIcons = [Video, Zap, ShieldCheck];
  const featureStyles = [
    { color: platformConfig.iconColor, bgColor: platformConfig.featureIconBg },
    { color: 'text-amber-500', bgColor: 'bg-amber-500/10' },
    { color: 'text-emerald-500', bgColor: 'bg-emerald-500/10' },
  ];

  const showFeatures = section === 'all' || section === 'features';
  const showGuide = section === 'all' || section === 'guide';
  const showTroubleshooting =
    (section === 'all' || section === 'troubleshooting') && hasTroubleshooting;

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
              {isBn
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
