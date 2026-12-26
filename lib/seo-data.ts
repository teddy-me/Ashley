import type { Metadata } from 'next';
import { PLATFORMS, PagePlatform } from './platforms';
import type { Locale } from './i18n';
import {
  getBnSeoData,
  getBnTranscriptSeo,
  type BanglaPlatformSeoConfig,
  type TranscriptSeoBnConfig,
} from './seo-data-bn';
import { isYouTubeDownloaderEnabled } from './feature-flags';

const DEFAULT_SITE_URL = 'https://savevibe.bond';

function normalizeSiteUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, '').trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null' || trimmed === '/') {
    return null;
  }
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export const SITE_URL =
  normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL) || DEFAULT_SITE_URL;

export const OG_IMAGE_URL = `${SITE_URL}/og-image.png`;

export function getMetadataBase(): URL {
  try {
    return new URL(SITE_URL);
  } catch {
    return new URL(DEFAULT_SITE_URL);
  }
}

export function ensureBrandInTitle(rawTitle: string, siteName: string = 'Save Vibe'): string {
  const title = (rawTitle || '').trim();
  const brand = (siteName || 'Save Vibe').trim();
  if (!title) return brand;
  const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`\\b${escaped}\\b`, 'i').test(title)) {
    return title;
  }
  return `${title} | ${brand}`;
}

const OG_LOCALE_MAP: Record<string, string> = {
  en: 'en_US',
  bn: 'bn_BD',
  hi: 'hi_IN',
  ur: 'ur_PK',
  ar: 'ar_SA',
  es: 'es_ES',
  fr: 'fr_FR',
  de: 'de_DE',
  pt: 'pt_BR',
  id: 'id_ID',
  ms: 'ms_MY',
  vi: 'vi_VN',
  th: 'th_TH',
  tr: 'tr_TR',
  ru: 'ru_RU',
  ja: 'ja_JP',
  ko: 'ko_KR',
  zh: 'zh_CN',
};

export function mapOgLocale(langCode: string): string {
  const code = (langCode || 'en').trim().toLowerCase();
  if (OG_LOCALE_MAP[code]) return OG_LOCALE_MAP[code];
  const base = code.split('-')[0];
  if (OG_LOCALE_MAP[base]) return OG_LOCALE_MAP[base];
  if (/^[a-z]{2}-[a-z]{2}$/.test(code)) {
    const [lang, region] = code.split('-');
    return `${lang}_${region.toUpperCase()}`;
  }
  return 'en_US';
}

export function buildCanonicalUrl(path: string): string {
  const clean = !path || path === '/' ? '/' : path.startsWith('/') ? path.replace(/\/+$/, '') : `/${path.replace(/\/+$/, '')}`;
  return clean === '/' ? `${SITE_URL}/` : `${SITE_URL}${clean}`;
}

/**
 * Extracts Google/Bing/Yandex verification tokens from admin-configured headScripts
 * so Next.js renders them in initial SSR HTML (instead of only client-side useEffect).
 */
export function extractVerificationMeta(headScripts?: string): NonNullable<Metadata['verification']> | undefined {
  if (!headScripts || !headScripts.trim()) return undefined;
  const metaRegex = /<meta\s+[^>]*>/gi;
  const attrRegex = /([a-zA-Z0-9:-]+)\s*=\s*["']([^"']*)["']/g;

  const google: string[] = [];
  const yandex: string[] = [];
  const other: Record<string, string[]> = {};

  let match: RegExpExecArray | null;
  while ((match = metaRegex.exec(headScripts)) !== null) {
    const tag = match[0];
    const attrs: Record<string, string> = {};
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRegex.exec(tag)) !== null) {
      attrs[attrMatch[1].toLowerCase()] = attrMatch[2];
    }
    const name = attrs['name']?.toLowerCase();
    const content = attrs['content']?.trim();
    if (!name || !content) continue;

    if (name === 'google-site-verification') {
      google.push(content);
    } else if (name === 'yandex-verification') {
      yandex.push(content);
    } else if (name === 'msvalidate.01' || name === 'facebook-domain-verification' || name === 'p:domain_verify') {
      other[name] = other[name] ? [...other[name], content] : [content];
    }
  }

  if (google.length === 0 && yandex.length === 0 && Object.keys(other).length === 0) {
    return undefined;
  }

  return {
    ...(google.length > 0 ? { google } : {}),
    ...(yandex.length > 0 ? { yandex } : {}),
    ...(Object.keys(other).length > 0 ? { other } : {}),
  };
}

export const BRAND_ICONS: Metadata['icons'] = {
  icon: [
    { url: '/favicons/search-logo-96.png', sizes: '96x96', type: 'image/png' },
    { url: '/favicons/search-logo-192.png', sizes: '192x192', type: 'image/png' },
  ],
  shortcut: '/favicon.ico',
  apple: '/favicons/apple-touch-icon.png',
};

export interface FAQItem {
  question: string;
  answer: string;
}

export interface FeatureItem {
  title: string;
  description: string;
}

export interface HowToStepItem {
  title: string;
  description: string;
}

export interface PlatformSeoConfig {
  title: string;
  description: string;
  canonicalUrl: string;
  keywords: string[];
  ogTitle: string;
  ogDescription: string;
  featuresSubtitle: string;
  features: [FeatureItem, FeatureItem, FeatureItem];
  guideBadge: string;
  guideTitle: string;
  guideParagraphs: string[];
  supportedFormats: string[];
  howToSteps: [HowToStepItem, HowToStepItem, HowToStepItem];
  faqs: FAQItem[];
}

const YT_ENABLED = isYouTubeDownloaderEnabled();

export const SEO_DATA: Record<PagePlatform, PlatformSeoConfig> = {
  home: {
    title: 'Save Vibe - Free Social Media Video Downloader Online',
    description:
      'Save Vibe is a free all-in-one online social media video downloader. Save public HD MP4 videos or MP3 audio cleanly with no ads or login.',
    canonicalUrl: `${SITE_URL}/`,
    keywords: [
      'Save Vibe',
      'SaveVibe',
      'all-in-one video downloader',
      'social media video downloader',
      'online video downloader',
      'free HD MP4 downloader',
      'web video saver',
      'social video to MP3',
    ],
    ogTitle: 'Save Vibe - Free Social Media Video Downloader Online',
    ogDescription:
      'One clean, ad-free hub to save public social media videos in HD MP4 or MP3 audio online. Pick a dedicated platform tool or paste any link.',
    featuresSubtitle:
      'One unified platform built to detect links automatically and deliver fast, clean media downloads',
    features: [
      {
        title: 'Smart Auto-Detection',
        description: YT_ENABLED
          ? 'Paste any public link from Facebook, YouTube, Instagram, TikTok, or Reddit and Save Vibe automatically recognizes the source and prepares downloadable streams.'
          : 'Paste any public link from Facebook, Instagram, TikTok, or Reddit and Save Vibe automatically recognizes the source and prepares downloadable streams.',
      },
      {
        title: 'Full HD MP4 & MP3',
        description:
          'Choose from crisp 1080p Full HD, 720p HD, standard MP4, watermark-free TikTok downloads, Reddit videos with merged audio, or extracted MP3 audio tracks in a single click.',
      },
      {
        title: 'Private & Ad-Free Utility',
        description:
          'Save Vibe runs directly in your web browser over encrypted HTTPS connections with zero pop-up ads, zero software installs, and zero URL logging.',
      },
    ],
    guideBadge: 'All-in-One Media Saver',
    guideTitle: 'Why Creators and Everyday Users Choose Save Vibe',
    guideParagraphs: [
      YT_ENABLED
        ? 'Save Vibe (SaveVibe) brings dedicated social video downloaders for Facebook, YouTube, Instagram, TikTok, and Reddit together with a live YouTube transcript extractor inside one fast, clutter-free web application. Instead of jumping between sketchy pop-up sites for each network, you can paste any public video URL right here or switch to a specialized platform tool from the top menu.'
        : 'Save Vibe (SaveVibe) brings dedicated social video downloaders for Facebook, Instagram, TikTok, and Reddit together with a live YouTube transcript extractor inside one fast, clutter-free web application. Instead of jumping between sketchy pop-up sites for each network, you can paste any public video URL right here or switch to a specialized platform tool from the top menu.',
      YT_ENABLED
        ? 'Our server-side extraction pipeline parses public video metadata and streams directly from content delivery networks, preserving original resolution, frame rate, and clear stereo audio. For high-definition YouTube and Reddit videos that separate video and audio tracks, Save Vibe safely merges them so your final MP4 plays with full sound on iPhone, Android, Windows, and macOS.'
        : 'Our server-side extraction pipeline parses public video metadata and streams directly from content delivery networks, preserving original resolution, frame rate, and clear stereo audio. For high-definition Reddit videos that separate video and audio tracks, Save Vibe safely merges them so your final MP4 plays with full sound on iPhone, Android, Windows, and macOS.',
      'Everything works 100% online without browser extensions, desktop software, or account logins. Whether you are archiving educational clips, saving viral Reels or Reddit posts for offline viewing, backing up your own content, or extracting clean MP3 audio, Save Vibe keeps your downloads fast, reliable, and strictly private.',
    ],
    supportedFormats: [
      'MP4 Video (4K, 1080p Full HD, 720p HD, 480p SD)',
      'TikTok Watermark-Free HD & Standard MP4',
      'Reddit v.redd.it Video + Audio Merged MP4',
      'MP3 & M4A Audio Extraction',
      YT_ENABLED
        ? 'YouTube Shorts, Instagram Reels & Facebook Watch Clips'
        : 'Instagram Reels, TikTok Clips & Facebook Watch Videos',
      'YouTube Time-Synced Captions (TXT, SRT, VTT, PDF, CSV)',
    ],
    howToSteps: [
      {
        title: 'Copy Any Public Video Link',
        description: YT_ENABLED
          ? 'Open Facebook, YouTube, Instagram, TikTok, or Reddit and copy the share link of the public video, Reel, Post, or Short you want to save.'
          : 'Open Facebook, Instagram, TikTok, or Reddit and copy the share link of the public video, Reel, or Post you want to save.',
      },
      {
        title: 'Paste URL Into Save Vibe',
        description:
          'Paste the copied link into the Save Vibe search bar above and click Download. Our system automatically detects the platform.',
      },
      {
        title: 'Pick Format & Save File',
        description:
          'Preview the video details, choose your preferred HD MP4 resolution or MP3 audio option, and save the file directly to your device.',
      },
    ],
    faqs: [
      {
        question: 'Which platforms does Save Vibe support?',
        answer: YT_ENABLED
          ? 'Save Vibe supports public videos from Facebook (Reels, Watch, and feed posts), YouTube (standard videos, Shorts, and transcripts), Instagram (Reels, IGTV, and video posts), TikTok (watermark-free HD and Standard MP4), and Reddit (v.redd.it videos with audio, redd.it, and GIFs).'
          : 'Save Vibe supports public videos from Facebook (Reels, Watch, and feed posts), Instagram (Reels, IGTV, and video posts), TikTok (watermark-free HD and Standard MP4), and Reddit (v.redd.it videos with audio, redd.it, and GIFs), plus our dedicated YouTube Transcript extractor.',
      },
      {
        question: 'Is Save Vibe completely free and safe to use?',
        answer:
          'Yes. Save Vibe is 100% free with unlimited downloads, no registration, no pop-up ads, and HTTPS-encrypted connections. We never store the links you paste or track personal accounts.',
      },
      {
        question: 'Does Save Vibe work on iPhone, Android, and desktop?',
        answer:
          'Yes! Save Vibe works natively in Safari, Chrome, Edge, and Firefox across iOS, Android, Windows, and macOS without installing any app or browser extension.',
      },
      {
        question: 'Can I download private or copyrighted content?',
        answer:
          'No. Save Vibe only accesses publicly available video streams and is intended strictly for personal offline archiving of content you own or have permission to save.',
      },
    ],
  },
  facebook: {
    title: 'Facebook Video Downloader - Save FB Reels & Videos HD',
    description:
      'Download Facebook videos, reels, and watch clips in 1080p Full HD & MP3. Free, fast, and secure online FB downloader with no login required.',
    canonicalUrl: `${SITE_URL}/facebook`,
    keywords: [
      'Facebook video downloader',
      'Download FB videos HD',
      'Facebook reels downloader',
      'Free Facebook video saver',
      'FB video to MP4',
      'Facebook Watch downloader 1080p',
    ],
    ogTitle: 'Facebook Video Downloader - Save FB Reels & Videos HD | Save Vibe',
    ogDescription:
      'Effortlessly download public Facebook videos, Reels, and Watch clips in Full HD MP4 or MP3 with Save Vibe. Free, fast, and zero software installation.',
    featuresSubtitle:
      'Built for fast, reliable Facebook Watch, Reels, and public feed video downloads in full clarity',
    features: [
      {
        title: '1080p Full HD & SD',
        description:
          'Save public Facebook Watch videos, Reels, and live replay clips in crisp 1080p Full HD or lightweight 720p/480p MP4 depending on your storage needs.',
      },
      {
        title: 'Fast CDN Proxy Streaming',
        description:
          'Save Vibe streams Facebook media directly through a secure download proxy with proper filenames so files save cleanly instead of opening in a dead tab.',
      },
      {
        title: 'No Facebook Login Needed',
        description:
          'Keep your Facebook account completely separate. Paste any public fb.watch or facebook.com link anonymously without cookies or third-party permissions.',
      },
    ],
    guideBadge: 'Facebook Media Guide',
    guideTitle: 'Save Facebook Videos, Reels & Watch Clips Effortlessly',
    guideParagraphs: [
      'The Save Vibe Facebook Video Downloader is built to handle every public Facebook video format, including standard timeline uploads, Facebook Reels, Facebook Watch episodes, and short fb.watch share links. Whether you are saving a cooking tutorial, an educational talk, or your own archived page clip, our parser extracts both high-definition MP4 streams and audio-only tracks cleanly.',
      'Unlike desktop extensions that slow down your browser or mobile apps packed with intrusive ads, Save Vibe works straight inside Chrome, Safari, or Firefox. Once you click Download, our server proxy attaches clean download headers so iOS, Android, Windows, and Mac browsers save the MP4 file directly into your Downloads folder or gallery.',
      'Because we strictly respect user privacy and platform rules, Save Vibe only works with publicly accessible Facebook posts. Private group videos or friends-only uploads are intentionally blocked to protect creator privacy.',
    ],
    supportedFormats: [
      'facebook.com/watch & fb.watch short links',
      'Facebook Reels (facebook.com/reel/...)',
      'Public Facebook Page & Profile video posts',
      '1080p Full HD, 720p HD, and Standard MP4',
      'Audio-only MP3/M4A extraction',
    ],
    howToSteps: [
      {
        title: 'Copy Facebook Video Link',
        description:
          'Open the Facebook app or website, tap Share on the public video or Reel, and select Copy Link.',
      },
      {
        title: 'Paste Link in Save Vibe',
        description:
          'Paste the copied Facebook URL into the input box above and press the Download button.',
      },
      {
        title: 'Choose HD or MP3 Quality',
        description:
          'Select 1080p Full HD MP4, Standard MP4, or MP3 Audio to save the Facebook clip straight to your device.',
      },
    ],
    faqs: [
      {
        question: 'How do I download Facebook videos in 1080p HD quality?',
        answer:
          'Copy the public video link from Facebook, paste it into the Save Vibe Facebook Downloader search bar, click Download, and pick the 1080p Full HD or 720p HD MP4 option when the quality card appears.',
      },
      {
        question: 'Can I download Facebook Reels and Watch clips on mobile?',
        answer:
          'Yes. Save Vibe is fully responsive for iPhone (Safari), Android (Chrome), PC, and Mac browsers so you can save public Facebook Reels and Watch videos directly to your phone.',
      },
      {
        question: 'Why did a private Facebook video link fail to download?',
        answer:
          'Save Vibe only processes public Facebook videos that do not require logging in. Videos set to "Friends Only" or inside private groups cannot be accessed without authentication.',
      },
      {
        question: 'Is Save Vibe Facebook Video Downloader free to use?',
        answer:
          'Yes, it is 100% free with unlimited downloads. You never need to sign up, install browser extensions, or share your Facebook credentials.',
      },
    ],
  },
  youtube: {
    title: 'YouTube Video Downloader - Save YT Shorts & MP4 in HD',
    description:
      'Download YouTube videos, Shorts, and audio tracks in 4K, 1080p HD MP4 or 320kbps MP3. Fast, free Save Vibe YouTube downloader with no login.',
    canonicalUrl: `${SITE_URL}/youtube`,
    keywords: [
      'YouTube video downloader',
      'Download YouTube Shorts',
      'YouTube to MP4 HD',
      'YouTube video saver free',
      'YouTube MP3 audio extractor',
      'Fast YT downloader online',
    ],
    ogTitle: 'YouTube Video Downloader - Save YT Shorts & MP4 in HD | Save Vibe',
    ogDescription:
      'Save public YouTube videos, Shorts, and audio clips in 4K, 1080p Full HD MP4, or MP3 using Save Vibe. Free, fast, and works right in your browser.',
    featuresSubtitle:
      'Engineered for high-definition YouTube videos, vertical Shorts, and crisp MP3 audio extraction',
    features: [
      {
        title: '4K, 1080p & Shorts Support',
        description:
          'Download crisp 4K, 1080p Full HD, and 720p YouTube videos or vertical YouTube Shorts with smooth in-browser video and audio merging.',
      },
      {
        title: 'Clear Audio Extraction',
        description:
          'Extract clean MP3 and M4A audio tracks from lectures, podcasts, and music clips for effortless offline listening on any device.',
      },
      {
        title: 'Transcripts Included',
        description:
          'Need text instead of video? Switch to our dedicated YouTube Transcript Downloader to export time-synced TXT, SRT, VTT, PDF, or CSV captions.',
      },
    ],
    guideBadge: 'YouTube Downloader Guide',
    guideTitle: 'Download YouTube Videos, Shorts & Audio Without Software',
    guideParagraphs: [
      'Save Vibe makes saving public YouTube videos and vertical YouTube Shorts simple across desktop and mobile browsers. Whether you use a standard youtube.com/watch URL, a shortened youtu.be link, or a youtube.com/shorts link, our extractor retrieves all available video resolutions alongside clean audio-only streams.',
      'Modern YouTube 1080p and 4K streams split video and audio into separate high-bitrate tracks. Save Vibe handles this automatically with built-in client-side FFmpeg merging, combining crisp video with synchronized audio right inside your browser before saving a single compatible MP4 file.',
      'If you are studying a lecture, researching an interview, or creating subtitles, you can also open the integrated Save Vibe YouTube Transcript Downloader to search spoken keywords, translate captions into 40+ languages, and download clean subtitle files.',
    ],
    supportedFormats: [
      'Standard youtube.com/watch?v=... & youtu.be/... links',
      'YouTube Shorts (youtube.com/shorts/...)',
      '1080p Full HD, 720p HD, and 360p/480p MP4',
      'High-bitrate MP3 & M4A audio tracks',
      'Built-in link to YouTube Transcript & Subtitle Extractor',
    ],
    howToSteps: [
      {
        title: 'Copy YouTube Video or Shorts URL',
        description:
          'Open YouTube, tap Share on any public video or Short, and copy the URL to your clipboard.',
      },
      {
        title: 'Paste Into Save Vibe Downloader',
        description:
          'Paste the YouTube URL in the field above and click Download to fetch available video and audio qualities.',
      },
      {
        title: 'Select Resolution & Save',
        description:
          'Pick 1080p HD MP4, 720p MP4, or MP3 Audio. High-definition streams merge cleanly and download straight to your device.',
      },
    ],
    faqs: [
      {
        question: 'How do I download YouTube Shorts and videos for free?',
        answer:
          'Copy the YouTube video or Shorts link, paste it into the Save Vibe YouTube Downloader input box, choose your preferred MP4 resolution, and click Download.',
      },
      {
        question: 'Why does 1080p YouTube video show a brief merge progress?',
        answer:
          'YouTube serves 1080p and higher resolutions as separate video and audio streams. Save Vibe automatically merges both streams cleanly in your browser so your saved MP4 has full sound.',
      },
      {
        question: 'Can I extract MP3 audio from YouTube videos?',
        answer:
          'Yes. Every compatible YouTube link displays an audio extraction option so you can save lectures, podcasts, and soundtracks for offline playback.',
      },
      {
        question: 'Can I also download YouTube captions or transcripts?',
        answer:
          'Yes! Click "Open YouTube Transcript Downloader" right below the input box to extract, translate, search, and export captions in TXT, SRT, VTT, PDF, or CSV formats.',
      },
    ],
  },
  instagram: {
    title: 'Instagram Video Downloader - Save IG Reels & Video HD',
    description:
      'Download Instagram Reels, IGTV, and video posts in original Full HD MP4 quality. Fast, free, and private Save Vibe Instagram downloader online.',
    canonicalUrl: `${SITE_URL}/instagram`,
    keywords: [
      'Instagram video downloader',
      'Download Instagram Reels',
      'IG Reel saver HD',
      'Instagram IGTV downloader',
      'Instagram video to MP4',
      'Save IG videos online',
    ],
    ogTitle: 'Instagram Video Downloader - Save IG Reels & Video HD | Save Vibe',
    ogDescription:
      'Download public Instagram Reels, video posts, and IGTV clips in crisp HD MP4 quality with Save Vibe. Free, anonymous, and instant browser download.',
    featuresSubtitle:
      'Designed for crisp Instagram Reels, IGTV, and public video post downloads with zero quality loss',
    features: [
      {
        title: 'Original HD Reels Quality',
        description:
          'Save public Instagram Reels and feed videos in their original aspect ratio and sharp HD MP4 clarity without re-encoding blur.',
      },
      {
        title: 'Anonymous & Login-Free',
        description:
          'Download public Instagram clips without signing into your IG account, sharing passwords, or leaving any trace.',
      },
      {
        title: 'Direct Mobile Gallery Save',
        description:
          'Works smoothly in mobile Safari and Android Chrome so saved Reels and tutorials land straight in your device Downloads or Camera Roll.',
      },
    ],
    guideBadge: 'Instagram Reels Guide',
    guideTitle: 'Save Instagram Reels, IGTV & Public Video Posts in HD',
    guideParagraphs: [
      'Save Vibe gives creators, social media managers, and everyday viewers a fast, reliable way to download public Instagram Reels, IGTV clips, and feed video posts directly in their web browser. Simply copy the share link from Instagram and paste it above—no risky third-party mobile apps or Instagram login credentials required.',
      'Unlike screen-recording methods that capture UI buttons, lower frame rates, or introduce audio sync issues, Save Vibe fetches the original CDN MP4 stream directly. That preserves crisp vertical 9:16 framing and clear sound for offline inspiration boards or personal archiving.',
      'Please note that Save Vibe strictly respects user privacy settings on Instagram. Only public posts and Reels can be fetched; private Instagram accounts cannot be accessed.',
    ],
    supportedFormats: [
      'Instagram Reels (instagram.com/reel/...)',
      'Instagram Video Posts (instagram.com/p/...)',
      'IGTV & Long-Form Public Clips (instagram.com/tv/...)',
      'Original HD MP4 Video + Stereo Audio',
      'Mobile & Desktop Browser Compatibility (iOS, Android, PC, Mac)',
    ],
    howToSteps: [
      {
        title: 'Copy Instagram Reel or Post Link',
        description:
          'Open Instagram, tap the Share or three-dot icon on a public Reel or video post, and choose Copy Link.',
      },
      {
        title: 'Paste Link Into Save Vibe',
        description:
          'Paste the Instagram link into the Save Vibe search bar above and click Download.',
      },
      {
        title: 'Save Original HD MP4',
        description:
          'Choose the HD MP4 option from the result card to download the Instagram video straight to your phone or computer.',
      },
    ],
    faqs: [
      {
        question: 'How do I download Instagram Reels without installing an app?',
        answer:
          'Copy the share link of the public Instagram Reel, paste it into the Save Vibe Instagram Downloader box, and click Download to save the MP4 file directly in your browser.',
      },
      {
        question: 'Do I need to log into my Instagram account?',
        answer:
          'No login or password is required. Save Vibe fetches publicly accessible Instagram Reels and video posts completely anonymously.',
      },
      {
        question: 'Can I download videos from a private Instagram profile?',
        answer:
          'No. For privacy and security reasons, Save Vibe only downloads content from public Instagram accounts and cannot access private posts.',
      },
      {
        question: 'Are downloaded Instagram videos saved in original quality?',
        answer:
          'Yes. Save Vibe delivers the original high-definition MP4 stream provided by Instagram CDN servers without adding any watermark or reducing resolution.',
      },
    ],
  },
  'insta-audio': {
    title: 'Instagram Audio Downloader - Save IG Reels Audio MP3 & M4A',
    description:
      'Extract and download audio from public Instagram Reels, video posts, and IGTV clips in MP3 or original M4A format. Fast, free, and login-free with Save Vibe.',
    canonicalUrl: `${SITE_URL}/insta-audio`,
    keywords: [
      'Instagram audio downloader',
      'Instagram Reels audio download',
      'Instagram to MP3',
      'Download Instagram Reel sound',
      'IG audio saver M4A',
      'Extract audio from Instagram video',
    ],
    ogTitle: 'Instagram Audio Downloader - Save IG Reels Audio MP3 & M4A | Save Vibe',
    ogDescription:
      'Save crisp audio from public Instagram Reels, posts, and IGTV videos as original M4A or browser-converted MP3. Free, private, and instant.',
    featuresSubtitle:
      'Extract clean background music, voiceovers, and trending sounds from public Instagram videos in MP3 or M4A',
    features: [
      {
        title: 'Original M4A & MP3 Formats',
        description:
          'Download the original AAC/M4A audio stream instantly, or convert directly into universally compatible 192 kbps MP3 right inside your browser.',
      },
      {
        title: 'Built-In Audio Preview Player',
        description:
          'Play and verify the extracted Instagram sound directly on the page before saving it to your phone, tablet, or computer.',
      },
      {
        title: '100% Login-Free & Private',
        description:
          'No Instagram sign-in, password, or third-party app required. Browser-side extraction keeps your MP3 conversions fast and private.',
      },
    ],
    guideBadge: 'Instagram Audio Guide',
    guideTitle: 'Extract Clean MP3 & M4A Audio from Public Instagram Reels & Posts',
    guideParagraphs: [
      'Save Vibe Instagram Audio Downloader lets creators, editors, and listeners save clean audio tracks from public Instagram Reels, feed video posts, and IGTV clips directly from a web browser. Just copy the Reel or post link and paste it above—no app install or account login needed.',
      'Unlike screen-recording workarounds that lose volume and pick up background noise, Save Vibe pulls the actual media stream and extracts pure audio. When Instagram serves a separate audio track you can grab the original M4A immediately; for combined MP4 Reels, our built-in browser FFmpeg extracts lossless M4A or converts straight to MP3.',
      'Please note: dedicated Instagram audio page links (instagram.com/reels/audio/...) cannot be fetched directly. Instead, open any public Reel that uses the sound, copy that Reel link, and paste it above. Private accounts are not supported.',
    ],
    supportedFormats: [
      'Instagram Reels (instagram.com/reel/...)',
      'Instagram Video Posts (instagram.com/p/...)',
      'IGTV & Public Clips (instagram.com/tv/...)',
      'M4A Original Audio (Instant / Lossless Copy)',
      'MP3 Universal Audio (192 kbps Browser Conversion)',
      'iPhone, Android, Windows & Mac Browser Support',
    ],
    howToSteps: [
      {
        title: 'Copy the Instagram Reel or Post Link',
        description:
          'Open Instagram, find a public Reel or video post with the audio you want, tap Share or the three dots (...), and select Copy Link.',
      },
      {
        title: 'Paste the Link & Fetch Audio',
        description:
          'Paste the copied Instagram URL into the Save Vibe search bar above and click Download.',
      },
      {
        title: 'Pick M4A or MP3 & Save',
        description:
          'Choose M4A for instant original audio or MP3 for universal compatibility, preview it, and save it straight to your device.',
      },
    ],
    faqs: [
      {
        question: 'Can I download Instagram Reels audio as MP3 for free?',
        answer:
          'Yes! Paste any public Instagram Reel or video post link above, pick the MP3 option on the result card, and Save Vibe converts and saves the audio right in your browser for free.',
      },
      {
        question: 'What is the difference between M4A and MP3 here?',
        answer:
          'M4A is Instagram’s native audio format—it downloads fastest with zero quality loss. MP3 is converted in your browser at 192 kbps so it plays cleanly on every phone, car stereo, and editing app.',
      },
      {
        question: 'Why does an instagram.com/reels/audio/... link not work?',
        answer:
          'Instagram audio library pages do not expose a single downloadable media file. Copy the link of any public Reel using that sound instead, and paste that Reel link here.',
      },
      {
        question: 'Do I need to install an app or log into Instagram?',
        answer:
          'No. Everything runs right in your browser with zero login credentials or mobile apps required. Only public Instagram videos are supported.',
      },
    ],
  },
  'instagram-photo-download': {
    title: 'Instagram Photo Downloader - Download IG Photos & Carousel ZIP',
    description:
      'Download public Instagram photos and full multi-slide carousel posts in original HD quality. Save individual pictures or download all slides together in a single ZIP file.',
    canonicalUrl: `${SITE_URL}/instagram-photo-download`,
    keywords: [
      'Instagram photo downloader',
      'Instagram carousel download ZIP',
      'Download all Instagram photos',
      'IG picture saver HD',
      'Instagram slide photo downloader',
      'Download Instagram gallery online',
    ],
    ogTitle: 'Instagram Photo Downloader - Save IG Photos & Carousels as ZIP | Save Vibe',
    ogDescription:
      'Save public Instagram photos and multi-slide carousels in full original resolution. Download each photo individually or grab all slides as one ZIP archive.',
    featuresSubtitle:
      'Save full-resolution single photos and entire multi-slide Instagram carousels individually or in one ZIP archive',
    features: [
      {
        title: 'One-Click ZIP Archive',
        description:
          'When a carousel post has multiple slides, click Download All to bundle every single photo inside one clean ZIP file instantly.',
      },
      {
        title: 'Original Full HD Resolution',
        description:
          'Every photo is fetched directly at the highest available Instagram CDN resolution without compression, cropping, or watermarks.',
      },
      {
        title: '2-Column Grid & Individual Saves',
        description:
          'Preview every slide cleanly side-by-side and tap the small Download button beneath any individual picture you want to keep.',
      },
    ],
    guideBadge: 'Instagram Photo Guide',
    guideTitle: 'Save Single Instagram Photos & Full Carousel Posts in Original Quality',
    guideParagraphs: [
      'Save Vibe Instagram Photo Downloader makes it effortless to save public Instagram pictures and multi-slide carousel galleries directly in your browser. Just paste the post link above and hit Download—no login, password, or third-party app required.',
      'For posts with multiple images, Save Vibe shows a one-click Download All ZIP button at the top displaying the exact number of slides found. Beneath it, every slide picture is laid out cleanly in a two-column grid so you can inspect and download individual images one at a time.',
      'Only public Instagram posts (instagram.com/p/..., /reel/..., and share links) are supported. Private accounts and login-restricted posts are respected and cannot be extracted.',
    ],
    supportedFormats: [
      'Single Instagram Photo Posts (instagram.com/p/...)',
      'Multi-Slide Carousel Galleries (2 to 20+ slides)',
      'Download All Slides as One ZIP File',
      'Original High-Resolution JPG / PNG / WebP Photos',
      'Individual Slide Download Buttons in 2-Column Grid',
      'iPhone, Android, Windows & Mac Browser Support',
    ],
    howToSteps: [
      {
        title: 'Copy the Instagram Post Link',
        description:
          'Open Instagram, navigate to any public photo or carousel post, tap Share or the three dots (...), and select Copy Link.',
      },
      {
        title: 'Paste the Link & Click Download',
        description:
          'Paste the copied Instagram URL into the Save Vibe input box above and press Download to load all slides.',
      },
      {
        title: 'Download ZIP or Individual Photos',
        description:
          'Click Download All (ZIP) at the top to save every slide together, or use the small Download button under any individual picture.',
      },
    ],
    faqs: [
      {
        question: 'Can I download all slides of an Instagram carousel in one ZIP file?',
        answer:
          'Yes! After pasting a carousel link and clicking Download, the very first button lets you download all extracted photos bundled inside a single ZIP file.',
      },
      {
        question: 'Are the downloaded Instagram photos kept at full original quality?',
        answer:
          'Yes. Save Vibe fetches the highest-resolution image URLs available from the public post without adding any watermarks or extra compression.',
      },
      {
        question: 'Can I save just one or two photos instead of the entire carousel?',
        answer:
          'Of course. Right below the Download All ZIP button, every slide photo is shown in a clean 2-per-row grid with its own small Download button.',
      },
      {
        question: 'Do I need to log into Instagram or install an app?',
        answer:
          'No. Save Vibe works completely online in your browser with zero account sign-in required. Only public Instagram posts are supported.',
      },
    ],
  },
  'instagram-story-downloader': {
    title: 'Instagram Story Downloader - Save IG Stories in HD Quality',
    description:
      'Download public Instagram Stories and Highlights in your preferred HD quality. Paste any story link, choose the video or photo resolution below, and save directly to your device.',
    canonicalUrl: `${SITE_URL}/instagram-story-downloader`,
    keywords: [
      'Instagram story downloader',
      'Download Instagram stories HD',
      'Save IG story online',
      'Instagram highlight downloader',
      'Instagram story saver quality select',
      'Download IG story MP4',
    ],
    ogTitle: 'Instagram Story Downloader - Pick Quality & Save HD Stories | Save Vibe',
    ogDescription:
      'Paste any public Instagram Story or Highlight link, select your preferred download quality, and save directly in MP4 or JPG with no login required.',
    featuresSubtitle:
      'Save public Instagram Stories and Highlights with selectable video & photo download qualities right below your link',
    features: [
      {
        title: 'Selectable Download Quality',
        description:
          'Every extracted story lists its real available video resolutions (HD, SD) or photo sizes right below the preview so you choose exactly what to download.',
      },
      {
        title: 'Video & Photo Stories Supported',
        description:
          'Works seamlessly for both vertical video stories (MP4) and photo stories (JPG/PNG), plus public Highlight reels before they expire.',
      },
      {
        title: 'Private & Login-Free',
        description:
          'Paste a public Instagram story link and download directly in your browser without signing into Instagram or installing any app.',
      },
    ],
    guideBadge: 'Instagram Story Guide',
    guideTitle: 'Download Public Instagram Stories & Highlights in Any Available Quality',
    guideParagraphs: [
      'Save Vibe Instagram Story Downloader lets you save public Instagram Stories and Highlights directly in your browser before they disappear after 24 hours. Just paste the story link above, pick your preferred quality below, and download immediately.',
      'Unlike basic story savers that lock you into one compressed file, Save Vibe displays all available video resolutions (Full HD, HD, SD) or image sizes returned by the public story—plus an optional MP3 audio extraction option for video stories.',
      'Only public Instagram accounts, stories, and highlights are supported. Private stories or close-friends content require authentication and cannot be fetched.',
    ],
    supportedFormats: [
      'Public Instagram Stories (instagram.com/stories/user/id)',
      'Instagram Story Highlights (instagram.com/stories/highlights/...)',
      'Selectable HD / SD MP4 Video Qualities',
      'High-Resolution JPG / PNG Photo Story Saves',
      'Optional Audio Extraction (MP3) for Video Stories',
      'iPhone, Android, Windows & Mac Browser Support',
    ],
    howToSteps: [
      {
        title: 'Copy the Instagram Story Link',
        description:
          'Open Instagram, view any public Story or Highlight, tap Share or the three dots (...), and select Copy Link.',
      },
      {
        title: 'Paste the Link & Load Qualities',
        description:
          'Paste the copied story URL into the Save Vibe input box above and press Download to load all available video or photo qualities.',
      },
      {
        title: 'Select Quality & Save',
        description:
          'Choose your preferred quality option right below the link and story preview, then tap the Download button to save it straight to your device.',
      },
    ],
    faqs: [
      {
        question: 'Can I select the download quality before saving an Instagram Story?',
        answer:
          'Yes! After pasting your story link, you can pick your preferred quality option right below the input and story preview, then click Download to save that exact quality.',
      },
      {
        question: 'Does it support both video and photo Instagram Stories?',
        answer:
          'Yes. Video stories can be downloaded in available MP4 resolutions (and optional MP3 audio), while photo stories download in high-resolution JPG/PNG/WebP formats.',
      },
      {
        question: 'Can I download Instagram Highlights as well?',
        answer:
          'Yes, public Highlight links (instagram.com/stories/highlights/...) are supported. If multiple stories are inside a highlight, you can switch between them and pick the quality for each.',
      },
      {
        question: 'Do I need to log into Instagram to download a story?',
        answer:
          'No login or app installation is required. Only public Instagram stories are supported.',
      },
    ],
  },
  'instagram-dp-downloader': {
    title: 'Instagram DP Downloader 4K - Full Size HD Profile Picture',
    description:
      'View and download full-resolution Instagram profile pictures (DP) in 4K & HD quality. Enter any username or profile URL to preview the avatar, full name, and bio instantly.',
    canonicalUrl: `${SITE_URL}/instagram-dp-downloader`,
    keywords: [
      'Instagram DP downloader 4K',
      'Instagram profile picture downloader',
      'Download Instagram DP full size HD',
      'IG DP viewer and downloader',
      'Zoom Instagram profile photo',
      'Instagram avatar downloader',
    ],
    ogTitle: 'Instagram DP Downloader 4K - View & Save Full HD Profile Photos | Save Vibe',
    ogDescription:
      'Enter any Instagram username or profile URL to view full-resolution profile pictures, full name, and bio, then download directly in HD quality with zero CORS errors.',
    featuresSubtitle:
      'Instantly view and download full-resolution Instagram profile pictures along with name and bio',
    features: [
      {
        title: 'Full Resolution HD Profile Photo',
        description:
          'Extracts the highest available HD profile picture directly from Instagram so you can zoom in and save a crisp, unblurred avatar.',
      },
      {
        title: 'Username or URL Support',
        description:
          'Simply type a username (with or without @) or paste any Instagram profile link—we extract the username and fetch details automatically.',
      },
      {
        title: 'CORS-Free Direct Download',
        description:
          'Every image preview and download streams securely through our backend proxy so your browser displays and saves the photo cleanly without CORS blocks.',
      },
    ],
    guideBadge: 'Instagram DP 4K Guide',
    guideTitle: 'View & Download Instagram Profile Pictures in Full HD Resolution',
    guideParagraphs: [
      'Save Vibe Instagram DP Downloader 4K lets you inspect any Instagram profile picture in its original full-size resolution instead of the tiny compressed thumbnail shown in the app.',
      'Enter either a plain Instagram username (like @cristiano) or paste a full profile URL (like https://www.instagram.com/cristiano/). Our fast direct HTTP lookup fetches the full-size DP, display name, and bio in seconds.',
      'To avoid browser CORS restrictions on Instagram CDN links, previews and one-click downloads are proxied directly through our server so files save smoothly on Android, iPhone, Windows, and Mac.',
    ],
    supportedFormats: [
      'Plain Instagram Usernames (username or @username)',
      'Full Profile URLs (instagram.com/username/)',
      'Full-Resolution HD / Original Profile Picture (JPG/WebP)',
      'Profile Full Name & Bio Preview',
      'CORS-Free Proxied Preview & Direct Download',
      'Works on iPhone, Android, Windows & Mac Browsers',
    ],
    howToSteps: [
      {
        title: 'Copy Username or Profile Link',
        description:
          'Copy the Instagram username (with or without @) or the full profile URL from the Instagram app or browser.',
      },
      {
        title: 'Paste & Fetch HD DP',
        description:
          'Enter it in the box above and tap Fetch HD DP to load the full-resolution profile picture, display name, and bio.',
      },
      {
        title: 'Download Full-Size Image',
        description:
          'Preview the crisp full-size photo and click Download HD DP to save the image directly to your device.',
      },
    ],
    faqs: [
      {
        question: 'Can I paste either a username or an Instagram profile URL?',
        answer:
          'Yes! You can type a username like @instagram, instagram, or paste a full profile link like https://www.instagram.com/instagram/.',
      },
      {
        question: 'Why does it show the full-size HD photo instead of a small thumbnail?',
        answer:
          'We read the high-resolution profile picture fields directly from Instagram web profile metadata and deliver the highest resolution image available.',
      },
      {
        question: 'Can I download profile pictures from private Instagram accounts?',
        answer:
          'Instagram restricts full access to private accounts. If Instagram shares only a restricted response or blocks the avatar, a clear error message is shown. Public posts and stories remain private.',
      },
      {
        question: 'Why does downloading never fail with CORS errors?',
        answer:
          'All profile pictures are streamed through our signed backend proxy with proper download headers, so images preview and download cleanly in every browser.',
      },
    ],
  },
  'audiomack-downloader': {
    title: 'Audiomack MP3 Downloader - High Quality Audio & Cover Art',
    description:
      'Download Audiomack songs, albums, and playlists in the highest available MP3 quality. Preview full-resolution cover art, artist names, album info, duration, and stream live.',
    canonicalUrl: `${SITE_URL}/audiomack-downloader`,
    keywords: [
      'Audiomack MP3 downloader',
      'Download Audiomack songs',
      'Audiomack album downloader',
      'Audiomack playlist to MP3',
      'Audiomack cover art downloader',
      'Audiomack 320kbps MP3',
    ],
    ogTitle: 'Audiomack MP3 Downloader - Live Preview & High Quality MP3 | Save Vibe',
    ogDescription:
      'Paste any Audiomack link to preview cover art, artist details, album name, and duration, play live, and download the highest quality MP3 directly.',
    featuresSubtitle:
      'Everything you need to preview and save Audiomack tracks in crisp high quality',
    features: [
      {
        title: 'Highest Quality MP3 Output',
        description:
          'Automatically selects the highest bitrate audio stream available and delivers ready-to-play MP3 downloads up to 320 kbps with track metadata.',
      },
      {
        title: 'Live In-Page Audio Player',
        description:
          'Stream the song directly inside the result card with play, pause, seek bar, volume, and elapsed duration before downloading.',
      },
      {
        title: 'Full-Resolution Cover Art',
        description:
          'Extracts the crispest available track or album artwork with a dedicated download button to save the cover image separately.',
      },
    ],
    guideBadge: 'Audiomack MP3 Guide',
    guideTitle: 'Save Audiomack Songs, Albums & Playlists in High Quality MP3',
    guideParagraphs: [
      'Save Vibe Audiomack MP3 Downloader uses our yt-dlp extraction backend to fetch accurate track metadata, artist and featuring credits, album or playlist titles, duration, and full-resolution cover artwork from any public Audiomack link.',
      'Once fetched, you can play the track live right on the page using the built-in audio player, download the full-resolution cover image with one click, and save the highest available MP3 quality (up to 320 kbps when supported by the source).',
      'Album and playlist links are supported too—switch between tracks in the tracklist to preview and download each song individually.',
    ],
    supportedFormats: [
      'Audiomack song links (audiomack.com/artist/song/...)',
      'Audiomack album links (audiomack.com/artist/album/...)',
      'Audiomack playlist links (audiomack.com/artist/playlist/...)',
      'Highest quality MP3 audio downloads (up to 320 kbps)',
      'Full-resolution Cover Art download (JPG/PNG/WebP)',
      'Live browser audio playback with seeking',
    ],
    howToSteps: [
      {
        title: 'Copy the Audiomack Link',
        description:
          'Open Audiomack, select a public song, album, or playlist, and copy its URL from the share menu or address bar.',
      },
      {
        title: 'Paste & Fetch Track Info',
        description:
          'Paste the URL above and click Fetch Audio to load the cover art, title, artist, album name, and exact duration.',
      },
      {
        title: 'Play Live & Download MP3',
        description:
          'Listen live using the built-in player, save the full-resolution cover art, or click Download to get the highest quality MP3.',
      },
    ],
    faqs: [
      {
        question: 'Can I play the Audiomack song before downloading?',
        answer:
          'Yes. After pasting the link, a live audio player appears directly inside the card with play/pause, seek controls, and exact track duration.',
      },
      {
        question: 'Can I download the cover art in full resolution?',
        answer:
          'Yes. Every track displays its highest available cover artwork along with a dedicated button to download the cover image directly.',
      },
      {
        question: 'Do Audiomack albums and playlists work?',
        answer:
          'Yes. Paste an album or playlist URL and we will load up to 15 tracks so you can preview and download each song individually.',
      },
      {
        question: 'What audio quality will I receive?',
        answer:
          'We automatically highlight the highest bitrate format at the top—either the original high-bitrate stream or a converted MP3 up to 320 kbps with title, artist, and album tags embedded.',
      },
    ],
  },
  tiktok: {
    title: 'TikTok Video Downloader Without Watermark - Save Vibe',
    description:
      'Download TikTok videos without watermark in HD MP4 or MP3 audio with Save Vibe. Free, ultra-fast online TikTok video saver for mobile & desktop.',
    canonicalUrl: `${SITE_URL}/tiktok`,
    keywords: [
      'TikTok video downloader',
      'Download TikTok without watermark',
      'TikTok video saver HD',
      'TikTok no watermark MP4',
      'Free TikTok downloader online',
      'Save TikTok videos mobile',
    ],
    ogTitle: 'TikTok Video Downloader Without Watermark - Save Vibe',
    ogDescription:
      'Download TikTok videos in HD MP4 without watermark using Save Vibe. Free, fast, direct browser downloads for iPhone, Android, and desktop.',
    featuresSubtitle:
      'Built to deliver clean, watermark-free TikTok videos in HD and Standard MP4 on any device',
    features: [
      {
        title: 'Zero TikTok Watermark',
        description:
          'Remove the bouncing TikTok logo and username overlay automatically so your saved TikTok clips look clean and unobstructed.',
      },
      {
        title: 'HD & Standard MP4 Options',
        description:
          'Pick High Quality (without watermark) for maximum sharpness or Standard Quality for smaller file sizes and quick mobile sharing.',
      },
      {
        title: 'Works With Short Links',
        description:
          'Paste full tiktok.com/@user/video/... URLs or shortened vm.tiktok.com and vt.tiktok.com share links copied directly from the TikTok app.',
      },
    ],
    guideBadge: 'TikTok Watermark-Free Guide',
    guideTitle: 'Download Clean TikTok Videos Without Watermark on Any Device',
    guideParagraphs: [
      'Save Vibe makes it effortless to save public TikTok videos without the distracting floating TikTok watermark or end-card tag. Just tap Share and Copy Link inside the TikTok mobile app or desktop browser, paste the URL above, and get clean MP4 streams in seconds.',
      'Whether you use a full tiktok.com video address or a short vm.tiktok.com / vt.tiktok.com link, Save Vibe resolves the original video feed and gives you both High Quality (without watermark) and Standard Quality (without watermark) MP4 choices. You can preview the video metadata, creator handle, and estimated file size before saving.',
      'All downloads route cleanly through our secure download proxy so iOS Safari, Android Chrome, and desktop browsers save the MP4 directly without pop-ups or redirects. Use saved clips responsibly for personal offline viewing or your own creator backups.',
    ],
    supportedFormats: [
      'tiktok.com/@username/video/... full URLs',
      'Short vm.tiktok.com/... and vt.tiktok.com/... mobile links',
      'High Quality HD MP4 (No Watermark)',
      'Standard Quality MP4 (No Watermark)',
      'Direct iPhone, Android, Windows & macOS browser downloads',
    ],
    howToSteps: [
      {
        title: 'Copy TikTok Video Link',
        description:
          'Open the TikTok app or website, tap the Share arrow on the video you want, and select Copy Link.',
      },
      {
        title: 'Paste Link Into Save Vibe',
        description:
          'Paste your tiktok.com or vm.tiktok.com link into the input bar above and click Download.',
      },
      {
        title: 'Download Watermark-Free MP4',
        description:
          'Choose High Quality or Standard Quality (without watermark) to save the clean MP4 video directly to your device.',
      },
    ],
    faqs: [
      {
        question: 'How do I download TikTok videos without watermark?',
        answer:
          'Tap Share and Copy Link on any public TikTok video, paste the URL into Save Vibe TikTok Downloader, and click High Quality (without watermark) to save a clean MP4.',
      },
      {
        question: 'Does Save Vibe work with vm.tiktok.com and vt.tiktok.com links?',
        answer:
          'Yes! Save Vibe automatically resolves shortened mobile share links (vm.tiktok.com and vt.tiktok.com) as well as full desktop TikTok URLs.',
      },
      {
        question: 'Where are saved TikTok videos stored on my phone?',
        answer:
          'Downloaded MP4 files are saved to your browser Downloads folder on Android, Windows, and Mac, or inside the Files / Downloads manager on iPhone Safari where you can save them to Photos.',
      },
      {
        question: 'Is there any limit on how many TikTok videos I can save?',
        answer:
          'No. Save Vibe is free to use with unlimited watermark-free TikTok downloads and no account registration required.',
      },
    ],
  },
  reddit: {
    title: 'Reddit Video Downloader With Audio HD - Save Vibe',
    description:
      'Download Reddit videos with audio in 1080p HD MP4 or extract audio with Save Vibe. Works with reddit.com, v.redd.it, redd.it, and Reddit share links.',
    canonicalUrl: `${SITE_URL}/reddit`,
    keywords: [
      'Reddit video downloader',
      'Download Reddit video with sound',
      'Reddit video downloader with audio',
      'v.redd.it downloader HD',
      'Save Reddit videos MP4',
      'Reddit GIF downloader',
    ],
    ogTitle: 'Reddit Video Downloader With Audio HD - Save Vibe',
    ogDescription:
      'Save Reddit videos and v.redd.it clips with full audio merged in 1080p/720p HD MP4. Free, fast, and works on mobile and desktop.',
    featuresSubtitle:
      'Engineered to automatically merge Reddit DASH video and audio streams into ready-to-play HD MP4 files',
    features: [
      {
        title: 'Automatic Audio Merging',
        description:
          'Reddit stores video and sound in separate v.redd.it streams. Save Vibe merges both tracks seamlessly so your downloaded MP4 always has crystal-clear sound.',
      },
      {
        title: 'Up to 1080p Full HD MP4',
        description:
          'Choose from all available Reddit resolutions including 1080p, 720p, 480p, or 360p MP4, plus direct audio-only downloads.',
      },
      {
        title: 'All Reddit Link Formats',
        description:
          'Supports standard reddit.com/r/... post URLs, mobile share links (/s/...), old.reddit.com, redd.it short links, and direct v.redd.it URLs.',
      },
    ],
    guideBadge: 'Reddit Video + Audio Guide',
    guideTitle: 'How to Download Reddit Videos With Sound on iPhone, Android & PC',
    guideParagraphs: [
      'If you have ever tried saving a video directly from Reddit, you know that Reddit separates the video picture from the audio track using DASH streaming on v.redd.it. Saving the raw video URL alone leaves you with a silent clip.',
      'Save Vibe Reddit Video Downloader solves this automatically. Paste any public Reddit post link or mobile /s/ share URL above, and our extractor locates the highest-resolution video stream along with its matching audio track, merging them into a universal fast-start MP4 file.',
      'Everything works directly inside your mobile or desktop browser with zero app installations, zero Reddit account login, and full compatibility with iPhone Safari, Android Chrome, Windows, and macOS.',
    ],
    supportedFormats: [
      'reddit.com/r/.../comments/... full post links',
      'Mobile Reddit share links (reddit.com/r/.../s/...)',
      'Short redd.it/... and direct v.redd.it/... URLs',
      '1080p Full HD, 720p HD, 480p & 360p MP4 with Audio',
      'Direct M4A / MP3 Audio Extraction & Reddit GIFs',
    ],
    howToSteps: [
      {
        title: 'Copy the Reddit Post Link',
        description:
          'Open the Reddit app or website, tap Share on the video post you want to save, and select Copy Link.',
      },
      {
        title: 'Paste Link Into Save Vibe',
        description:
          'Paste your Reddit URL into the box above and press Download so Save Vibe can fetch and pair the video and audio streams.',
      },
      {
        title: 'Download HD MP4 With Sound',
        description:
          'Pick your desired resolution (1080p, 720p, or SD MP4) or audio option and save the merged file straight to your device.',
      },
    ],
    faqs: [
      {
        question: 'Why do downloaded Reddit videos usually have no sound?',
        answer:
          'Reddit hosts video and audio in separate v.redd.it streams. Save Vibe automatically combines both streams into a single MP4 file so your downloaded video always includes audio.',
      },
      {
        question: 'Does Save Vibe support Reddit mobile share links (/s/)?',
        answer:
          'Yes! You can paste mobile share URLs (/r/subreddit/s/...), standard reddit.com post links, old.reddit.com URLs, redd.it short links, or v.redd.it links.',
      },
      {
        question: 'Can I download Reddit videos on iPhone and Android?',
        answer:
          'Yes. Save Vibe works directly in Safari on iPhone/iPad and Chrome on Android without needing any third-party app or bot.',
      },
      {
        question: 'Can I download videos from private or quarantined subreddits?',
        answer:
          'No. Save Vibe only downloads publicly accessible Reddit posts and respects subreddit privacy settings.',
      },
    ],
  },
};

export interface TranscriptSeoConfig {
  title: string;
  description: string;
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  faqs: FAQItem[];
  howToSteps: HowToStepItem[];
}

export const TRANSCRIPT_SEO: TranscriptSeoConfig = {
  title: 'YouTube Transcript Downloader - Save Vibe TXT & SRT',
  description:
    'Extract time-synced YouTube video transcripts in seconds. Search keywords, translate to 40+ languages, and export TXT, SRT, VTT, PDF, or CSV.',
  canonicalUrl: `${SITE_URL}/youtube-transcript`,
  ogTitle: 'YouTube Transcript Downloader - Save Vibe TXT & SRT',
  ogDescription:
    'Extract YouTube captions in seconds, translate into 40+ languages, transliterate scripts, and download as TXT, SRT, VTT, PDF, or CSV with Save Vibe.',
  faqs: [
    {
      question: 'How does transcript translation work in Save Vibe?',
      answer:
        'You can translate extracted YouTube captions into 40+ languages directly inside the workspace while keeping every single line aligned with its original video timestamp.',
    },
    {
      question: 'What does Transliterate (A–Z) do?',
      answer:
        'Transliteration keeps the transcript in the same spoken language (such as Bengali, Hindi, Arabic, Urdu, Japanese, or Korean) while converting the script into readable English letters right in your browser.',
    },
    {
      question: 'Which transcript export formats are supported?',
      answer:
        'Original, translated, and transliterated transcripts can be copied to your clipboard or downloaded as Plain Text (.txt), SubRip (.srt), WebVTT (.vtt), PDF (.pdf), or CSV (.csv) with or without timestamps.',
    },
    {
      question: 'Do PDF and CSV exports support non-Latin scripts?',
      answer:
        'Yes. Both CSV and PDF exports support Unicode scripts including Bengali, Hindi, Arabic, Japanese, Korean, and European languages cleanly.',
    },
  ],
  howToSteps: [
    {
      title: 'Paste YouTube Video or Shorts URL',
      description:
        'Copy any public YouTube video or Shorts link that has captions or auto-generated subtitles and paste it into the extractor.',
    },
    {
      title: 'Search, Translate, or Transliterate',
      description:
        'Use live keyword search to jump to exact moments, translate captions into 40+ languages, or toggle A–Z transliteration.',
    },
    {
      title: 'Copy or Export Subtitles & Text',
      description:
        'Click Copy All or export your transcript in TXT, SRT, VTT, PDF, or CSV format with optional timestamps.',
    },
  ],
};

export function getLocalizedSeoData(
  platform: PagePlatform,
  locale: Locale = 'en'
): PlatformSeoConfig | BanglaPlatformSeoConfig {
  if (locale === 'bn') {
    const bnMap = getBnSeoData(SITE_URL);
    return bnMap[platform] || bnMap.home;
  }
  return SEO_DATA[platform] || SEO_DATA.home;
}

export function getLocalizedTranscriptSeo(
  locale: Locale = 'en'
): TranscriptSeoConfig | (TranscriptSeoBnConfig & { canonicalUrl: string }) {
  if (locale === 'bn') {
    return getBnTranscriptSeo(SITE_URL);
  }
  return TRANSCRIPT_SEO;
}

function buildLanguageAlternates(enUrl: string, bnUrl: string) {
  return {
    en: enUrl,
    bn: bnUrl,
    'x-default': enUrl,
  };
}

export function generatePageMetadata(platform: PagePlatform, locale: Locale = 'en'): Metadata {
  const enData = SEO_DATA[platform];
  const bnData = getBnSeoData(SITE_URL)[platform];
  const data = locale === 'bn' ? bnData : enData;
  const brandedTitle = ensureBrandInTitle(data.title, 'Save Vibe');
  const brandedOgTitle = ensureBrandInTitle(data.ogTitle, 'Save Vibe');

  return {
    title: {
      absolute: brandedTitle,
    },
    description: data.description,
    keywords: data.keywords,
    alternates: {
      canonical: data.canonicalUrl,
      languages: buildLanguageAlternates(enData.canonicalUrl, bnData.canonicalUrl),
    },
    icons: BRAND_ICONS,
    openGraph: {
      title: brandedOgTitle,
      description: data.ogDescription,
      url: data.canonicalUrl,
      siteName: 'Save Vibe',
      type: 'website',
      locale: mapOgLocale(locale),
      alternateLocale: [mapOgLocale(locale === 'bn' ? 'en' : 'bn')],
      images: [
        {
          url: OG_IMAGE_URL,
          width: 1200,
          height: 630,
          alt: brandedOgTitle,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: brandedOgTitle,
      description: data.ogDescription,
      images: [OG_IMAGE_URL],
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

export function generateTranscriptMetadata(locale: Locale = 'en'): Metadata {
  const enData = TRANSCRIPT_SEO;
  const bnData = getBnTranscriptSeo(SITE_URL);
  const isBn = locale === 'bn';
  const data = isBn ? bnData : enData;
  const brandedTitle = ensureBrandInTitle(data.title, 'Save Vibe');
  const brandedOgTitle = ensureBrandInTitle(data.ogTitle, 'Save Vibe');

  return {
    title: {
      absolute: brandedTitle,
    },
    description: data.description,
    keywords: isBn
      ? bnData.keywords
      : [
          'YouTube transcript downloader',
          'YouTube subtitle extractor',
          'YouTube captions to TXT SRT VTT',
          'translate YouTube transcript',
          'Save Vibe transcript tool',
        ],
    alternates: {
      canonical: data.canonicalUrl,
      languages: buildLanguageAlternates(enData.canonicalUrl, bnData.canonicalUrl),
    },
    icons: BRAND_ICONS,
    openGraph: {
      title: brandedOgTitle,
      description: data.ogDescription,
      url: data.canonicalUrl,
      siteName: 'Save Vibe',
      type: 'website',
      locale: mapOgLocale(locale),
      alternateLocale: [mapOgLocale(isBn ? 'en' : 'bn')],
      images: [
        {
          url: OG_IMAGE_URL,
          width: 1200,
          height: 630,
          alt: brandedOgTitle,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: brandedOgTitle,
      description: data.ogDescription,
      images: [OG_IMAGE_URL],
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

export function generateLegalMetadata(opts: {
  title: string;
  description: string;
  path: string;
  locale?: Locale;
  alternateEnPath?: string;
  alternateBnPath?: string;
}): Metadata {
  const locale = opts.locale || 'en';
  const url = `${SITE_URL}${opts.path}`;
  const enPath = opts.alternateEnPath || (opts.path.startsWith('/bn') ? opts.path.slice(3) || '/' : opts.path);
  const bnPath = opts.alternateBnPath || (opts.path.startsWith('/bn') ? opts.path : `/bn${opts.path}`);
  const enUrl = `${SITE_URL}${enPath}`;
  const bnUrl = `${SITE_URL}${bnPath}`;

  return {
    title: {
      absolute: opts.title,
    },
    description: opts.description,
    alternates: {
      canonical: url,
      languages: buildLanguageAlternates(enUrl, bnUrl),
    },
    openGraph: {
      title: opts.title,
      description: opts.description,
      url,
      siteName: 'Save Vibe',
      type: 'website',
      locale: locale === 'bn' ? 'bn_BD' : 'en_US',
      alternateLocale: locale === 'bn' ? ['en_US'] : ['bn_BD'],
      images: [
        {
          url: OG_IMAGE_URL,
          width: 1200,
          height: 630,
          alt: opts.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: opts.title,
      description: opts.description,
      images: [OG_IMAGE_URL],
    },
    robots: {
      index: false,
      follow: true,
      googleBot: {
        index: false,
        follow: true,
      },
    },
  };
}

const BN_PLATFORM_SCHEMA_NAMES: Record<PagePlatform, string> = {
  home: 'সোশ্যাল মিডিয়া ভিডিও',
  facebook: 'ফেসবুক',
  youtube: 'ইউটিউব',
  instagram: 'ইনস্টাগ্রাম',
  'insta-audio': 'ইনস্টাগ্রাম অডিও',
  'instagram-photo-download': 'ইনস্টাগ্রাম ফটো',
  'instagram-story-downloader': 'ইনস্টাগ্রাম স্টোরি',
  'instagram-dp-downloader': 'ইনস্টাগ্রাম ডিপি 4K',
  'audiomack-downloader': 'Audiomack MP3',
  tiktok: 'টিকটক',
  reddit: 'রেডিট',
};

export function generateJsonLdSchema(platform: PagePlatform, locale: Locale = 'en') {
  const isBn = locale === 'bn';
  const data = getLocalizedSeoData(platform, locale);
  const isHome = platform === 'home';
  const pageUrl = data.canonicalUrl;
  const homeUrl = isBn ? `${SITE_URL}/bn` : `${SITE_URL}/`;
  const platformName = isBn
    ? BN_PLATFORM_SCHEMA_NAMES[platform]
    : isHome
    ? 'Social Media Video'
    : platform.charAt(0).toUpperCase() + platform.slice(1);

  const isRootHome = isHome && locale === 'en';
  const websiteSchema = isRootHome
    ? {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: 'Save Vibe',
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
        name: 'Save Vibe',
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
    name: data.title,
    description: data.description,
    inLanguage: locale,
    isPartOf: { '@id': `${SITE_URL}/#website` },
    breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    '@id': `${pageUrl}#breadcrumb`,
    itemListElement: isHome
      ? [
          {
            '@type': 'ListItem',
            position: 1,
            name: isBn ? 'হোম' : 'Home',
            item: homeUrl,
          },
        ]
      : [
          {
            '@type': 'ListItem',
            position: 1,
            name: isBn ? 'হোম' : 'Home',
            item: homeUrl,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: isBn ? `${platformName} ভিডিও ডাউনলোডার` : `${platformName} Downloader`,
            item: pageUrl,
          },
        ],
  };

  const softwareAppSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: isBn
      ? isHome
        ? 'Save Vibe ভিডিও ডাউনলোডার'
        : `Save Vibe ${platformName} ভিডিও ডাউনলোডার`
      : isHome
      ? 'Save Vibe Video Downloader'
      : `Save Vibe ${platformName} Downloader`,
    operatingSystem: 'All',
    applicationCategory: 'MultimediaApplication',
    inLanguage: locale,
    url: pageUrl,
    description: data.description,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    },
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: locale,
    mainEntity: data.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };

  const howToSchema = {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    inLanguage: locale,
    name: isBn
      ? isHome
        ? 'Save Vibe দিয়ে অনলাইনে সোশ্যাল মিডিয়া ভিডিও ডাউনলোড করার নিয়ম'
        : `কীভাবে অনলাইনে ${platformName} ভিডিও ডাউনলোড করবেন`
      : isHome
      ? 'How to Download Social Media Videos Online with Save Vibe'
      : `How to Download ${platformName} Videos Online`,
    description: data.description,
    step: data.howToSteps.map((stepItem, idx) => ({
      '@type': 'HowToStep',
      position: idx + 1,
      name: stepItem.title,
      text: stepItem.description,
    })),
  };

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

export function generateTranscriptJsonLd(locale: Locale = 'en') {
  const isBn = locale === 'bn';
  const data = getLocalizedTranscriptSeo(locale);
  const pageUrl = data.canonicalUrl;
  const homeUrl = isBn ? `${SITE_URL}/bn` : `${SITE_URL}/`;

  const webPageSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${pageUrl}#webpage`,
    url: pageUrl,
    name: data.title,
    description: data.description,
    inLanguage: locale,
    isPartOf: { '@id': `${SITE_URL}/#website` },
    breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    '@id': `${pageUrl}#breadcrumb`,
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: isBn ? 'হোম' : 'Home',
        item: homeUrl,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: isBn ? 'ইউটিউব ট্রান্সক্রিপ্ট ডাউনলোডার' : 'YouTube Transcript Downloader',
        item: pageUrl,
      },
    ],
  };

  const softwareAppSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: isBn
      ? 'Save Vibe ইউটিউব ট্রান্সক্রিপ্ট ডাউনলোডার'
      : 'Save Vibe YouTube Transcript Downloader',
    operatingSystem: 'All',
    applicationCategory: 'UtilitiesApplication',
    inLanguage: locale,
    url: pageUrl,
    description: data.description,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    },
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: locale,
    mainEntity: data.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };

  const howToSchema = {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    inLanguage: locale,
    name: isBn
      ? 'কীভাবে ইউটিউব ভিডিওর ট্রান্সক্রিপ্ট ও সাবটাইটেল ডাউনলোড করবেন'
      : 'How to Extract and Export YouTube Video Transcripts',
    description: data.description,
    step: data.howToSteps.map((stepItem, idx) => ({
      '@type': 'HowToStep',
      position: idx + 1,
      name: stepItem.title,
      text: stepItem.description,
    })),
  };

  return [webPageSchema, breadcrumbSchema, softwareAppSchema, faqSchema, howToSchema];
}
