'use client';

import React, { useState } from 'react';
import { HelpCircle, ChevronDown, CheckCircle2, DownloadCloud } from 'lucide-react';
import { PagePlatform } from '@/lib/platforms';
import { getLocalizedPlatformConfig } from '@/lib/platforms-bn';
import { getLocalizedSeoData } from '@/lib/seo-data';
import type { Locale } from '@/lib/i18n';
import type { CmsPageContentRecord } from '@/lib/cms-types';
import { usePageVisibility } from '@/components/ActiveLanguagesProvider';
import { isSubpageVisibleInNav } from '@/lib/page-visibility';

interface FaqSectionProps {
  platform: PagePlatform;
  locale?: Locale;
  cmsContent?: CmsPageContentRecord;
  section?: 'all' | 'howto' | 'faq';
}

export const FaqSection: React.FC<FaqSectionProps> = ({
  platform,
  locale = 'en',
  cmsContent,
  section = 'all',
}) => {
  const isBn = locale === 'bn';
  const fallbackSeo = getLocalizedSeoData(platform, isBn ? 'bn' : 'en');
  const seoInfo = cmsContent
    ? {
        ...fallbackSeo,
        howToSteps:
          cmsContent.howToSteps.length > 0 ? cmsContent.howToSteps : fallbackSeo.howToSteps,
        faqs: cmsContent.faqs.length > 0 ? cmsContent.faqs : fallbackSeo.faqs,
      }
    : fallbackSeo;
  const platformConfig = getLocalizedPlatformConfig(platform, isBn ? 'bn' : 'en');
  const isHome = platform === 'home';
  const isInstaAudio = platform === 'insta-audio';
  const isInstaPhoto = platform === 'instagram-photo-download';
  const isInstaStory = platform === 'instagram-story-downloader';
  const isInstaDp = platform === 'instagram-dp-downloader';
  const isAudiomack = platform === 'audiomack-downloader';
  const pageVisibility = usePageVisibility();
  const youtubeEnabled = isSubpageVisibleInNav(pageVisibility, 'youtube');
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const toggleFaq = (index: number) => {
    setOpenIndex(openIndex === index ? null : index);
  };

  const showHowTo = section === 'all' || section === 'howto';
  const showFaq = section === 'all' || section === 'faq';

  return (
    <section
      className={`relative z-10 w-full max-w-5xl mx-auto px-4 py-10 border-t border-slate-200/80 ${
        section === 'howto' ? 'mt-2' : section === 'faq' ? 'mb-6' : 'my-4'
      }`}
    >
      {/* Step by Step Guide */}
      {showHowTo && (
        <div className={`${showFaq ? 'mb-14' : ''} text-center`}>
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold mb-3">
          <DownloadCloud className="w-3.5 h-3.5 text-blue-600" />
          {isBn ? 'সহজ ধাপে ধাপে নির্দেশিকা' : 'Easy Step-by-Step Guide'}
        </div>
        <h2 className="text-xl sm:text-2xl font-semibold text-[#1E293B] tracking-tight mb-2">
          {isBn
            ? isHome
              ? 'কীভাবে অনলাইনে সোশ্যাল মিডিয়া ভিডিও ডাউনলোড করবেন'
              : isInstaAudio
              ? 'কীভাবে অনলাইনে ইনস্টাগ্রাম অডিও ডাউনলোড করবেন'
              : isInstaPhoto
              ? 'কীভাবে অনলাইনে ইনস্টাগ্রাম ফটো ও ক্যারোসেল ডাউনলোড করবেন'
              : isInstaStory
              ? 'কীভাবে কোয়ালিটি সিলেক্ট করে ইনস্টাগ্রাম স্টোরি ডাউনলোড করবেন'
              : isInstaDp
              ? 'কীভাবে ফুল HD ইনস্টাগ্রাম প্রোফাইল পিকচার (DP) ডাউনলোড করবেন'
              : isAudiomack
              ? 'কীভাবে Audiomack গান সর্বোচ্চ কোয়ালিটি MP3-তে ডাউনলোড করবেন'
              : `কীভাবে অনলাইনে ${platformConfig.name} ভিডিও ডাউনলোড করবেন`
            : isHome
            ? 'How to Download Social Media Videos Online'
            : isInstaAudio
            ? 'How to Download Instagram Audio Online'
            : isInstaPhoto
            ? 'How to Download Instagram Photos & Carousels Online'
            : isInstaStory
            ? 'How to Download Instagram Stories in HD Quality'
            : isInstaDp
            ? 'How to Download Instagram Profile Pictures in 4K & HD'
            : isAudiomack
            ? 'How to Download Audiomack Songs in High Quality MP3'
            : `How to Download ${platformConfig.name} Videos Online`}
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 max-w-xl mx-auto mb-8">
          {isBn
            ? isHome
              ? youtubeEnabled
                ? 'ফেসবুক, ইউটিউব, ইনস্টাগ্রাম, টিকটক ও রেডিটের পাবলিক ভিডিও HD কোয়ালিটিতে সেভ করতে নিচের ৩টি সহজ ধাপ অনুসরণ করুন।'
                : 'ফেসবুক, ইনস্টাগ্রাম, টিকটক ও রেডিটের পাবলিক ভিডিও HD কোয়ালিটিতে সেভ করতে নিচের ৩টি সহজ ধাপ অনুসরণ করুন।'
              : isInstaAudio
              ? 'পাবলিক ইনস্টাগ্রাম রিলস, পোস্ট ও IGTV থেকে MP3 বা M4A অডিও সেভ করতে নিচের ৩টি সহজ ধাপ অনুসরণ করুন।'
              : isInstaPhoto
              ? 'পাবলিক ইনস্টাগ্রাম ফটো ও মাল্টি-স্লাইড ক্যারোসেল ZIP অথবা আলাদাভাবে সেভ করতে নিচের ৩টি সহজ ধাপ অনুসরণ করুন।'
              : isInstaStory
              ? 'পাবলিক ইনস্টাগ্রাম স্টোরি ও হাইলাইটস পছন্দের কোয়ালিটিতে ডাউনলোড করতে নিচের ৩টি সহজ ধাপ অনুসরণ করুন।'
              : isInstaDp
              ? 'ইউজারনেম বা প্রোফাইল URL দিয়ে ফুল রেজোলিউশনের প্রোফাইল ছবি, নাম ও বায়ো দেখতে ও সেভ করতে নিচের ৩টি ধাপ অনুসরণ করুন।'
              : isAudiomack
              ? 'Audiomack গান, অ্যালবাম বা প্লেলিস্টের কভার আর্ট দেখতে, লাইভ শুনতে ও সর্বোচ্চ কোয়ালিটি MP3 সেভ করতে নিচের ৩টি ধাপ অনুসরণ করুন।'
              : `পাবলিক ${platformConfig.name} ভিডিও ও অডিও HD কোয়ালিটিতে সেভ করতে নিচের ৩টি সহজ ধাপ অনুসরণ করুন।`
            : isHome
            ? youtubeEnabled
              ? 'Follow these 3 simple steps to save public Facebook, YouTube, Instagram, TikTok, and Reddit videos in HD quality.'
              : 'Follow these 3 simple steps to save public Facebook, Instagram, TikTok, and Reddit videos in HD quality.'
            : isInstaAudio
            ? 'Follow these 3 simple steps to extract MP3 or M4A audio from public Instagram Reels, posts, and IGTV clips.'
            : isInstaPhoto
            ? 'Follow these 3 simple steps to save public Instagram photos and multi-slide carousels individually or in a single ZIP file.'
            : isInstaStory
            ? 'Follow these 3 simple steps to paste a public Instagram Story link, select your preferred quality, and save it directly.'
            : isInstaDp
            ? 'Follow these 3 simple steps to enter a username or profile URL, preview the full-size DP, and download it cleanly.'
            : isAudiomack
            ? 'Follow these 3 simple steps to preview cover art, play the track live, and save the highest quality MP3.'
            : `Follow these 3 simple steps to save public ${platformConfig.name} videos and audio clips in HD quality.`}
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-left">
          {seoInfo.howToSteps.map((stepItem, idx) => (
            <div
              key={idx}
              className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-2xs hover:shadow-md transition-all duration-200 relative flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 font-bold text-sm flex items-center justify-center border border-blue-100">
                    0{idx + 1}
                  </span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                </div>
                <h3 className="text-sm font-semibold text-[#1E293B] mb-1">{stepItem.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{stepItem.description}</p>
              </div>
            </div>
          ))}
        </div>
        </div>
      )}

      {/* Frequently Asked Questions (All answers remain in DOM for SSR & Googlebot indexing) */}
      {showFaq && (
        <div className="max-w-3xl mx-auto">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-xs font-semibold mb-3">
            <HelpCircle className="w-3.5 h-3.5" />
            {isBn ? 'সচরাচর জিজ্ঞাসিত প্রশ্ন (FAQ)' : 'Frequently Asked Questions'}
          </div>
          <h2 className="text-xl sm:text-2xl font-semibold text-[#1E293B] tracking-tight mb-2">
            {isBn
              ? isHome
                ? 'Save Vibe ভিডিও ডাউনলোডার সম্পর্কিত প্রশ্নোত্তর'
                : `Save Vibe ${platformConfig.name} ডাউনলোডার প্রশ্নোত্তর`
              : isHome
              ? 'Save Vibe Video Downloader FAQs'
              : `Save Vibe ${platformConfig.name} Downloader FAQs`}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            {isBn
              ? isHome
                ? 'Save Vibe দিয়ে সোশ্যাল মিডিয়া ভিডিও ডাউনলোড সংক্রান্ত সাধারণ প্রশ্ন ও উত্তর নিচে দেখুন।'
                : isInstaPhoto
                ? 'ইনস্টাগ্রাম ফটো ও ক্যারোসেল ZIP ডাউনলোড সম্পর্কে সাধারণ প্রশ্নগুলোর উত্তর নিচে দেওয়া হলো।'
                : isInstaStory
                ? 'কোয়ালিটি সিলেক্ট করে ইনস্টাগ্রাম স্টোরি ও হাইলাইট ডাউনলোড সম্পর্কে সাধারণ প্রশ্নগুলোর উত্তর নিচে দেখুন।'
                : isInstaDp
                ? 'ইনস্টাগ্রাম ডিপি ডাউনলোডার 4K সম্পর্কে সাধারণ প্রশ্নগুলোর উত্তর নিচে দেখুন।'
                : `${platformConfig.name} ভিডিও ডাউনলোড সম্পর্কে আপনার সাধারণ প্রশ্নগুলোর উত্তর নিচে দেওয়া হলো।`
              : isHome
              ? 'Got questions about downloading social media videos with Save Vibe? Find quick answers below.'
              : isInstaPhoto
              ? 'Got questions about downloading Instagram photos or carousel ZIPs? Find quick answers below.'
              : isInstaStory
              ? 'Got questions about selecting quality and downloading Instagram Stories or Highlights? Find quick answers below.'
              : isInstaDp
              ? 'Got questions about viewing or downloading full-resolution Instagram profile pictures? Find quick answers below.'
              : `Got questions about downloading ${platformConfig.name} videos? Find all the quick answers below.`}
          </p>
        </div>

        <div className="space-y-3">
          {seoInfo.faqs.map((faq, idx) => {
            const isOpen = openIndex === idx;
            return (
              <details
                key={idx}
                open={isOpen}
                onToggle={(e) => {
                  const target = e.currentTarget;
                  if (target.open && openIndex !== idx) {
                    setOpenIndex(idx);
                  } else if (!target.open && openIndex === idx) {
                    setOpenIndex(null);
                  }
                }}
                className="group bg-white rounded-xl border border-slate-200/80 shadow-2xs transition-all duration-200 overflow-hidden"
              >
                <summary
                  onClick={(e) => {
                    e.preventDefault();
                    toggleFaq(idx);
                  }}
                  className="w-full list-none flex items-center justify-between p-4 text-left font-semibold text-[#1E293B] text-xs sm:text-sm cursor-pointer focus:outline-none focus:bg-slate-50/80 [&::-webkit-details-marker]:hidden"
                >
                  <span className="pr-4">{faq.question}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-blue-600' : ''
                    }`}
                  />
                </summary>
                <div className="px-4 pb-4 pt-2 text-xs text-slate-600 leading-relaxed border-t border-slate-100 bg-slate-50/30">
                  {faq.answer}
                </div>
              </details>
            );
          })}
          </div>
        </div>
      )}
    </section>
  );
};
