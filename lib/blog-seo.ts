import type { Metadata } from 'next';
import {
  getActiveLanguagesCached,
  getBlogPostBySlug,
  getGlobalSettingsCached,
} from './cms-store';
import type { CmsBlogPostRecord } from './cms-types';
import { OG_IMAGE_URL, SITE_URL, mapOgLocale } from './seo-data';

export function getBlogBasePath(locale: string): string {
  const lang = locale.trim().toLowerCase();
  return lang === 'en' ? '/blog' : `/${lang}/blog`;
}

export function getBlogPostPath(locale: string, slug: string): string {
  return `${getBlogBasePath(locale)}/${slug}`;
}

export function estimateReadingMinutes(content: string): number {
  const words = content
    .replace(/[#*_`>\-\[\]()]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

export async function generateBlogIndexMetadata(localeInput: string): Promise<Metadata> {
  const locale = localeInput.trim().toLowerCase();
  const isBn = locale === 'bn';

  const [activeLanguages, globalSettings] = await Promise.all([
    getActiveLanguagesCached(),
    getGlobalSettingsCached(),
  ]);

  const siteName = globalSettings.siteName || 'Save Vibe';
  const currentPath = getBlogBasePath(locale);
  const canonicalUrl = `${SITE_URL}${currentPath}`;

  const languages: Record<string, string> = {};
  for (const lang of activeLanguages) {
    languages[lang.hreflang] = `${SITE_URL}${getBlogBasePath(lang.code)}`;
  }
  languages['x-default'] = `${SITE_URL}/blog`;

  const title = isBn
    ? `${siteName} ব্লগ - ভিডিও ডাউনলোড গাইড, টিপস ও টিউটোরিয়াল`
    : `${siteName} Blog - Video Downloading Guides, Tips & Tutorials`;
  const description = isBn
    ? 'ফেসবুক, ইনস্টাগ্রাম, টিকটক ও রেডিট থেকে HD ভিডিও, রিলস এবং অডিও ডাউনলোড করার সহজ টিউটোরিয়াল, টিপস ও সর্বশেষ গাইড পড়ুন।'
    : 'Read practical guides, HD video downloading tips, and step-by-step tutorials for Facebook, Instagram, TikTok, and Reddit on the Save Vibe Blog.';

  const ogImage = globalSettings.defaultOgImage || OG_IMAGE_URL;
  const resolvedOg = ogImage.startsWith('http') ? ogImage : `${SITE_URL}${ogImage}`;

  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: canonicalUrl,
      languages,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName,
      type: 'website',
      locale: mapOgLocale(locale),
      images: [
        {
          url: resolvedOg,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [resolvedOg],
    },
  };
}

export async function generateBlogPostMetadata(
  localeInput: string,
  slugInput: string
): Promise<Metadata> {
  const locale = localeInput.trim().toLowerCase();
  const [post, globalSettings] = await Promise.all([
    getBlogPostBySlug(locale, slugInput, { publishedOnly: true }),
    getGlobalSettingsCached(),
  ]);

  if (!post) {
    return {
      title: 'Article Not Found',
      robots: { index: false, follow: false },
    };
  }

  const siteName = globalSettings.siteName || 'Save Vibe';
  const canonicalUrl = `${SITE_URL}${getBlogPostPath(post.languageCode, post.slug)}`;
  const description =
    post.metaDescription ||
    post.content.replace(/[#*_`>\[\]()]/g, '').slice(0, 155).trim();

  const rawImage = post.coverImageUrl?.trim() || globalSettings.defaultOgImage || OG_IMAGE_URL;
  const resolvedImage = rawImage.startsWith('http') ? rawImage : `${SITE_URL}${rawImage}`;

  return {
    title: { absolute: `${post.title} | ${siteName}` },
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: post.title,
      description,
      url: canonicalUrl,
      siteName,
      type: 'article',
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt,
      section: post.category,
      locale: mapOgLocale(post.languageCode),
      images: [
        {
          url: resolvedImage,
          width: 1200,
          height: 630,
          alt: post.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: post.title,
      description,
      images: [resolvedImage],
    },
  };
}

export function buildBlogPostJsonLd(post: CmsBlogPostRecord, siteName: string) {
  const postUrl = `${SITE_URL}${getBlogPostPath(post.languageCode, post.slug)}`;
  const blogIndexUrl = `${SITE_URL}${getBlogBasePath(post.languageCode)}`;
  const homeUrl = post.languageCode === 'en' ? `${SITE_URL}/` : `${SITE_URL}/${post.languageCode}`;
  const rawImage = post.coverImageUrl?.trim() || OG_IMAGE_URL;
  const imageUrl = rawImage.startsWith('http') ? rawImage : `${SITE_URL}${rawImage}`;

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: post.title,
      description: post.metaDescription,
      image: [imageUrl],
      datePublished: post.publishedAt,
      dateModified: post.updatedAt,
      inLanguage: post.languageCode,
      articleSection: post.category,
      mainEntityOfPage: {
        '@type': 'WebPage',
        '@id': postUrl,
      },
      author: {
        '@type': 'Organization',
        name: siteName,
        url: SITE_URL,
      },
      publisher: {
        '@type': 'Organization',
        name: siteName,
        url: SITE_URL,
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: siteName, item: homeUrl },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: blogIndexUrl },
        { '@type': 'ListItem', position: 3, name: post.title, item: postUrl },
      ],
    },
  ];
}
