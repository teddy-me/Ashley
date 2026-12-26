import {
  PagePlatform,
  PlatformConfig,
  PLATFORMS,
  HOME_PLATFORM_CONFIG,
  INSTA_AUDIO_PLATFORM_CONFIG,
  INSTAGRAM_PHOTO_PLATFORM_CONFIG,
  INSTAGRAM_STORY_PLATFORM_CONFIG,
  INSTAGRAM_DP_PLATFORM_CONFIG,
  AUDIOMACK_PLATFORM_CONFIG,
} from './platforms';
import { isYouTubeDownloaderEnabled } from './feature-flags';

export interface LocalizedPlatformCopy {
  name: string;
  heroTitle: string;
  heroSubtitle: string;
  placeholder: string;
}

export const BN_PLATFORM_COPY: Record<PagePlatform, LocalizedPlatformCopy> = {
  home: {
    name: 'সোশ্যাল মিডিয়া',
    heroTitle: 'যেকোনো সোশ্যাল মিডিয়া ভিডিও ডাউনলোড করুন HD কোয়ালিটিতে',
    heroSubtitle: isYouTubeDownloaderEnabled()
      ? 'Save Vibe হলো ফেসবুক, ইউটিউব, ইনস্টাগ্রাম, টিকটক এবং রেডিট ভিডিও ডাউনলোডের দ্রুত ও নিরাপদ অনলাইন টুল। যেকোনো পাবলিক ভিডিও লিংক নিচে পেস্ট করে মুহূর্তেই সাউন্ডসহ HD MP4 বা MP3 সেভ করুন।'
      : 'Save Vibe হলো ফেসবুক, ইনস্টাগ্রাম, টিকটক এবং রেডিট ভিডিও ডাউনলোডের দ্রুত ও নিরাপদ অনলাইন টুল। যেকোনো পাবলিক ভিডিও লিংক নিচে পেস্ট করে মুহূর্তেই সাউন্ডসহ HD MP4 বা MP3 সেভ করুন।',
    placeholder: isYouTubeDownloaderEnabled()
      ? 'এখানে ফেসবুক, ইউটিউব, ইনস্টাগ্রাম, টিকটক বা রেডিট ভিডিওর লিংক পেস্ট করুন...'
      : 'এখানে ফেসবুক, ইনস্টাগ্রাম, টিকটক বা রেডিট ভিডিওর লিংক পেস্ট করুন...',
  },
  facebook: {
    name: 'ফেসবুক',
    heroTitle: 'ফেসবুক ভিডিও ও রিলস ডাউনলোড করুন Full HD-তে',
    heroSubtitle:
      'পাবলিক ফেসবুক ভিডিও, রিলস (Reels) এবং Watch ক্লিপ সহজেই 1080p Full HD বা 720p কোয়ালিটিতে ডাউনলোড করুন। নিচে লিংক পেস্ট করে MP4 ভিডিও বা MP3 অডিও সেভ করুন সম্পূর্ণ ফ্রিতে।',
    placeholder: 'ফেসবুক ভিডিও, রিলস বা fb.watch লিংক এখানে পেস্ট করুন...',
  },
  youtube: {
    name: 'ইউটিউব',
    heroTitle: 'ইউটিউব ভিডিও ও শর্টস ডাউনলোড করুন 4K ও HD-তে',
    heroSubtitle:
      'পাবলিক ইউটিউব ভিডিও, ইউটিউব শর্টস এবং অডিও ট্র্যাক 4K, 1080p Full HD MP4 কিংবা MP3 ফরম্যাটে সেভ করুন। শুরু করতে নিচে যেকোনো ইউটিউব লিংক পেস্ট করুন।',
    placeholder: 'ইউটিউব ভিডিও বা শর্টস (Shorts) লিংক এখানে পেস্ট করুন...',
  },
  instagram: {
    name: 'ইনস্টাগ্রাম',
    heroTitle: 'ইনস্টাগ্রাম রিলস ও ভিডিও ডাউনলোড করুন অরিজিনাল HD-তে',
    heroSubtitle:
      'কোনো লগইন বা অ্যাপ ছাড়াই পাবলিক ইনস্টাগ্রাম রিলস, IGTV এবং ভিডিও পোস্ট মূল HD MP4 কোয়ালিটিতে সেভ করুন। সরাসরি ব্রাউজারে ডাউনলোড করতে নিচে লিংক দিন।',
    placeholder: 'ইনস্টাগ্রাম রিলস, IGTV বা পোস্টের লিংক এখানে পেস্ট করুন...',
  },
  tiktok: {
    name: 'টিকটক',
    heroTitle: 'ওয়াটারমার্ক ছাড়া টিকটক ভিডিও ডাউনলোড করুন',
    heroSubtitle:
      'লোগো বা ওয়াটারমার্ক ছাড়াই পরিষ্কার HD MP4 ফরম্যাটে পাবলিক টিকটক ভিডিও ডাউনলোড করুন। ফোনে বা কম্পিউটারে সরাসরি সেভ করতে নিচে টিকটক লিংক পেস্ট করুন।',
    placeholder: 'টিকটক ভিডিওর লিংক পেস্ট করুন (যেমন: https://vm.tiktok.com/...)...',
  },
  reddit: {
    name: 'রেডিট',
    heroTitle: 'সাউন্ডসহ রেডিট ভিডিও ডাউনলোড করুন HD-তে',
    heroSubtitle:
      'যেকোনো পাবলিক রেডিট ভিডিও, v.redd.it ক্লিপ এবং GIF অরিজিনাল অডিওসহ 1080p বা 720p HD MP4 ফরম্যাটে সেভ করুন। নিচে রেডিট পোস্ট বা শেয়ার লিংক পেস্ট করুন।',
    placeholder: 'রেডিট ভিডিও পোস্টের লিংক পেস্ট করুন (যেমন: https://www.reddit.com/r/...)...',
  },
  'insta-audio': {
    name: 'ইনস্টাগ্রাম অডিও',
    heroTitle: 'ইনস্টাগ্রাম অডিও ডাউনলোড করুন MP3 ও M4A-তে',
    heroSubtitle:
      'কোনো লগইন বা অ্যাপ ছাড়াই পাবলিক ইনস্টাগ্রাম রিলস, ভিডিও পোস্ট ও IGTV থেকে ক্লিয়ার অডিও বের করুন। সরাসরি অরিজিনাল M4A বা ব্রাউজারে কনভার্ট করে MP3 ফরম্যাটে সেভ করুন।',
    placeholder: 'ইনস্টাগ্রাম রিলস, পোস্ট বা IGTV লিংক এখানে পেস্ট করুন...',
  },
  'instagram-photo-download': {
    name: 'ইনস্টাগ্রাম ফটো',
    heroTitle: 'ইনস্টাগ্রাম ফটো ও ক্যারোসেল স্লাইড ডাউনলোড করুন HD-তে',
    heroSubtitle:
      'পাবলিক ইনস্টাগ্রাম সিঙ্গেল ছবি ও মাল্টি-স্লাইড ক্যারোসেল পোস্ট অরিজিনাল কোয়ালিটিতে সেভ করুন। প্রতিটি ছবি আলাদাভাবে অথবা সবগুলো স্লাইড একসাথে একটি ZIP ফাইলে ডাউনলোড করুন।',
    placeholder: 'ইনস্টাগ্রাম ফটো বা ক্যারোসেল পোস্টের লিংক এখানে পেস্ট করুন...',
  },
  'instagram-story-downloader': {
    name: 'ইনস্টাগ্রাম স্টোরি',
    heroTitle: 'ইনস্টাগ্রাম স্টোরি ডাউনলোড করুন পছন্দের HD কোয়ালিটিতে',
    heroSubtitle:
      'পাবলিক ইনস্টাগ্রাম স্টোরি ও হাইলাইটস ২৪ ঘণ্টায় মুছে যাওয়ার আগেই সেভ করুন। নিচে স্টোরি লিংক পেস্ট করে আপনার পছন্দের ডাউনলোড কোয়ালিটি সিলেক্ট করুন এবং সরাসরি ডাউনলোড করুন।',
    placeholder: 'ইনস্টাগ্রাম স্টোরি বা হাইলাইট লিংক এখানে পেস্ট করুন...',
  },
  'instagram-dp-downloader': {
    name: 'ইনস্টাগ্রাম ডিপি 4K',
    heroTitle: 'ইনস্টাগ্রাম ডিপি ডাউনলোডার 4K ও ফুল HD',
    heroSubtitle:
      'যেকোনো ইনস্টাগ্রাম ইউজারনেম বা প্রোফাইল লিংক দিয়ে ফুল রেজোলিউশনের প্রোফাইল পিকচার (DP), পূর্ণ নাম ও বায়ো দেখুন এবং সরাসরি HD কোয়ালিটিতে ডাউনলোড করুন।',
    placeholder: 'ইনস্টাগ্রাম ইউজারনেম (যেমন: @cristiano) বা প্রোফাইল লিংক লিখুন...',
  },
  'audiomack-downloader': {
    name: 'অডিওম্যাক MP3',
    heroTitle: 'Audiomack MP3 ডাউনলোডার',
    heroSubtitle:
      'Audiomack-এর গান, অ্যালবাম বা প্লেলিস্টের লিংক পেস্ট করে সর্বোচ্চ কোয়ালিটির MP3 ডাউনলোড করুন। সাথে থাকছে ফুল রেজোলিউশন কভার আর্ট, শিল্পী ও অ্যালবামের তথ্য, সময়কাল এবং সরাসরি লাইভ প্লে বাটন।',
    placeholder: 'Audiomack গান, অ্যালবাম বা প্লেলিস্টের লিংক পেস্ট করুন...',
  },
};

export function getLocalizedPlatformConfig(
  platform: PagePlatform,
  locale: 'en' | 'bn' = 'en'
): PlatformConfig {
  const base =
    platform === 'home'
      ? HOME_PLATFORM_CONFIG
      : platform === 'insta-audio'
      ? INSTA_AUDIO_PLATFORM_CONFIG
      : platform === 'instagram-photo-download'
      ? INSTAGRAM_PHOTO_PLATFORM_CONFIG
      : platform === 'instagram-story-downloader'
      ? INSTAGRAM_STORY_PLATFORM_CONFIG
      : platform === 'instagram-dp-downloader'
      ? INSTAGRAM_DP_PLATFORM_CONFIG
      : platform === 'audiomack-downloader'
      ? AUDIOMACK_PLATFORM_CONFIG
      : PLATFORMS[platform] || HOME_PLATFORM_CONFIG;
  if (locale !== 'bn') return base;

  const bnCopy = BN_PLATFORM_COPY[platform] || BN_PLATFORM_COPY.home;
  return {
    ...base,
    name: bnCopy.name,
    path: base.path === '/' ? '/bn' : `/bn${base.path}`,
    heroTitle: bnCopy.heroTitle,
    heroSubtitle: bnCopy.heroSubtitle,
    placeholder: bnCopy.placeholder,
  };
}
