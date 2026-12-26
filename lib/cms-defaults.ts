import {
  CmsBlogPostRecord,
  CmsGlobalSettingsRecord,
  CmsLanguageRecord,
  CmsPageContentRecord,
  CmsPageSlug,
  CmsPageVisibilityRecord,
  CmsPlatformConfigRecord,
  MANAGED_SUBPAGE_SLUGS,
  PAGE_SLUGS,
  PLATFORM_KEYS,
} from './cms-types';
import { getDefaultPageVisibilityStatus } from './page-visibility';
import {
  HOME_PLATFORM_CONFIG,
  INSTA_AUDIO_PLATFORM_CONFIG,
  INSTAGRAM_PHOTO_PLATFORM_CONFIG,
  INSTAGRAM_STORY_PLATFORM_CONFIG,
  INSTAGRAM_DP_PLATFORM_CONFIG,
  AUDIOMACK_PLATFORM_CONFIG,
  PLATFORMS,
  PagePlatform,
} from './platforms';
import { BN_PLATFORM_COPY } from './platforms-bn';
import { OG_IMAGE_URL, SEO_DATA, SITE_URL, TRANSCRIPT_SEO } from './seo-data';
import { getBnSeoData, getBnTranscriptSeo } from './seo-data-bn';

export function buildDefaultLanguages(): CmsLanguageRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'lang-en',
      code: 'en',
      name: 'English',
      nativeName: 'English',
      hreflang: 'en',
      direction: 'ltr',
      isDefault: true,
      isActive: true,
      sortOrder: 0,
      updatedAt: now,
    },
    {
      id: 'lang-bn',
      code: 'bn',
      name: 'Bengali',
      nativeName: 'বাংলা',
      hreflang: 'bn',
      direction: 'ltr',
      isDefault: false,
      isActive: true,
      sortOrder: 1,
      updatedAt: now,
    },
  ];
}

export function buildDefaultPageContent(
  languageCode: string,
  pageSlug: CmsPageSlug
): CmsPageContentRecord {
  const now = new Date().toISOString();
  const bnSeoMap = getBnSeoData(SITE_URL);
  const bnTranscript = getBnTranscriptSeo(SITE_URL);

  if (pageSlug === 'youtube-transcript') {
    const isBn = languageCode === 'bn';
    const base = isBn ? bnTranscript : TRANSCRIPT_SEO;
    return {
      id: `content-${languageCode}-${pageSlug}`,
      languageCode,
      pageSlug,
      heroTitle: isBn
        ? 'ইউটিউব ভিডিও ট্রান্সক্রিপ্ট ও সাবটাইটেল ডাউনলোডার'
        : 'YouTube Transcript & Subtitle Downloader',
      heroSubtitle: isBn
        ? 'যেকোনো পাবলিক ইউটিউব ভিডিও বা শর্টস থেকে টাইমস্ট্যাম্পসহ ট্রান্সক্রিপ্ট বের করুন, ৪০+ ভাষায় অনুবাদ করুন এবং TXT, SRT, VTT, PDF বা CSV ফরম্যাটে সেভ করুন।'
        : 'Extract time-synced transcripts from any public YouTube video or Short, translate into 40+ languages, and export as TXT, SRT, VTT, PDF, or CSV.',
      placeholder: isBn
        ? 'ইউটিউব ভিডিও বা শর্টস লিংক এখানে পেস্ট করুন...'
        : 'Paste YouTube video or Shorts URL here...',
      featuresSubtitle: base.description,
      features: [],
      guideBadge: isBn ? 'ইউটিউব ট্রান্সক্রিপ্ট টুল' : 'YouTube Transcript Extractor',
      guideTitle: base.title,
      guideParagraphs: [],
      supportedFormats: ['TXT', 'SRT', 'VTT', 'PDF', 'CSV'],
      howToSteps: base.howToSteps,
      faqs: base.faqs,
      seoTitle: base.title,
      seoDescription: base.description,
      seoKeywords: isBn
        ? bnTranscript.keywords
        : ['YouTube transcript downloader', 'YouTube subtitle extractor', 'SRT VTT TXT export'],
      ogTitle: base.ogTitle,
      ogDescription: base.ogDescription,
      ogImageUrl: OG_IMAGE_URL,
      updatedAt: now,
    };
  }

  const platformKey = pageSlug as PagePlatform;
  const enPlatform =
    platformKey === 'home'
      ? HOME_PLATFORM_CONFIG
      : platformKey === 'insta-audio'
      ? INSTA_AUDIO_PLATFORM_CONFIG
      : platformKey === 'instagram-photo-download'
      ? INSTAGRAM_PHOTO_PLATFORM_CONFIG
      : platformKey === 'instagram-story-downloader'
      ? INSTAGRAM_STORY_PLATFORM_CONFIG
      : platformKey === 'instagram-dp-downloader'
      ? INSTAGRAM_DP_PLATFORM_CONFIG
      : platformKey === 'audiomack-downloader'
      ? AUDIOMACK_PLATFORM_CONFIG
      : PLATFORMS[platformKey] || HOME_PLATFORM_CONFIG;
  const isBn = languageCode === 'bn';
  const seoSource = isBn
    ? bnSeoMap[platformKey] || bnSeoMap.home
    : SEO_DATA[platformKey] || SEO_DATA.home;
  const bnCopy = BN_PLATFORM_COPY[platformKey] || BN_PLATFORM_COPY.home;

  return {
    id: `content-${languageCode}-${pageSlug}`,
    languageCode,
    pageSlug,
    heroTitle: isBn ? bnCopy.heroTitle : enPlatform.heroTitle,
    heroSubtitle: isBn ? bnCopy.heroSubtitle : enPlatform.heroSubtitle,
    placeholder: isBn ? bnCopy.placeholder : enPlatform.placeholder,
    featuresSubtitle: seoSource.featuresSubtitle,
    features: seoSource.features.map((f) => ({ ...f })),
    guideBadge: seoSource.guideBadge,
    guideTitle: seoSource.guideTitle,
    guideParagraphs: [...seoSource.guideParagraphs],
    supportedFormats: [...seoSource.supportedFormats],
    howToSteps: seoSource.howToSteps.map((s) => ({ ...s })),
    faqs: seoSource.faqs.map((f) => ({ ...f })),
    seoTitle: seoSource.title,
    seoDescription: seoSource.description,
    seoKeywords: [...seoSource.keywords],
    ogTitle: seoSource.ogTitle,
    ogDescription: seoSource.ogDescription,
    ogImageUrl: OG_IMAGE_URL,
    updatedAt: now,
  };
}

export function buildAllDefaultContents(): CmsPageContentRecord[] {
  const list: CmsPageContentRecord[] = [];
  for (const lang of ['en', 'bn']) {
    for (const slug of PAGE_SLUGS) {
      list.push(buildDefaultPageContent(lang, slug));
    }
  }
  return list;
}

export function buildDefaultPlatformConfigs(): CmsPlatformConfigRecord[] {
  const now = new Date().toISOString();
  return PLATFORM_KEYS.map((platform) => ({
    platform,
    isEnabled: true,
    cookies: '',
    hasCookies: false,
    proxyUrl: '',
    userAgent: '',
    statusNote: '',
    updatedAt: now,
  }));
}

export function buildDefaultGlobalSettings(): CmsGlobalSettingsRecord {
  return {
    siteName: 'Save Vibe',
    logoUrl: '/favicons/search-logo-96.png',
    faviconUrl: '/favicon.ico',
    defaultOgImage: OG_IMAGE_URL,
    headScripts: '',
    bodyScripts: '',
    maintenanceMode: false,
    maintenanceMessage:
      'Save Vibe is currently undergoing scheduled maintenance for faster downloads. Please check back in a few minutes.',
    updatedAt: new Date().toISOString(),
  };
}

export function buildDefaultBlogPosts(): CmsBlogPostRecord[] {
  const firstDate = '2026-12-10T10:00:00.000Z';
  const secondDate = '2026-12-15T14:30:00.000Z';

  return [
    {
      id: 'blog-sample-fb-hd-en',
      title: 'How to Download Facebook Videos & Reels in Full HD 1080p',
      slug: 'how-to-download-facebook-videos-reels-full-hd',
      category: 'Facebook',
      languageCode: 'en',
      metaDescription:
        'Learn how to save public Facebook Watch videos and Reels in crisp 1080p HD MP4 or MP3 audio on iPhone, Android, and desktop using Save Vibe with zero login.',
      coverImageUrl: '/images/blog/facebook-hd-guide.jpg',
      content: `Saving a memorable Facebook Reel, tutorial, or Watch clip for offline viewing does not require installing sketchy browser extensions or signing into third-party apps. With **Save Vibe**, you can fetch clean MP4 video streams directly in your browser.

## Why Quality Matters When Saving Facebook Reels

Facebook encodes public videos into multiple adaptive streams—often separating high-definition 1080p video from its audio track. Basic downloaders grab the lower-resolution 360p fallback, which looks blurry on modern phone screens and laptops.

Save Vibe automatically inspects the available HD and SD tracks so you can pick the sharpest MP4 resolution available or extract just the audio as an MP3 file.

## Step-by-Step Guide (Mobile & Desktop)

1. **Copy the video link** — Open Facebook, tap the **Share** button on any public video or Reel, and choose **Copy link**.
2. **Open Save Vibe** — Visit the [Facebook Video Downloader](/facebook) page in Chrome, Safari, or Edge.
3. **Paste & Fetch** — Paste the URL into the input box and click **Download**.
4. **Pick Your Quality** — Choose **1080p Full HD**, **720p HD**, or **MP3 Audio** and save directly to your device gallery or Downloads folder.

> Tip: Make sure the video privacy setting is **Public**. Private group videos or friends-only posts cannot be accessed without authentication, and Save Vibe respects user privacy by never asking for your Facebook credentials.

## Best Practices for Offline Viewing

- **Use Wi-Fi for 1080p clips** to keep mobile data usage low on long Watch episodes.
- **Check your Downloads folder** on Android or the **Files app** on iOS Safari if a saved video does not immediately appear in Photos.
- **Respect creators** by keeping saved videos strictly for personal offline playback or fair-use reference.

Want to save short-form clips from other networks too? Try our [Instagram Reels Downloader](/instagram) or [TikTok Downloader](/tiktok) with the exact same one-click workflow.`,
      isPublished: true,
      publishedAt: secondDate,
      createdAt: secondDate,
      updatedAt: secondDate,
    },
    {
      id: 'blog-sample-ig-reels-bn',
      title: 'ইনস্টাগ্রাম রিলস ও ভিডিও HD কোয়ালিটিতে ডাউনলোড করার সহজ উপায়',
      slug: 'instagram-reels-video-download-hd-guide',
      category: 'Instagram',
      languageCode: 'bn',
      metaDescription:
        'কোনো অ্যাপ বা লগইন ছাড়াই Save Vibe ব্যবহার করে মোবাইল ও কম্পিউটারে ইনস্টাগ্রাম রিলস ও ভিডিও ফুল HD MP4 ফরম্যাটে ডাউনলোড করার সম্পূর্ণ গাইড।',
      coverImageUrl: '/images/blog/instagram-reels-guide.jpg',
      content: `ইনস্টাগ্রামে প্রতিদিন অসংখ্য দারুণ রিলস (Reels), টিউটোরিয়াল ও ক্রিয়েটিভ ভিডিও শেয়ার করা হয়। কিন্তু অনেক সময় অফলাইনে দেখার জন্য বা রেফারেন্স হিসেবে সেভ করে রাখার সরাসরি কোনো অপশন ইনস্টাগ্রাম অ্যাপে থাকে না। **Save Vibe** ব্যবহার করে আপনি কোনো আলাদা অ্যাপ বা লগইন ছাড়াই মাত্র কয়েক সেকেন্ডে ফুল HD কোয়ালিটিতে ইনস্টাগ্রাম রিলস ডাউনলোড করতে পারবেন।

## কেন Save Vibe ব্যবহার করবেন?

- **কোনো লগইন বা অ্যাকাউন্ট লাগবে না** — আপনার ইনস্টাগ্রাম পাসওয়ার্ড কখনোই শেয়ার করতে হবে না।
- **ওয়াটারমার্ক ছাড়া অরিজিনাল কোয়ালিটি** — সরাসরি অরিজিনাল MP4 রেজোলিউশনে ভিডিও সেভ হয়।
- **সব ডিভাইসে কাজ করে** — অ্যান্ড্রয়েড, আইফোন (Safari) ও কম্পিউটারের যেকোনো ব্রাউজারে সমান দ্রুতগতিতে চলে।

## ধাপে ধাপে ডাউনলোড করার নিয়ম

1. **লিংক কপি করুন** — ইনস্টাগ্রাম অ্যাপ বা ওয়েবসাইটে গিয়ে পছন্দের পাবলিক রিলস বা ভিডিওর **Share (শেয়ার)** আইকনে ট্যাপ করে **Copy link** সিলেক্ট করুন।
2. **Save Vibe ওপেন করুন** — আমাদের [ইনস্টাগ্রাম ভিডিও ডাউনলোডার](/bn/instagram) পেজে যান।
3. **লিংক পেস্ট করুন** — ইনপুট বক্সে কপি করা লিংকটি পেস্ট করে **ডাউনলোড** বাটনে ক্লিক করুন।
4. **ফরম্যাট বেছে নিন** — মুহূর্তেই ভিডিও প্রিভিউ ও HD MP4 ডাউনলোড অপশন চলে আসবে, ট্যাপ করে সরাসরি গ্যালারিতে সেভ করে নিন।

> গুরুত্বপূর্ণ তথ্য: শুধুমাত্র **Public (পাবলিক)** অ্যাকাউন্টের রিলস ও ভিডিও ডাউনলোড করা যায়। প্রাইভেট অ্যাকাউন্টের কনটেন্ট ডাউনলোড করার চেষ্টা করলে সেটি কাজ করবে না।

## আরও প্ল্যাটফর্ম সাপোর্ট

শুধু ইনস্টাগ্রাম নয়, একই পদ্ধতিতে আপনি Save Vibe দিয়ে [ফেসবুক ভিডিও](/bn/facebook) এবং [টিকটক ভিডিও](/bn/tiktok)-ও একদম ফ্রিতে ডাউনলোড করতে পারবেন।`,
      isPublished: true,
      publishedAt: firstDate,
      createdAt: firstDate,
      updatedAt: firstDate,
    },
  ];
}

export function buildDefaultPageVisibility(): CmsPageVisibilityRecord[] {
  const now = new Date().toISOString();
  return MANAGED_SUBPAGE_SLUGS.map((pageSlug) => ({
    pageSlug,
    status: getDefaultPageVisibilityStatus(pageSlug),
    updatedAt: now,
  }));
}
