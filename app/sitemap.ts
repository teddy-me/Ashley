import { MetadataRoute } from 'next';
import { buildCanonicalUrl } from '@/lib/seo-data';
import { getActiveLanguagesCached, listBlogPosts } from '@/lib/cms-store';
import { isYouTubeDownloaderEnabled } from '@/lib/feature-flags';

interface RouteTemplate {
  subPath: string;
  changeFrequency: 'daily' | 'weekly' | 'monthly';
  priority: number;
}

const SITEMAP_ROUTES: RouteTemplate[] = [
  { subPath: '', changeFrequency: 'daily', priority: 1.0 },
  { subPath: '/facebook', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/youtube', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/youtube-transcript', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/instagram', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/insta-audio', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/instagram-photo-download', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/instagram-story-downloader', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/instagram-dp-downloader', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/audiomack-downloader', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/tiktok', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/reddit', changeFrequency: 'daily', priority: 0.9 },
  { subPath: '/blog', changeFrequency: 'daily', priority: 0.8 },
];

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [activeLanguages, publishedPosts] = await Promise.all([
    getActiveLanguagesCached(),
    listBlogPosts({ publishedOnly: true }),
  ]);
  const entries: MetadataRoute.Sitemap = [];
  const lastModified = new Date();
  const youtubeEnabled = isYouTubeDownloaderEnabled();
  const activeRoutes = youtubeEnabled
    ? SITEMAP_ROUTES
    : SITEMAP_ROUTES.filter((route) => route.subPath !== '/youtube');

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

