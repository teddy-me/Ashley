'use client';

import React, { useState, useEffect } from 'react';
import { Header } from '@/components/Header';
import { InstagramPhotoFetcher } from '@/components/InstagramPhotoFetcher';
import { PausedToolNotice } from '@/components/PausedToolNotice';
import { FeaturesGrid } from '@/components/FeaturesGrid';
import { FaqSection } from '@/components/FaqSection';
import { Footer } from '@/components/Footer';
import { PrivacyTermsModal, ModalType } from '@/components/PrivacyTermsModal';
import { getLocalizedPlatformConfig } from '@/lib/platforms-bn';
import type { Locale } from '@/lib/i18n';
import type {
  CmsLanguageRecord,
  CmsPageContentRecord,
  PageVisibilityStatus,
} from '@/lib/cms-types';

interface InstagramPhotoPageClientProps {
  locale?: Locale;
  cmsContent?: CmsPageContentRecord;
  activeLanguages?: CmsLanguageRecord[];
  siteName?: string;
  pageStatus?: PageVisibilityStatus;
}

export function InstagramPhotoPageClient({
  locale = 'en',
  cmsContent,
  activeLanguages,
  siteName = 'Save Vibe',
  pageStatus = 'active',
}: InstagramPhotoPageClientProps) {
  const [activeLegalModal, setActiveLegalModal] = useState<ModalType>(null);
  const [downloadsCount, setDownloadsCount] = useState(0);

  // Force Light Mode on <html> element to match all other pages
  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  const handleRecordDownload = (_quality: string) => {
    setDownloadsCount((prev) => prev + 1);
  };

  const platform = 'instagram-photo-download' as const;
  const platformConfig = getLocalizedPlatformConfig(platform, locale === 'bn' ? 'bn' : 'en');
  const heroTitle = cmsContent?.heroTitle || platformConfig.heroTitle;
  const heroSubtitle = cmsContent?.heroSubtitle || platformConfig.heroSubtitle;

  return (
    <div
      className={`min-h-screen flex flex-col bg-[#F8FAFC] text-[#1E293B] transition-colors duration-200 ${platformConfig.themeClass}`}
    >
      {/* Top Header */}
      <Header
        platform={platform}
        locale={locale}
        activeLanguages={activeLanguages}
        siteName={siteName}
      />

      {/* Main Content Area */}
      <main className="relative flex-1 flex flex-col justify-start items-center w-full">
        {/* Theme-colored top fade blending seamlessly into white */}
        <div aria-hidden="true" className="hero-top-fade" />

        {pageStatus === 'paused' ? (
          <PausedToolNotice
            title={heroTitle}
            subtitle={heroSubtitle}
            isBn={locale === 'bn'}
          />
        ) : (
          <InstagramPhotoFetcher
            locale={locale}
            cmsContent={cmsContent}
            onRecordDownload={handleRecordDownload}
          />
        )}

        {/* 1. How to Download (Step-by-Step Guide) */}
        <FaqSection
          platform={platform}
          locale={locale}
          cmsContent={cmsContent}
          section="howto"
        />

        {/* 2. Features (Why Choose + 3 Feature Cards) */}
        <FeaturesGrid
          platform={platform}
          locale={locale}
          cmsContent={cmsContent}
          section="features"
        />

        {/* 3. Platform Guide & Supported Formats */}
        <FeaturesGrid
          platform={platform}
          locale={locale}
          cmsContent={cmsContent}
          section="guide"
        />

        {/* 4. Frequently Asked Questions (FAQ) */}
        <FaqSection
          platform={platform}
          locale={locale}
          cmsContent={cmsContent}
          section="faq"
        />

        {/* 5. Remaining sections (Troubleshooting on Bangla pages) */}
        <FeaturesGrid
          platform={platform}
          locale={locale}
          cmsContent={cmsContent}
          section="troubleshooting"
        />
      </main>

      {/* Professional Footer */}
      <Footer
        onOpenModal={(type) => setActiveLegalModal(type)}
        totalDownloadsCount={downloadsCount}
        locale={locale}
        siteName={siteName}
      />

      {/* Interactive Contact Modal */}
      <PrivacyTermsModal
        activeModal={activeLegalModal}
        onClose={() => setActiveLegalModal(null)}
        locale={locale}
      />
    </div>
  );
}
