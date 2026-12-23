'use client';

import React, { useState, useEffect } from 'react';
import { Header } from '@/components/Header';
import { InstagramDpFetcher } from '@/components/InstagramDpFetcher';
import { FeaturesGrid } from '@/components/FeaturesGrid';
import { FaqSection } from '@/components/FaqSection';
import { Footer } from '@/components/Footer';
import { PrivacyTermsModal, ModalType } from '@/components/PrivacyTermsModal';
import { getPlatformConfig } from '@/lib/platforms';
import type { Locale } from '@/lib/i18n';
import type { CmsLanguageRecord, CmsPageContentRecord } from '@/lib/cms-types';

interface InstagramDpPageClientProps {
  locale?: Locale;
  cmsContent?: CmsPageContentRecord;
  activeLanguages?: CmsLanguageRecord[];
  siteName?: string;
}

export function InstagramDpPageClient({
  locale = 'en',
  cmsContent,
  activeLanguages,
  siteName = 'Save Vibe',
}: InstagramDpPageClientProps) {
  const [activeLegalModal, setActiveLegalModal] = useState<ModalType>(null);
  const [downloadsCount, setDownloadsCount] = useState(0);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  const handleRecordDownload = (_quality: string) => {
    setDownloadsCount((prev) => prev + 1);
  };

  const platform = 'instagram-dp-downloader' as const;
  const platformConfig = getPlatformConfig(platform);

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

        <InstagramDpFetcher
          locale={locale}
          cmsContent={cmsContent}
          onRecordDownload={handleRecordDownload}
        />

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
