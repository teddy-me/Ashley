import { MetadataRoute } from 'next';
import { buildCanonicalUrl } from '@/lib/seo-data';
import {
  getActiveLanguagesCached,
  getPageVisibilityMap,
  listBlogPosts,
} from '@/lib/cms-store';
import { isSubpageInSitemap } from '@/lib/page-visibility';

interface RouteTemplate {
  subPath: string;
  slug?: string;
  changeFrequency: 'daily' | 'weekly' | 'monthly';
  priority: number;
}

const SITEMAP_ROUTES: RouteTemplate[] = [
  { subPath: '', slug: 'home', changeFrequency: 'daily', priority: 1.0 },
  { subPath: '/facebook', slug: 'facebook', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/youtube', slug: 'youtube', changeFrequency: 'daily', priority: 0.9 },
  {
    subPath: '/youtube-transcript',
    slug: 'youtube-transcript',
    changeFrequency: 'daily',
    priority: 0.9,
  },
  { subPath: '/instagram', slug: 'instagram', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/insta-audio', slug: 'insta-audio', changeFrequency: 'daily', priority: 0.9 },
  {
    subPath: '/instagram-photo-download',
    slug: 'instagram-photo-download',
    changeFrequency: 'daily',
    priority: 0.9,
  },
  {
    subPath: '/instagram-story-downloader',
    slug: 'instagram-story-downloader',
    changeFrequency: 'daily',
    priority: 0.9,
  },
  {
    subPath: '/instagram-dp-downloader',
    slug: 'instagram-dp-downloader',
    changeFrequency: 'daily',
    priority: 0.9,
  },
  {
    subPath: '/audiomack-downloader',
    slug: 'audiomack-downloader',
    changeFrequency: 'daily',
    priority: 0.9,
  },
  { subPath: '/tiktok', slug: 'tiktok', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/reddit', slug: 'reddit', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/blog', changeFrequency: 'daily', priority: 0.8 },
];

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [activeLanguages, publishedPosts, pageVisibility] = await Promise.all([
    getActiveLanguagesCached(),
    listBlogPosts({ publishedOnly: true }),
    getPageVisibilityMap(),
  ]);
  const entries: MetadataRoute.Sitemap = [];
  const lastModified = new Date();
  const activeRoutes = SITEMAP_ROUTES.filter((route) => {
    if (!route.slug || route.slug === 'home') return true;
    return isSubpageInSitemap(pageVisibility, route.slug);
  });

  for (const route of activeRoutes) {
    const languages: Record<string, string> = {};
    for (const lang of activeLanguages) {
      const prefix = lang.code === 'en' ? '' : `/${lang.code}`;
      languages[lang.hreflang] = buildCanonicalUrl(`${prefix}${route.subPath}` || '/');
    }
    languages['x-default'] = buildCanonicalUrl(route.subPath || '/');

    for (const lang of activeLanguages) {
      const prefix = lang.code === 'en' ? '' : `/${lang.code}`;
      entries.push({
        url: buildCanonicalUrl(`${prefix}${route.subPath}` || '/'),
        lastModified,
        changeFrequency: route.changeFrequency,
        priority: route.priority,
        alternates: { languages },
      });
    }
  }

  // Dynamically include every published blog post for active languages
  const activeLangCodes = new Set(activeLanguages.map((l) => l.code.toLowerCase()));
  for (const post of publishedPosts) {
    const langCode = post.languageCode.toLowerCase();
    if (!activeLangCodes.has(langCode)) continue;
    const prefix = langCode === 'en' ? '' : `/${langCode}`;
    entries.push({
      url: buildCanonicalUrl(`${prefix}/blog/${post.slug}`),
      lastModified: new Date(post.updatedAt || post.publishedAt),
      changeFrequency: 'weekly',
      priority: 0.7,
    });
  }

  return entries;
}

