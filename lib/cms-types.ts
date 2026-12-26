import { z } from 'zod';

export const PAGE_SLUGS = [
  'home',
  'facebook',
  'youtube',
  'instagram',
  'insta-audio',
  'instagram-photo-download',
  'instagram-story-downloader',
  'instagram-dp-downloader',
  'audiomack-downloader',
  'tiktok',
  'reddit',
  'youtube-transcript',
] as const;

export type CmsPageSlug = (typeof PAGE_SLUGS)[number];

export const MANAGED_SUBPAGE_SLUGS = [
  'facebook',
  'youtube',
  'instagram',
  'insta-audio',
  'instagram-photo-download',
  'instagram-story-downloader',
  'instagram-dp-downloader',
  'audiomack-downloader',
  'tiktok',
  'reddit',
  'youtube-transcript',
] as const;

export type CmsManagedSubpageSlug = (typeof MANAGED_SUBPAGE_SLUGS)[number];

export const PAGE_VISIBILITY_STATUSES = ['active', 'paused', 'draft'] as const;
export type PageVisibilityStatus = (typeof PAGE_VISIBILITY_STATUSES)[number];

export interface CmsPageVisibilityRecord {
  pageSlug: CmsManagedSubpageSlug;
  status: PageVisibilityStatus;
  updatedAt: string;
}

export type PageVisibilityMap = Record<CmsManagedSubpageSlug, PageVisibilityStatus>;

export const PLATFORM_KEYS = ['facebook', 'youtube', 'instagram', 'tiktok', 'reddit'] as const;
export type CmsPlatformKey = (typeof PLATFORM_KEYS)[number];

export interface CmsFeatureItem {
  title: string;
  description: string;
}

export interface CmsHowToStep {
  title: string;
  description: string;
}

export interface CmsFaqItem {
  question: string;
  answer: string;
}

export interface CmsLanguageRecord {
  id: string;
  code: string;
  name: string;
  nativeName: string;
  hreflang: string;
  direction: 'ltr' | 'rtl';
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
  updatedAt: string;
}

export interface CmsPageContentRecord {
  id: string;
  languageCode: string;
  pageSlug: CmsPageSlug;
  heroTitle: string;
  heroSubtitle: string;
  placeholder: string;
  featuresSubtitle: string;
  features: CmsFeatureItem[];
  guideBadge: string;
  guideTitle: string;
  guideParagraphs: string[];
  supportedFormats: string[];
  howToSteps: CmsHowToStep[];
  faqs: CmsFaqItem[];
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
  ogTitle: string;
  ogDescription: string;
  ogImageUrl: string;
  updatedAt: string;
}

export interface CmsDownloadLogRecord {
  id: string;
  platform: CmsPlatformKey;
  videoUrl: string;
  status: 'SUCCESS' | 'FAILED';
  errorMessage: string | null;
  errorCode: string | null;
  quality: string | null;
  locale: string;
  createdAt: string;
}

export interface CmsPlatformConfigRecord {
  platform: CmsPlatformKey;
  isEnabled: boolean;
  cookies: string;
  hasCookies?: boolean;
  proxyUrl: string;
  userAgent: string;
  statusNote: string;
  updatedAt: string;
}

export interface CmsGlobalSettingsRecord {
  siteName: string;
  logoUrl: string;
  faviconUrl: string;
  defaultOgImage: string;
  headScripts: string;
  bodyScripts: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  updatedAt: string;
}

export interface DashboardMetricsResponse {
  todayDownloads: number;
  totalDownloads: number;
  todayFailed: number;
  totalFailed: number;
  successRate: number;
  platformBreakdown: Array<{
    platform: CmsPlatformKey;
    label: string;
    total: number;
    today: number;
    success: number;
    failed: number;
    isEnabled: boolean;
  }>;
  failedLogs: CmsDownloadLogRecord[];
  recentLogs: CmsDownloadLogRecord[];
}

export const languageCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}(-[a-z]{2,4})?$/, 'Use a valid ISO code like en, bn, id, es, or pt-br'),
  name: z.string().trim().min(1).max(60),
  nativeName: z.string().trim().min(1).max(60),
  hreflang: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}(-[a-z]{2,4})?$/, 'Use a valid hreflang code'),
  direction: z.enum(['ltr', 'rtl']).default('ltr'),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(10),
});

export const languageUpdateSchema = z.object({
  code: z.string().trim().toLowerCase().min(2).max(12),
  name: z.string().trim().min(1).max(60).optional(),
  nativeName: z.string().trim().min(1).max(60).optional(),
  hreflang: z.string().trim().toLowerCase().min(2).max(12).optional(),
  direction: z.enum(['ltr', 'rtl']).optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

export const pageContentSaveSchema = z.object({
  languageCode: z.string().trim().toLowerCase().min(2).max(12),
  pageSlug: z.enum(PAGE_SLUGS),
  heroTitle: z.string().trim().min(1).max(200),
  heroSubtitle: z.string().trim().min(1).max(1200),
  placeholder: z.string().trim().min(1).max(240),
  featuresSubtitle: z.string().trim().max(500).default(''),
  features: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(120),
        description: z.string().trim().min(1).max(600),
      })
    )
    .max(6)
    .default([]),
  guideBadge: z.string().trim().max(120).default(''),
  guideTitle: z.string().trim().max(240).default(''),
  guideParagraphs: z.array(z.string().trim().min(1).max(2500)).max(10).default([]),
  supportedFormats: z.array(z.string().trim().min(1).max(240)).max(15).default([]),
  howToSteps: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(140),
        description: z.string().trim().min(1).max(600),
      })
    )
    .max(8)
    .default([]),
  faqs: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(280),
        answer: z.string().trim().min(1).max(1500),
      })
    )
    .max(20)
    .default([]),
  seoTitle: z.string().trim().min(1).max(180),
  seoDescription: z.string().trim().min(1).max(400),
  seoKeywords: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  ogTitle: z.string().trim().min(1).max(180),
  ogDescription: z.string().trim().min(1).max(400),
  ogImageUrl: z.string().trim().max(500).default('/og-image.png'),
});

export const platformConfigUpdateSchema = z.object({
  platform: z.enum(PLATFORM_KEYS),
  isEnabled: z.boolean(),
  cookies: z.string().max(50000).optional(),
  clearCookies: z.boolean().optional(),
  proxyUrl: z.string().trim().max(500).default(''),
  userAgent: z.string().trim().max(500).default(''),
  statusNote: z.string().trim().max(300).default(''),
});

export const globalSettingsUpdateSchema = z.object({
  siteName: z.string().trim().min(1).max(100),
  logoUrl: z.string().trim().min(1).max(500),
  faviconUrl: z.string().trim().min(1).max(500),
  defaultOgImage: z.string().trim().min(1).max(500),
  headScripts: z.string().max(30000).default(''),
  bodyScripts: z.string().max(30000).default(''),
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().trim().min(1).max(600),
});

export const BLOG_CATEGORIES = [
  'Facebook',
  'Instagram',
  'TikTok',
  'YouTube',
  'Reddit',
  'General',
] as const;

export type CmsBlogCategory = (typeof BLOG_CATEGORIES)[number] | string;

export interface CmsBlogPostRecord {
  id: string;
  title: string;
  slug: string;
  category: string;
  languageCode: string;
  metaDescription: string;
  coverImageUrl: string;
  content: string;
  isPublished: boolean;
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
}

export function sanitizeBlogSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);
}

export function isSafeHttpOrRelativeUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const safeCoverUrlSchema = z
  .string()
  .trim()
  .max(600)
  .default('')
  .refine(isSafeHttpOrRelativeUrl, {
    message: 'Cover Image URL must be a valid http(s) URL or a relative path starting with /',
  });

export const blogPostCreateSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Slug must be at least 2 characters')
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug can only contain lowercase letters, numbers, and hyphens'),
  category: z.string().trim().min(1, 'Category is required').max(40).default('General'),
  languageCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}(-[a-z]{2,4})?$/, 'Select a valid language code')
    .default('en'),
  metaDescription: z.string().trim().max(320).default(''),
  coverImageUrl: safeCoverUrlSchema,
  content: z.string().trim().min(10, 'Article content must be at least 10 characters').max(100000),
  isPublished: z.boolean().default(true),
});

export const blogPostUpdateSchema = z.object({
  id: z.string().trim().min(1, 'Post ID is required'),
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200).optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Slug must be at least 2 characters')
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug can only contain lowercase letters, numbers, and hyphens')
    .optional(),
  category: z.string().trim().min(1).max(40).optional(),
  languageCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}(-[a-z]{2,4})?$/, 'Select a valid language code')
    .optional(),
  metaDescription: z.string().trim().max(320).optional(),
  coverImageUrl: safeCoverUrlSchema.optional(),
  content: z.string().trim().min(10, 'Article content must be at least 10 characters').max(100000).optional(),
  isPublished: z.boolean().optional(),
});

export const pageVisibilityUpdateSchema = z.object({
  pageSlug: z.enum(MANAGED_SUBPAGE_SLUGS),
  status: z.enum(PAGE_VISIBILITY_STATUSES),
});

export const pageVisibilityBulkUpdateSchema = z.object({
  updates: z.array(pageVisibilityUpdateSchema).min(1).max(MANAGED_SUBPAGE_SLUGS.length),
});
