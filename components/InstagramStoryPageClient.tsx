'use client';

import React, { useState, useEffect } from 'react';
import { Header } from '@/components/Header';
import { InstagramStoryFetcher } from '@/components/InstagramStoryFetcher';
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

interface InstagramStoryPageClientProps {
  locale?: Locale;
  cmsContent?: CmsPageContentRecord;
  activeLanguages?: CmsLanguageRecord[];
  siteName?: string;
  pageStatus?: PageVisibilityStatus;
}

export function InstagramStoryPageClient({
  locale = 'en',
  cmsContent,
  activeLanguages,
  siteName = 'Save Vibe',
  pageStatus = 'active',
}: InstagramStoryPageClientProps) {
  const [activeLegalModal, setActiveLegalModal] = useState<ModalType>(null);
  const [downloadsCount, setDownloadsCount] = useState(0);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  const handleRecordDownload = (_quality: string) => {
    setDownloadsCount((prev) => prev + 1);
  };

  const platform = 'instagram-story-downloader' as const;
  const platformConfig = getLocalizedPlatformConfig(platform, locale === 'bn' ? 'bn' : 'en');
  const heroTitle = cmsContent?.heroTitle || platformConfig.heroTitle;
  const heroSubtitle = cmsContent?.heroSubtitle || platformConfig.heroSubtitle;

  return (
    <div
      className={`min-h-screen flex flex-col bg-[#F8FAFC] text-[#1E293B] transition-colors duration-200 ${platformConfig.themeClass}`}
    >
      <Header
        platform={platform}
        locale={locale}
        activeLanguages={activeLanguages}
        siteName={siteName}
      />

      <main className="relative flex-1 flex flex-col justify-start items-center w-full">
        <div aria-hidden="true" className="hero-top-fade" />

        {pageStatus === 'paused' ? (
          <PausedToolNotice
            title={heroTitle}
            subtitle={heroSubtitle}
            isBn={locale === 'bn'}
          />
        ) : (
          <InstagramStoryFetcher
            locale={locale}
            cmsContent={cmsContent}
            onRecordDownload={handleRecordDownload}
          />
        )}

        <FaqSection
          platform={platform}
          locale={locale}
          cmsContent={cmsContent}
          section="howto"
        />

        <FeaturesGrid
          platform={platform}
          locale={locale}
          cmsContent={cmsContent}
          section="features"
        />

        <FeaturesGrid
          platform={platform}
          locale={locale}
          cmsContent={cmsContent}
          section="guide"
        />

        <FaqSection
          platform={platform}
          locale={locale}
          cmsContent={cmsContent}
          section="faq"
        />

        <FeaturesGrid
          platform={platform}
          locale={locale}
          cmsContent={cmsContent}
          section="troubleshooting"
        />
      </main>

      <Footer
        onOpenModal={(type) => setActiveLegalModal(type)}
        totalDownloadsCount={downloadsCount}
        locale={locale}
        siteName={siteName}
      />

      <PrivacyTermsModal
        activeModal={activeLegalModal}
        onClose={() => setActiveLegalModal(null)}
        locale={locale}
      />
    </div>
  );
}
