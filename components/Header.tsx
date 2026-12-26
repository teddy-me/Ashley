'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'motion/react';
import {
  Menu,
  X,
  Facebook,
  Youtube,
  Instagram,
  FileText,
  Flame,
  ChevronDown,
  BookOpen,
} from 'lucide-react';
import { PLATFORMS, PagePlatform, PlatformType, getPlatformConfig } from '@/lib/platforms';
import {
  Locale,
  getLocaleFromPathname,
  getLocalizedPath,
  normalizePathname,
  stripLocalePrefix,
} from '@/lib/i18n';
import type { CmsLanguageRecord } from '@/lib/cms-types';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { usePageVisibility, useSiteLanguages } from '@/components/ActiveLanguagesProvider';
import { isSubpageVisibleInNav } from '@/lib/page-visibility';

const TikTokIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor">
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 3 15.68 6.34 6.34 0 0 0 9.35 22a6.33 6.33 0 0 0 6.33-6.32V9.05a8.16 8.16 0 0 0 4.91 1.62V7.22a4.85 4.85 0 0 1-1-.53z" />
  </svg>
);

const BrandLogoSvg: React.FC<{ className?: string }> = ({ className = 'w-9 h-9' }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 72 72"
    aria-hidden="true"
    className={`savevibe-logo shrink-0 ${className}`}
  >
    <path
      fill="currentColor"
      d="M53,17c4.41,0,8,3.59,8,8v22c0,4.41-3.59,8-8,8H19c-4.41,0-8-3.59-8-8V25c0-4.41,3.59-8,8-8h14v14.95l-2.23-2.24c-0.97-0.98-2.55-0.98-3.53-0.01c-0.98,0.97-0.99,2.56-0.01,3.54l7,7.05c0.47,0.47,1.1,0.74,1.77,0.74s1.3-0.27,1.77-0.74l7-7.05c0.98-0.98,0.97-2.57-0.01-3.54c-0.98-0.97-2.56-0.97-3.53,0.01L39,31.95V10c0-1.657,1.343-3,3-3s3,1.343,3,3v7H53z"
    />
  </svg>
);

interface HeaderProps {
  platform?: PagePlatform;
  locale?: Locale;
  activeLanguages?: CmsLanguageRecord[];
  siteName?: string;
}

export const Header: React.FC<HeaderProps> = ({
  platform,
  locale,
  activeLanguages,
  siteName,
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({
    downloaders: true,
    tools: true,
  });
  const pathname = usePathname();
  const siteLangContext = useSiteLanguages();
  const pageVisibility = usePageVisibility();

  const resolvedLocale: Locale = locale || getLocaleFromPathname(pathname);
  const resolvedSiteName = siteName || siteLangContext?.siteName || 'Save Vibe';
  const isBn = resolvedLocale === 'bn';
  const basePath = stripLocalePrefix(pathname).basePath;

  const contextLanguages = siteLangContext?.activeLanguages;
  const languagesList: CmsLanguageRecord[] =
    activeLanguages && activeLanguages.length > 0
      ? activeLanguages
      : contextLanguages && contextLanguages.length > 0
        ? contextLanguages
        : [
            {
              id: 'en',
              code: 'en',
              name: 'English',
              nativeName: 'English',
              hreflang: 'en',
              direction: 'ltr',
              isDefault: true,
              isActive: true,
              sortOrder: 0,
              updatedAt: '',
            },
            {
              id: 'bn',
              code: 'bn',
              name: 'Bengali',
              nativeName: 'বাংলা',
              hreflang: 'bn',
              direction: 'ltr',
              isDefault: false,
              isActive: true,
              sortOrder: 1,
              updatedAt: '',
            },
          ];

  const activePlatform: PagePlatform = (() => {
    if (platform) return platform;
    if (basePath.startsWith('/youtube')) return 'youtube';
    if (basePath.startsWith('/insta-audio')) return 'insta-audio';
    if (basePath.startsWith('/instagram-photo-download')) return 'instagram-photo-download';
    if (basePath.startsWith('/instagram-story-downloader')) return 'instagram-story-downloader';
    if (basePath.startsWith('/instagram-dp-downloader')) return 'instagram-dp-downloader';
    if (basePath.startsWith('/audiomack-downloader')) return 'audiomack-downloader';
    if (basePath.startsWith('/instagram')) return 'instagram';
    if (basePath.startsWith('/tiktok')) return 'tiktok';
    if (basePath.startsWith('/reddit')) return 'reddit';
    if (basePath.startsWith('/facebook')) return 'facebook';
    return 'home';
  })();

  const activeThemeClass = getPlatformConfig(activePlatform).themeClass;
  const homeHref = getLocalizedPath('/', resolvedLocale);

  // Reset menu on route change
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    setIsMenuOpen(false);
  }

  // Handle ESC key to close sidebar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isMenuOpen) {
        setIsMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMenuOpen]);

  // Lock body scroll when sidebar is open
  useEffect(() => {
    if (isMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMenuOpen]);

  const isItemVisible = (id: string) =>
    id === 'blog' ? true : isSubpageVisibleInNav(pageVisibility, id);

  // Desktop Menu Items
  const desktopMenuItems = [
    {
      id: 'facebook' as PlatformType,
      label: isBn ? 'ফেসবুক' : 'Facebook',
      title: isBn ? 'ফেসবুক ভিডিও ডাউনলোডার' : 'Facebook Video Downloader',
      path: getLocalizedPath(PLATFORMS.facebook.path, resolvedLocale),
      icon: Facebook,
      colorClass: 'text-[#1877F2]',
      activeBorder: 'border-[#1877F2]',
      activeBg: 'bg-blue-50/80 text-[#1877F2]',
    },
    {
      id: 'youtube' as PlatformType,
      label: isBn ? 'ইউটিউব' : 'YouTube',
      title: isBn ? 'ইউটিউব ভিডিও ডাউনলোডার' : 'YouTube Video Downloader',
      path: getLocalizedPath(PLATFORMS.youtube.path, resolvedLocale),
      icon: Youtube,
      colorClass: 'text-red-600',
      activeBorder: 'border-red-600',
      activeBg: 'bg-red-50/80 text-red-600',
    },
    {
      id: 'instagram' as PlatformType,
      label: isBn ? 'ইনস্টাগ্রাম' : 'Instagram',
      title: isBn ? 'ইনস্টাগ্রাম ভিডিও ও রিলস ডাউনলোডার' : 'Instagram Video & Reels Downloader',
      path: getLocalizedPath(PLATFORMS.instagram.path, resolvedLocale),
      icon: Instagram,
      colorClass: 'text-[#E1306C]',
      activeBorder: 'border-[#E1306C]',
      activeBg: 'bg-pink-50/80 text-[#E1306C]',
    },
    {
      id: 'tiktok' as PlatformType,
      label: isBn ? 'টিকটক' : 'TikTok',
      title: isBn ? 'ওয়াটারমার্ক ছাড়া টিকটক ভিডিও ডাউনলোডার' : 'TikTok Video Downloader Without Watermark',
      path: getLocalizedPath(PLATFORMS.tiktok.path, resolvedLocale),
      icon: TikTokIcon,
      colorClass: 'text-slate-900',
      activeBorder: 'border-slate-900',
      activeBg: 'bg-slate-100/90 text-slate-900',
    },
    {
      id: 'reddit' as PlatformType,
      label: isBn ? 'রেডিট' : 'Reddit',
      title: isBn ? 'সাউন্ডসহ রেডিট ভিডিও ডাউনলোডার' : 'Reddit Video Downloader With Audio',
      path: getLocalizedPath(PLATFORMS.reddit.path, resolvedLocale),
      icon: Flame,
      colorClass: 'text-[#FF4500]',
      activeBorder: 'border-[#FF4500]',
      activeBg: 'bg-orange-50/80 text-[#FF4500]',
    },
    {
      id: 'youtube-transcript',
      label: isBn ? 'ট্রান্সক্রিপ্ট' : 'YT Transcript',
      title: isBn ? 'ইউটিউব ট্রান্সক্রিপ্ট ডাউনলোডার' : 'YouTube Transcript Downloader',
      path: getLocalizedPath('/youtube-transcript', resolvedLocale),
      icon: FileText,
      colorClass: 'text-red-600',
      activeBorder: 'border-red-600',
      activeBg: 'bg-red-50/80 text-red-600',
    },
    {
      id: 'blog',
      label: isBn ? 'ব্লগ' : 'Blog',
      title: isBn ? 'Save Vibe ব্লগ ও গাইড' : 'Save Vibe Blog & Guides',
      path: getLocalizedPath('/blog', resolvedLocale),
      icon: BookOpen,
      colorClass: 'text-[#1877F2]',
      activeBorder: 'border-[#1877F2]',
      activeBg: 'bg-blue-50/80 text-[#1877F2]',
    },
  ].filter((item) => isItemVisible(item.id));

  // Slide-out Sidebar Accordion Categories
  const sidebarCategories = [
    {
      id: 'downloaders',
      title: isBn ? 'ডাউনলোডার' : 'Downloaders',
      items: [
        {
          id: 'youtube' as PlatformType,
          label: isBn ? 'ইউটিউব ডাউনলোডার' : 'YouTube Downloader',
          path: getLocalizedPath(PLATFORMS.youtube.path, resolvedLocale),
          dotColorClass: 'bg-red-600',
          activeTextClass: 'text-red-600',
          activeBgClass: 'bg-red-50/90',
        },
        {
          id: 'facebook' as PlatformType,
          label: isBn ? 'ফেসবুক ডাউনলোডার' : 'Facebook Downloader',
          path: getLocalizedPath(PLATFORMS.facebook.path, resolvedLocale),
          dotColorClass: 'bg-[#1877F2]',
          activeTextClass: 'text-[#1877F2]',
          activeBgClass: 'bg-blue-50/90',
        },
        {
          id: 'instagram' as PlatformType,
          label: isBn ? 'ইনস্টাগ্রাম ডাউনলোডার' : 'Instagram Downloader',
          path: getLocalizedPath(PLATFORMS.instagram.path, resolvedLocale),
          dotColorClass: 'bg-[#E1306C]',
          activeTextClass: 'text-[#E1306C]',
          activeBgClass: 'bg-pink-50/90',
        },
        {
          id: 'insta-audio',
          label: isBn ? 'ইনস্টাগ্রাম অডিও' : 'Instagram Audio',
          path: getLocalizedPath('/insta-audio', resolvedLocale),
          dotColorClass: 'bg-[#E1306C]',
          activeTextClass: 'text-[#E1306C]',
          activeBgClass: 'bg-pink-50/90',
        },
        {
          id: 'instagram-photo-download',
          label: isBn ? 'ইনস্টাগ্রাম ফটো' : 'Instagram Photo',
          path: getLocalizedPath('/instagram-photo-download', resolvedLocale),
          dotColorClass: 'bg-[#E1306C]',
          activeTextClass: 'text-[#E1306C]',
          activeBgClass: 'bg-pink-50/90',
        },
        {
          id: 'instagram-story-downloader',
          label: isBn ? 'ইনস্টাগ্রাম স্টোরি' : 'Instagram Story',
          path: getLocalizedPath('/instagram-story-downloader', resolvedLocale),
          dotColorClass: 'bg-[#E1306C]',
          activeTextClass: 'text-[#E1306C]',
          activeBgClass: 'bg-pink-50/90',
        },
        {
          id: 'instagram-dp-downloader',
          label: isBn ? 'ইনস্টাগ্রাম ডিপি 4K' : 'Instagram DP 4K',
          path: getLocalizedPath('/instagram-dp-downloader', resolvedLocale),
          dotColorClass: 'bg-[#E1306C]',
          activeTextClass: 'text-[#E1306C]',
          activeBgClass: 'bg-pink-50/90',
        },
        {
          id: 'audiomack-downloader',
          label: isBn ? 'Audiomack MP3' : 'Audiomack MP3',
          path: getLocalizedPath('/audiomack-downloader', resolvedLocale),
          dotColorClass: 'bg-[#E08A00]',
          activeTextClass: 'text-[#B36E00]',
          activeBgClass: 'bg-amber-50/90',
        },
        {
          id: 'tiktok' as PlatformType,
          label: isBn ? 'টিকটক ডাউনলোডার' : 'TikTok Downloader',
          path: getLocalizedPath(PLATFORMS.tiktok.path, resolvedLocale),
          dotColorClass: 'bg-slate-900',
          activeTextClass: 'text-slate-900',
          activeBgClass: 'bg-slate-100',
        },
        {
          id: 'reddit' as PlatformType,
          label: isBn ? 'রেডিট ডাউনলোডার' : 'Reddit Downloader',
          path: getLocalizedPath(PLATFORMS.reddit.path, resolvedLocale),
          dotColorClass: 'bg-[#FF4500]',
          activeTextClass: 'text-[#FF4500]',
          activeBgClass: 'bg-orange-50/90',
        },
      ],
    },
    {
      id: 'tools',
      title: isBn ? 'টুলস' : 'Tools',
      items: [
        {
          id: 'youtube-transcript',
          label: isBn ? 'ইউটিউব ট্রান্সক্রিপ্ট' : 'YouTube Transcript',
          path: getLocalizedPath('/youtube-transcript', resolvedLocale),
          dotColorClass: 'bg-red-600',
          activeTextClass: 'text-red-600',
          activeBgClass: 'bg-red-50/90',
        },
        {
          id: 'blog',
          label: isBn ? 'ব্লগ ও গাইড' : 'Blog',
          path: getLocalizedPath('/blog', resolvedLocale),
          dotColorClass: 'bg-[#1877F2]',
          activeTextClass: 'text-[#1877F2]',
          activeBgClass: 'bg-blue-50/90',
        },
      ],
    },
  ]
    .map((cat) => ({
      ...cat,
      items: cat.items.filter((item) => isItemVisible(item.id)),
    }))
    .filter((cat) => cat.items.length > 0);

  const toggleCategory = (categoryId: string) => {
    setOpenCategories((prev) => ({
      ...prev,
      [categoryId]: !prev[categoryId],
    }));
  };

  return (
    <>
      <header
        data-platform={activePlatform}
        className={`w-full border-b border-slate-200/80 backdrop-blur-md bg-white/90 sticky top-0 z-40 transition-colors duration-250 ${activeThemeClass}`}
      >
        <div className="max-w-5xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
          {/* Brand Logo & Name */}
          <Link href={homeHref} className="flex items-center gap-2 sm:gap-2.5 group focus:outline-none shrink-0">
            <BrandLogoSvg className="w-8 h-8 sm:w-9 sm:h-9 group-hover:scale-105" />
            <span className="font-semibold text-lg sm:text-xl tracking-tight text-[#1E293B] leading-none group-hover:text-[#111827] whitespace-nowrap">
              {resolvedSiteName}
            </span>
          </Link>

          {/* Desktop Quick Nav Links */}
          <nav
            aria-label={isBn ? 'প্রধান নেভিগেশন' : 'Primary Navigation'}
            className="hidden md:flex items-center gap-1.5"
          >
            {desktopMenuItems.map((item) => {
              const cleanCurrent = normalizePathname(pathname);
              const cleanItem = normalizePathname(item.path);
              const isActive =
                cleanCurrent === cleanItem ||
                (item.id === 'blog' && cleanCurrent.startsWith(`${cleanItem}/`));
              const Icon = item.icon;
              return (
                <Link
                  key={item.id}
                  href={item.path}
                  title={item.title}
                  aria-label={item.title}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 flex items-center gap-2 whitespace-nowrap shrink-0 ${
                    isActive
                      ? `${item.activeBg} border ${item.activeBorder} shadow-2xs`
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${item.colorClass}`} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right Controls: Language Switcher Popover Dropdown + Hamburger Menu */}
          <div className="flex items-center gap-1 sm:gap-1.5 ml-auto shrink-0 relative">
            <LanguageSwitcher
              languages={languagesList}
              currentLocale={resolvedLocale}
              pathname={pathname}
            />

            <button
              type="button"
              onClick={() => setIsMenuOpen(true)}
              aria-label={isBn ? 'নেভিগেশন মেনু খুলুন' : 'Open Navigation Sidebar Menu'}
              aria-expanded={isMenuOpen}
              className="p-1.5 sm:p-2 rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-100 active:bg-slate-200/60 transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-slate-300 group shrink-0"
            >
              <Menu className="w-6 h-6 text-slate-800 transition-transform duration-200 group-hover:scale-110" />
            </button>
          </div>
        </div>
      </header>

      {/* Off-canvas Slide-out Sidebar Menu */}
      <AnimatePresence>
        {isMenuOpen && (
          <div className="fixed inset-0 z-50 flex">
            {/* Dark Overlay/Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: 'easeInOut' }}
              onClick={() => setIsMenuOpen(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-xs cursor-pointer"
              aria-hidden="true"
            />

            {/* Left Side Slide-in Sidebar Panel */}
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
              data-platform={activePlatform}
              aria-label={isBn ? 'মোবাইল নেভিগেশন মেনু' : 'Mobile Navigation Menu'}
              className={`relative w-[75vw] max-w-xs h-full bg-white text-slate-900 shadow-2xl flex flex-col z-50 border-r border-slate-200/80 overflow-y-auto ${activeThemeClass}`}
            >
              {/* Top Brand Logo & Close Button */}
              <div className="px-4 py-3.5 border-b border-slate-200/70 flex items-center justify-between bg-[#F8FAFC]/80 shrink-0">
                <Link
                  href={homeHref}
                  onClick={() => setIsMenuOpen(false)}
                  className="flex items-center gap-2.5 group focus:outline-none"
                >
                  <BrandLogoSvg className="w-7 h-7" />
                  <span className="font-semibold text-base text-[#1E293B] leading-none font-sans tracking-tight">
                    {resolvedSiteName}
                  </span>
                </Link>

                <button
                  type="button"
                  onClick={() => setIsMenuOpen(false)}
                  aria-label={isBn ? 'সাইডবার মেনু বন্ধ করুন' : 'Close Sidebar Menu'}
                  className="p-2 -mr-1 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Accordion + Tree Line Navigation List */}
              <nav
                aria-label={isBn ? 'সাইডবার নেভিগেশন' : 'Sidebar Navigation'}
                className="flex-1 px-3 py-4 space-y-2.5"
              >
                {sidebarCategories.map((category) => {
                  const isExpanded = Boolean(openCategories[category.id]);
                  const sectionPanelId = `sidebar-category-${category.id}`;

                  return (
                    <div key={category.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => toggleCategory(category.id)}
                        aria-expanded={isExpanded}
                        aria-controls={sectionPanelId}
                        className="w-full min-h-[42px] px-3 py-2 rounded-lg flex items-center justify-between text-left text-[13px] font-semibold tracking-tight text-slate-900 hover:bg-slate-100/80 active:bg-slate-100 transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
                      >
                        <span>{category.title}</span>
                        <ChevronDown
                          aria-hidden="true"
                          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                            isExpanded ? 'rotate-180 text-slate-600' : 'rotate-0'
                          }`}
                        />
                      </button>

                      <AnimatePresence initial={false}>
                        {isExpanded && (
                          <motion.div
                            id={sectionPanelId}
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.18, ease: 'easeOut' }}
                            className="overflow-hidden"
                          >
                            <ul className="ml-3.5 pl-3 border-l border-slate-200/90 space-y-0.5 py-0.5">
                              {category.items.map((item) => {
                                const cleanCurrent = normalizePathname(pathname);
                                const cleanItem = normalizePathname(item.path);
                                const isActive =
                                  cleanCurrent === cleanItem ||
                                  (item.id === 'blog' && cleanCurrent.startsWith(`${cleanItem}/`));

                                return (
                                  <li key={item.id}>
                                    <Link
                                      href={item.path}
                                      onClick={() => setIsMenuOpen(false)}
                                      aria-current={isActive ? 'page' : undefined}
                                      className={`group w-full min-h-[40px] py-2 px-2.5 rounded-lg transition-colors duration-150 flex items-center gap-2.5 text-[13px] ${
                                        isActive
                                          ? `${item.activeBgClass} ${item.activeTextClass} font-semibold`
                                          : 'text-slate-600 font-medium hover:text-slate-900 hover:bg-slate-100/70'
                                      }`}
                                    >
                                      <span
                                        aria-hidden="true"
                                        className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-150 ${
                                          isActive
                                            ? item.dotColorClass
                                            : 'bg-slate-300 group-hover:bg-slate-500'
                                        }`}
                                      />
                                      <span className="truncate leading-snug">{item.label}</span>
                                    </Link>
                                  </li>
                                );
                              })}
                            </ul>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </nav>

              {/* Bottom Language Switcher & Copyright */}
              <div className="mt-auto border-t border-slate-200/70 bg-[#F8FAFC]/70 shrink-0">
                <div className="px-3 py-2.5">
                  <LanguageSwitcher
                    languages={languagesList}
                    currentLocale={resolvedLocale}
                    pathname={pathname}
                    variant="sidebar"
                    onSelectLanguage={() => setIsMenuOpen(false)}
                  />
                </div>

                <div className="px-3 py-2.5 text-[11px] text-slate-400 text-center font-normal border-t border-slate-200/60">
                  {isBn ? '© ২০২৬ Save Vibe ডাউনলোডার' : '© 2026 Save Vibe Downloader'}
                </div>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
