import type { Metadata } from 'next';
import {
  getActiveLanguagesCached,
  getGlobalSettingsCached,
  getPageContentCached,
  getPageVisibilityMap,
} from './cms-store';
import type {
  CmsLanguageRecord,
  CmsManagedSubpageSlug,
  CmsPageContentRecord,
  CmsPageSlug,
  PageVisibilityMap,
  PageVisibilityStatus,
} from './cms-types';
import {
  SITE_URL,
  OG_IMAGE_URL,
  buildCanonicalUrl,
  ensureBrandInTitle,
  mapOgLocale,
} from './seo-data';
import { getStatusFromMap } from './page-visibility';

function sanitizeYouTubeVideoMentions(text: string): string {
  if (!text) return text;
  return text
    // English patterns (keep YouTube Transcript intact)
    .replace(/Facebook,\s*YouTube,\s*Instagram/gi, 'Facebook, Instagram')
    .replace(/YouTube and Reddit videos/gi, 'Reddit videos')
    .replace(/YouTube Shorts,\s*Instagram Reels\s*&\s*Facebook Watch Clips/gi, 'Instagram Reels, TikTok Clips & Facebook Watch Videos')
    .replace(/,\s*YouTube\s*\(standard videos,\s*Shorts,\s*and transcripts\)/gi, '')
    .replace(/Reel,\s*Post,\s*or Short you want to save/gi, 'Reel, or Post you want to save')
    // Bengali patterns (keep ইউটিউব ট্রান্সক্রিপ্ট intact)
    .replace(/ফেসবুক,\s*ইউটিউব,\s*ইনস্টাগ্রাম/g, 'ফেসবুক, ইনস্টাগ্রাম')
    .replace(/ফেসবুক রিলস,\s*ইউটিউব টিউটোরিয়াল,\s*ইনস্টাগ্রাম ভিডিও/g, 'ফেসবুক রিলস, ইনস্টাগ্রাম ভিডিও')
    .replace(/ইউটিউব ও রেডিট ভিডিওতে/g, 'রেডিট ভিডিওতে')
    .replace(/ইউটিউব শর্টস,\s*ইনস্টাগ্রাম রিলস ও ফেসবুক Watch ক্লিপ/g, 'ইনস্টাগ্রাম রিলস, টিকটক ক্লিপ ও ফেসবুক Watch ভিডিও')
    .replace(/,\s*ইউটিউব\s*\(ভিডিও,\s*শর্টস ও ট্রান্সক্রিপ্ট\)/g, '');
}

function sanitizeHomeContentWhenYouTubeDisabled(
  content: CmsPageContentRecord,
  youtubeActive: boolean
): CmsPageContentRecord {
  if (content.pageSlug !== 'home' || youtubeActive) {
    return content;
  }
  return {
    ...content,
    heroTitle: sanitizeYouTubeVideoMentions(content.heroTitle),
    heroSubtitle: sanitizeYouTubeVideoMentions(content.heroSubtitle),
    placeholder: sanitizeYouTubeVideoMentions(content.placeholder),
    featuresSubtitle: sanitizeYouTubeVideoMentions(content.featuresSubtitle),
    features: content.features.map((f) => ({
      title: sanitizeYouTubeVideoMentions(f.title),
      description: sanitizeYouTubeVideoMentions(f.description),
    })),
    guideTitle: sanitizeYouTubeVideoMentions(content.guideTitle),
    guideParagraphs: content.guideParagraphs.map(sanitizeYouTubeVideoMentions),
    supportedFormats: content.supportedFormats.map(sanitizeYouTubeVideoMentions),
    howToSteps: content.howToSteps.map((s) => ({
      title: sanitizeYouTubeVideoMentions(s.title),
      description: sanitizeYouTubeVideoMentions(s.description),
    })),
    faqs: content.faqs.map((faq) => ({
      question: sanitizeYouTubeVideoMentions(faq.question),
      answer: sanitizeYouTubeVideoMentions(faq.answer),
    })),
    seoTitle: sanitizeYouTubeVideoMentions(content.seoTitle),
    seoDescription: sanitizeYouTubeVideoMentions(content.seoDescription),
    seoKeywords: content.seoKeywords.filter(
      (kw) => !/youtube\s+video\s+download|ইউটিউব\s+ভিডিও\s+ডাউনলোড/i.test(kw)
    ),
    ogTitle: sanitizeYouTubeVideoMentions(content.ogTitle),
    ogDescription: sanitizeYouTubeVideoMentions(content.ogDescription),
  };
}

function buildSlugPath(langCode: string, slug: CmsPageSlug): string {
  const base = slug === 'home' ? '' : `/${slug}`;
  if (langCode === 'en') {
    return base || '/';
  }
  return `/${langCode}${base}`;
}

const SLUG_BREADCRUMB_NAMES_EN: Record<CmsPageSlug, string> = {
  home: 'Home',
  facebook: 'Facebook Video Downloader',
  youtube: 'YouTube Video Downloader',
  instagram: 'Instagram Video Downloader',
  'insta-audio': 'Instagram Audio Downloader',
  'instagram-photo-download': 'Instagram Photo Downloader',
  'instagram-story-downloader': 'Instagram Story Downloader',
  'instagram-dp-downloader': 'Instagram DP Downloader 4K',
  'audiomack-downloader': 'Audiomack MP3 Downloader',
  tiktok: 'TikTok Video Downloader',
  reddit: 'Reddit Video Downloader',
  'youtube-transcript': 'YouTube Transcript Downloader',
};

const SLUG_BREADCRUMB_NAMES_BN: Record<CmsPageSlug, string> = {
  home: 'হোম',
  facebook: 'ফেসবুক ভিডিও ডাউনলোডার',
  youtube: 'ইউটিউব ভিডিও ডাউনলোডার',
  instagram: 'ইনস্টাগ্রাম ভিডিও ডাউনলোডার',
  'insta-audio': 'ইনস্টাগ্রাম অডিও ডাউনলোডার',
  'instagram-photo-download': 'ইনস্টাগ্রাম ফটো ডাউনলোডার',
  'instagram-story-downloader': 'ইনস্টাগ্রাম স্টোরি ডাউনলোডার',
  'instagram-dp-downloader': 'ইনস্টাগ্রাম ডিপি ডাউনলোডার 4K',
  'audiomack-downloader': 'Audiomack MP3 ডাউনলোডার',
  tiktok: 'টিকটক ভিডিও ডাউনলোডার',
  reddit: 'রেডিট ভিডিও ডাউনলোডার',
  'youtube-transcript': 'ইউটিউব ট্রান্সক্রিপ্ট ডাউনলোডার',
};

function getSoftwareAppName(slug: CmsPageSlug, langCode: string, siteName: string): string {
  const isBn = langCode === 'bn';
  if (slug === 'home') {
    return isBn ? `${siteName} ভিডিও ডাউনলোডার` : `${siteName} Video Downloader`;
  }
  const label = isBn ? SLUG_BREADCRUMB_NAMES_BN[slug] : SLUG_BREADCRUMB_NAMES_EN[slug];
  return `${siteName} ${label}`;
}

export async function generateCmsPageMetadata(
  slug: CmsPageSlug,
  langCode: string
): Promise<Metadata> {
  const [rawContent, activeLanguages, globalSettings, pageVisibility] = await Promise.all([
    getPageContentCached(langCode, slug),
    getActiveLanguagesCached(),
    getGlobalSettingsCached(),
    getPageVisibilityMap(),
  ]);

  if (slug !== 'home') {
    const status = getStatusFromMap(pageVisibility, slug);
    if (status === 'draft') {
      return {
        robots: {
          index: false,
          follow: false,
        },
      };
    }
  }

  const content = sanitizeHomeContentWhenYouTubeDisabled(
    rawContent,
    pageVisibility.youtube === 'active'
  );

  const canonicalUrl = buildCanonicalUrl(buildSlugPath(langCode, slug));

  const languages: Record<string, string> = {};
  for (const lang of activeLanguages) {
    languages[lang.hreflang] = buildCanonicalUrl(buildSlugPath(lang.code, slug));
  }
  const defaultLang = activeLanguages.find((l) => l.isDefault) || activeLanguages[0];
  languages['x-default'] = buildCanonicalUrl(
    buildSlugPath(defaultLang ? defaultLang.code : 'en', slug)
  );

  const ogImage = content.ogImageUrl?.trim() || globalSettings.defaultOgImage || OG_IMAGE_URL;
  const resolvedOgImage = ogImage.startsWith('http') ? ogImage : `${SITE_URL}${ogImage}`;
  const siteName = globalSettings.siteName || 'Save Vibe';
  const brandedTitle = ensureBrandInTitle(content.seoTitle, siteName);
  const brandedOgTitle = ensureBrandInTitle(content.ogTitle || content.seoTitle, siteName);
  const ogLocale = mapOgLocale(langCode);
  const alternateLocales = activeLanguages
    .filter((l) => l.code !== langCode)
    .map((l) => mapOgLocale(l.code))
    .filter((loc, idx, arr) => loc !== ogLocale && arr.indexOf(loc) === idx);

  return {
    title: {
      absolute: brandedTitle,
    },
    description: content.seoDescription,
    keywords: content.seoKeywords,
    alternates: {
      canonical: canonicalUrl,
      languages,
    },
    icons: {
      icon: [
        {
          url: globalSettings.logoUrl || '/favicons/search-logo-96.png',
          sizes: '96x96',
          type: 'image/png',
        },
        { url: '/favicons/search-logo-192.png', sizes: '192x192', type: 'image/png' },
      ],
      shortcut: globalSettings.faviconUrl || '/favicon.ico',
      apple: '/favicons/apple-touch-icon.png',
    },
    openGraph: {
      title: brandedOgTitle,
      description: content.ogDescription || content.seoDescription,
      url: canonicalUrl,
      siteName,
      type: 'website',
      locale: ogLocale,
      ...(alternateLocales.length > 0 ? { alternateLocale: alternateLocales } : {}),
      images: [
        {
          url: resolvedOgImage,
          width: 1200,
          height: 630,
          alt: brandedOgTitle,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: brandedOgTitle,
      description: content.ogDescription || content.seoDescription,
      images: [resolvedOgImage],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-video-preview': -1,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
  };
}

export function buildCmsJsonLdSchemas(
  content: CmsPageContentRecord,
  siteName: string = 'Save Vibe'
) {
  const pageUrl = buildCanonicalUrl(buildSlugPath(content.languageCode, content.pageSlug));
  const homeUrl = buildCanonicalUrl(buildSlugPath(content.languageCode, 'home'));
  const isRootHome = content.pageSlug === 'home' && content.languageCode === 'en';
  const isBn = content.languageCode === 'bn';
  const brandedTitle = ensureBrandInTitle(content.seoTitle, siteName);
  const breadcrumbLabel = isBn
    ? SLUG_BREADCRUMB_NAMES_BN[content.pageSlug]
    : SLUG_BREADCRUMB_NAMES_EN[content.pageSlug];

  // Emit WebSite & Organization ONLY on the root domain homepage per Google Site Name guidelines
  const websiteSchema = isRootHome
    ? {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: siteName,
        alternateName: ['savevibe.bond', 'SaveVibe'],
        description: 'Fast & Free All-in-One Social Media Video Downloader',
        inLanguage: 'en',
        publisher: { '@id': `${SITE_URL}/#organization` },
      }
    : null;

  const organizationSchema = isRootHome
    ? {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: siteName,
        alternateName: ['SaveVibe', 'savevibe.bond'],
        url: `${SITE_URL}/`,
        logo: {
          '@type': 'ImageObject',
          url: `${SITE_URL}/favicons/search-logo-192.png`,
          width: 192,
          height: 192,
        },
      }
    : null;

  const webPageSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${pageUrl}#webpage`,
    url: pageUrl,
    name: brandedTitle,
    description: content.seoDescription,
    inLanguage: content.languageCode,
    isPartOf: { '@id': `${SITE_URL}/#website` },
    breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    '@id': `${pageUrl}#breadcrumb`,
    itemListElement:
      content.pageSlug === 'home'
        ? [
            {
              '@type': 'ListItem',
              position: 1,
              name: siteName,
              item: homeUrl,
            },
          ]
        : [
            {
              '@type': 'ListItem',
              position: 1,
              name: siteName,
              item: homeUrl,
            },
            {
              '@type': 'ListItem',
              position: 2,
              name: breadcrumbLabel,
              item: pageUrl,
            },
          ],
  };

  const softwareAppSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: getSoftwareAppName(content.pageSlug, content.languageCode, siteName),
    operatingSystem: 'All',
    applicationCategory:
      content.pageSlug === 'youtube-transcript' ? 'UtilitiesApplication' : 'MultimediaApplication',
    inLanguage: content.languageCode,
    url: pageUrl,
    description: content.seoDescription,
    isPartOf: { '@id': `${SITE_URL}/#website` },
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    },
  };

  const faqSchema =
    content.faqs.length > 0
      ? {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          inLanguage: content.languageCode,
          mainEntity: content.faqs.map((faq) => ({
            '@type': 'Question',
            name: faq.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: faq.answer,
            },
          })),
        }
      : null;

  const howToSchema =
    content.howToSteps.length > 0
      ? {
          '@context': 'https://schema.org',
          '@type': 'HowTo',
          inLanguage: content.languageCode,
          name: content.heroTitle,
          description: content.seoDescription,
          step: content.howToSteps.map((step, idx) => ({
            '@type': 'HowToStep',
            position: idx + 1,
            name: step.title,
            text: step.description,
          })),
        }
      : null;

  return [
    websiteSchema,
    organizationSchema,
    webPageSchema,
    breadcrumbSchema,
    softwareAppSchema,
    faqSchema,
    howToSchema,
  ].filter(Boolean);
}

export async function getPublicPageBootstrap(langCode: string, slug: CmsPageSlug): Promise<{
  content: CmsPageContentRecord;
  activeLanguages: CmsLanguageRecord[];
  siteName: string;
  logoUrl: string;
  pageVisibility: PageVisibilityMap;
  pageStatus: PageVisibilityStatus;
}> {
  const [rawContent, activeLanguages, globalSettings, pageVisibility] = await Promise.all([
    getPageContentCached(langCode, slug),
    getActiveLanguagesCached(),
    getGlobalSettingsCached(),
    getPageVisibilityMap(),
  ]);
  const content = sanitizeHomeContentWhenYouTubeDisabled(
    rawContent,
    pageVisibility.youtube === 'active'
  );
  const pageStatus: PageVisibilityStatus =
    slug === 'home'
      ? 'active'
      : getStatusFromMap(pageVisibility, slug as CmsManagedSubpageSlug);

  return {
    content,
    activeLanguages,
    siteName: globalSettings.siteName || 'Save Vibe',
    logoUrl: globalSettings.logoUrl || '/favicons/search-logo-96.png',
    pageVisibility,
    pageStatus,
  };
}
