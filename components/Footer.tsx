'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ShieldCheck, Zap } from 'lucide-react';
import { ModalType, PrivacyTermsModal } from './PrivacyTermsModal';
import { Locale, getLocalizedPath } from '@/lib/i18n';
import { usePageVisibility } from '@/components/ActiveLanguagesProvider';
import { isSubpageVisibleInNav } from '@/lib/page-visibility';

interface FooterProps {
  onOpenModal?: (type: ModalType) => void;
  totalDownloadsCount?: number;
  locale?: Locale;
  siteName?: string;
}

export const Footer: React.FC<FooterProps> = ({
  onOpenModal,
  totalDownloadsCount = 0,
  locale = 'en',
  siteName = 'Save Vibe',
}) => {
  const [localContactOpen, setLocalContactOpen] = useState(false);
  const isBn = locale === 'bn';

  const handleOpenContact = () => {
    if (onOpenModal) {
      onOpenModal('contact');
    } else {
      setLocalContactOpen(true);
    }
  };

  const pageVisibility = usePageVisibility();
  const footerToolLinks = [
    {
      slug: 'facebook',
      href: getLocalizedPath('/facebook', locale),
      label: isBn ? 'ফেসবুক ভিডিও ডাউনলোডার' : 'Facebook Video Downloader',
      hover: 'hover:text-[#1877F2]',
    },
    {
      slug: 'instagram',
      href: getLocalizedPath('/instagram', locale),
      label: isBn ? 'ইনস্টাগ্রাম রিলস ডাউনলোডার' : 'Instagram Reels Downloader',
      hover: 'hover:text-[#E1306C]',
    },
    {
      slug: 'insta-audio',
      href: getLocalizedPath('/insta-audio', locale),
      label: isBn ? 'ইনস্টাগ্রাম অডিও ডাউনলোডার' : 'Instagram Audio Downloader',
      hover: 'hover:text-[#E1306C]',
    },
    {
      slug: 'instagram-photo-download',
      href: getLocalizedPath('/instagram-photo-download', locale),
      label: isBn ? 'ইনস্টাগ্রাম ফটো ডাউনলোডার' : 'Instagram Photo Downloader',
      hover: 'hover:text-[#E1306C]',
    },
    {
      slug: 'instagram-story-downloader',
      href: getLocalizedPath('/instagram-story-downloader', locale),
      label: isBn ? 'ইনস্টাগ্রাম স্টোরি ডাউনলোডার' : 'Instagram Story Downloader',
      hover: 'hover:text-[#E1306C]',
    },
    {
      slug: 'instagram-dp-downloader',
      href: getLocalizedPath('/instagram-dp-downloader', locale),
      label: isBn ? 'ইনস্টাগ্রাম ডিপি ডাউনলোডার 4K' : 'Instagram DP Downloader 4K',
      hover: 'hover:text-[#E1306C]',
    },
    {
      slug: 'audiomack-downloader',
      href: getLocalizedPath('/audiomack-downloader', locale),
      label: isBn ? 'Audiomack MP3 ডাউনলোডার' : 'Audiomack MP3 Downloader',
      hover: 'hover:text-[#C97B00]',
    },
    {
      slug: 'tiktok',
      href: getLocalizedPath('/tiktok', locale),
      label: isBn ? 'টিকটক ভিডিও ডাউনলোডার' : 'TikTok Video Downloader',
      hover: 'hover:text-slate-900',
    },
    {
      slug: 'reddit',
      href: getLocalizedPath('/reddit', locale),
      label: isBn ? 'রেডিট ভিডিও ডাউনলোডার' : 'Reddit Video Downloader',
      hover: 'hover:text-[#FF4500]',
    },
    {
      slug: 'youtube',
      href: getLocalizedPath('/youtube', locale),
      label: isBn ? 'ইউটিউব ভিডিও ডাউনলোডার' : 'YouTube Video Downloader',
      hover: 'hover:text-red-600',
    },
    {
      slug: 'youtube-transcript',
      href: getLocalizedPath('/youtube-transcript', locale),
      label: isBn ? 'ইউটিউব ট্রান্সক্রিপ্ট ডাউনলোডার' : 'YouTube Transcript Downloader',
      hover: 'hover:text-red-600',
    },
  ].filter((link) => isSubpageVisibleInNav(pageVisibility, link.slug));

  return (
    <>
      <footer className="w-full border-t border-slate-200 py-7 px-4 mt-auto bg-white">
        <div className="max-w-5xl mx-auto space-y-5 text-xs text-slate-500">
          {/* Platform Tool Links for clear crawlable internal navigation */}
          {footerToolLinks.length > 0 && (
            <nav
              aria-label={isBn ? 'ভিডিও ডাউনলোডার টুলসমূহ' : 'Video Downloader Tools'}
              className="flex items-center flex-wrap justify-center sm:justify-start gap-x-4 gap-y-2 pb-4 border-b border-slate-100 text-xs font-medium text-slate-600"
            >
              {footerToolLinks.map((link) => (
                <Link
                  key={link.slug}
                  href={link.href}
                  className={`${link.hover} transition-colors`}
                >
                  {link.label}
                </Link>
              ))}
            </nav>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            {/* Left copyright & security badge */}
            <div className="flex items-center flex-wrap justify-center sm:justify-start gap-2">
              <span className="font-medium text-slate-700">
                {isBn ? `© ২০২৬ ${siteName}` : `© 2026 ${siteName}`}
              </span>
              <span aria-hidden="true">·</span>
              <span className="flex items-center gap-1 text-slate-600 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                {isBn ? '১০০% ম্যালওয়্যার-মুক্ত ও নিরাপদ' : '100% Malware-Free & Secure'}
              </span>
              {totalDownloadsCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="flex items-center gap-1 text-slate-500">
                    <Zap className="w-3.5 h-3.5 text-amber-500" />
                    {isBn
                      ? `এই সেশনে ${totalDownloadsCount}টি ডাউনলোড`
                      : `${totalDownloadsCount} Saved This Session`}
                  </span>
                </>
              )}
            </div>

            {/* Right: Real crawlable legal page links + Contact */}
            <nav
              aria-label={isBn ? 'ফুটার আইনি নেভিগেশন' : 'Footer Legal Navigation'}
              className="flex items-center flex-wrap justify-center gap-3 text-xs font-medium"
            >
              <Link
                href={getLocalizedPath('/blog', locale)}
                className="hover:text-slate-900 transition-colors"
              >
                {isBn ? 'ব্লগ' : 'Blog'}
              </Link>
              <span aria-hidden="true" className="text-slate-300">|</span>
              <Link
                href={getLocalizedPath('/privacy-policy', locale)}
                className="hover:text-slate-900 transition-colors"
              >
                {isBn ? 'গোপনীয়তা নীতি' : 'Privacy Policy'}
              </Link>
              <span aria-hidden="true" className="text-slate-300">|</span>
              <Link
                href={getLocalizedPath('/terms-of-service', locale)}
                className="hover:text-slate-900 transition-colors"
              >
                {isBn ? 'ব্যবহারের শর্তাবলি' : 'Terms of Service'}
              </Link>
              <span aria-hidden="true" className="text-slate-300">|</span>
              <Link
                href={getLocalizedPath('/dmca', locale)}
                className="hover:text-slate-900 transition-colors"
              >
                {isBn ? 'DMCA নীতি' : 'DMCA'}
              </Link>
              <span aria-hidden="true" className="text-slate-300">|</span>
              <button
                type="button"
                onClick={handleOpenContact}
                className="hover:text-slate-900 transition-colors cursor-pointer"
              >
                {isBn ? 'যোগাযোগ' : 'Contact'}
              </button>
            </nav>
          </div>
        </div>
      </footer>

      {!onOpenModal && (
        <PrivacyTermsModal
          activeModal={localContactOpen ? 'contact' : null}
          onClose={() => setLocalContactOpen(false)}
          locale={locale}
        />
      )}
    </>
  );
};
