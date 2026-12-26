import type { CmsManagedSubpageSlug, PageVisibilityStatus } from './cms-types';
import { isYouTubeDownloaderEnabled } from './feature-flags';

export const PAUSED_MAINTENANCE_MESSAGE =
  'This service is temporarily unavailable due to maintenance. Please check back later.';

export const DRAFT_UNAVAILABLE_MESSAGE = 'This service is currently unavailable.';

export interface ManagedSubpageMeta {
  slug: CmsManagedSubpageSlug;
  label: string;
  path: string;
  category: 'Video Downloaders' | 'Instagram Suite' | 'Audio & Tools';
  description: string;
  apiHint: string;
}

export const MANAGED_SUBPAGES_META: ReadonlyArray<ManagedSubpageMeta> = [
  {
    slug: 'facebook',
    label: 'Facebook Video Downloader',
    path: '/facebook',
    category: 'Video Downloaders',
    description: 'Public Facebook videos, Watch clips, and Reels in HD MP4 / MP3.',
    apiHint: '/api/fetch-video (facebook)',
  },
  {
    slug: 'youtube',
    label: 'YouTube Video Downloader',
    path: '/youtube',
    category: 'Video Downloaders',
    description: 'YouTube videos, Shorts, and audio extraction.',
    apiHint: '/api/fetch-video (youtube), /api/download',
  },
  {
    slug: 'tiktok',
    label: 'TikTok Video Downloader',
    path: '/tiktok',
    category: 'Video Downloaders',
    description: 'Watermark-free TikTok videos in HD and standard MP4.',
    apiHint: '/api/fetch-video (tiktok)',
  },
  {
    slug: 'reddit',
    label: 'Reddit Video Downloader',
    path: '/reddit',
    category: 'Video Downloaders',
    description: 'Merged v.redd.it video + audio HD MP4 and GIF downloads.',
    apiHint: '/api/fetch-video (reddit)',
  },
  {
    slug: 'instagram',
    label: 'Instagram Video & Reels',
    path: '/instagram',
    category: 'Instagram Suite',
    description: 'Instagram Reels, IGTV, and video posts in HD.',
    apiHint: '/api/fetch-video (instagram)',
  },
  {
    slug: 'insta-audio',
    label: 'Instagram Audio Downloader',
    path: '/insta-audio',
    category: 'Instagram Suite',
    description: 'Extract MP3 / M4A audio from Instagram Reels and posts.',
    apiHint: '/api/fetch-video (insta-audio)',
  },
  {
    slug: 'instagram-photo-download',
    label: 'Instagram Photo Downloader',
    path: '/instagram-photo-download',
    category: 'Instagram Suite',
    description: 'Single photos and multi-slide carousel ZIP downloads.',
    apiHint: '/api/instagram-photos',
  },
  {
    slug: 'instagram-story-downloader',
    label: 'Instagram Story Downloader',
    path: '/instagram-story-downloader',
    category: 'Instagram Suite',
    description: 'Public Instagram Stories and Highlights downloader.',
    apiHint: '/api/instagram-stories',
  },
  {
    slug: 'instagram-dp-downloader',
    label: 'Instagram DP Downloader 4K',
    path: '/instagram-dp-downloader',
    category: 'Instagram Suite',
    description: 'Full-size HD Instagram profile picture viewer & downloader.',
    apiHint: '/api/instagram-dp',
  },
  {
    slug: 'audiomack-downloader',
    label: 'Audiomack MP3 Downloader',
    path: '/audiomack-downloader',
    category: 'Audio & Tools',
    description: 'Audiomack song, album, and playlist MP3 downloader.',
    apiHint: '/api/audiomack',
  },
  {
    slug: 'youtube-transcript',
    label: 'YouTube Transcript Downloader',
    path: '/youtube-transcript',
    category: 'Audio & Tools',
    description: 'Extract, translate, and export captions (TXT, SRT, VTT, PDF, CSV).',
    apiHint: '/api/youtube-transcript, /api/translate-transcript',
  },
];

export function getDefaultPageVisibilityStatus(
  slug: CmsManagedSubpageSlug
): PageVisibilityStatus {
  if (slug === 'youtube') {
    return isYouTubeDownloaderEnabled() ? 'active' : 'draft';
  }
  return 'active';
}

export function getStatusFromMap(
  map: Partial<Record<CmsManagedSubpageSlug, PageVisibilityStatus>> | undefined | null,
  slug: string
): PageVisibilityStatus {
  if (slug === 'home') return 'active';
  const meta = MANAGED_SUBPAGES_META.find((m) => m.slug === slug);
  if (!meta) return 'active';
  const val = map?.[meta.slug];
  if (val === 'active' || val === 'paused' || val === 'draft') {
    return val;
  }
  return getDefaultPageVisibilityStatus(meta.slug);
}

/**
 * Only `active` pages appear on the homepage, header nav, 3-line menu, and footer.
 */
export function isSubpageVisibleInNav(
  map: Partial<Record<CmsManagedSubpageSlug, PageVisibilityStatus>> | undefined | null,
  slug: string
): boolean {
  return getStatusFromMap(map, slug) === 'active';
}

/**
 * Both `active` and `paused` pages stay in sitemap.xml (SEO-safe soft hide).
 * `draft` pages are strictly excluded from sitemap.xml.
 */
export function isSubpageInSitemap(
  map: Partial<Record<CmsManagedSubpageSlug, PageVisibilityStatus>> | undefined | null,
  slug: string
): boolean {
  return getStatusFromMap(map, slug) !== 'draft';
}
