import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono, Noto_Sans_Bengali } from 'next/font/google';
import { notFound } from 'next/navigation';
import '../globals.css';
import {
  SITE_URL,
  OG_IMAGE_URL,
  BRAND_ICONS,
  extractVerificationMeta,
  getMetadataBase,
} from '@/lib/seo-data';
import {
  getActiveLanguagesCached,
  getGlobalSettingsCached,
  getPageVisibilityMap,
} from '@/lib/cms-store';

export const dynamic = 'force-dynamic';
import { MaintenanceView } from '@/components/MaintenanceView';
import { CustomScriptInjector } from '@/components/CustomScriptInjector';
import { ActiveLanguagesProvider } from '@/components/ActiveLanguagesProvider';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const notoSansBengali = Noto_Sans_Bengali({
  subsets: ['bengali', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-bengali',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#1877F2',
};

const BN_ROOT_DESC =
  'Save Vibe হলো একটি ফ্রি অল-ইন-ওয়ান অনলাইন ভিডিও ডাউনলোডার। কোনো লগইন বা বিজ্ঞাপন ছাড়াই পাবলিক HD MP4 ভিডিও ও MP3 অডিও সেভ করুন।';

const BN_OG_DESC =
  'বিজ্ঞাপন ও লগইন ছাড়াই যেকোনো ডিভাইস থেকে HD কোয়ালিটির ভিডিও ও অডিও সেভ করার একটি পরিচ্ছন্ন অল-ইন-ওয়ান অনলাইন প্ল্যাটফর্ম।';

export async function generateMetadata(): Promise<Metadata> {
  const globalSettings = await getGlobalSettingsCached();
  const verification = extractVerificationMeta(globalSettings.headScripts);
  const siteName = globalSettings.siteName || 'Save Vibe';

  return {
    metadataBase: getMetadataBase(),
    title: {
      default: `${siteName} বাংলা - ফ্রি অনলাইন ভিডিও ও ট্রান্সক্রিপ্ট ডাউনলোডার`,
      template: `%s | ${siteName}`,
    },
    description: BN_ROOT_DESC,
    icons: BRAND_ICONS,
    ...(verification ? { verification } : {}),
    openGraph: {
      title: `${siteName} বাংলা - ফ্রি অনলাইন ভিডিও ডাউনলোডার`,
      description: BN_OG_DESC,
      type: 'website',
      siteName,
      url: `${SITE_URL}/bn`,
      locale: 'bn_BD',
      images: [
        {
          url: OG_IMAGE_URL,
          width: 1200,
          height: 630,
          alt: `${siteName} বাংলা - ফ্রি ভিডিও ডাউনলোডার`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${siteName} বাংলা - ফ্রি অনলাইন ভিডিও ডাউনলোডার`,
      description: BN_OG_DESC,
      images: [OG_IMAGE_URL],
    },
  };
}

export default async function BnRootLayout({ children }: { children: React.ReactNode }) {
  const [globalSettings, activeLanguages, pageVisibility] = await Promise.all([
    getGlobalSettingsCached(),
    getActiveLanguagesCached(),
    getPageVisibilityMap(),
  ]);

  const isBnActive = activeLanguages.some((l) => l.code === 'bn');
  if (!isBnActive) {
    notFound();
  }

  return (
    <html
      lang="bn"
      dir="ltr"
      className={`${plusJakartaSans.variable} ${notoSansBengali.variable} ${jetbrainsMono.variable}`}
    >
      <body
        className="font-sans antialiased bg-[#F8FAFC] text-[#1E293B] selection:bg-[#1877F2]/20 selection:text-[#1877F2]"
        suppressHydrationWarning
      >
        <CustomScriptInjector
          headScripts={globalSettings.headScripts}
          bodyScripts={globalSettings.bodyScripts}
        />
        {globalSettings.maintenanceMode ? (
          <MaintenanceView
            siteName={globalSettings.siteName}
            message={globalSettings.maintenanceMessage}
          />
        ) : (
          <ActiveLanguagesProvider
            activeLanguages={activeLanguages}
            siteName={globalSettings.siteName}
            pageVisibility={pageVisibility}
          >
            {children}
          </ActiveLanguagesProvider>
        )}
      </body>
    </html>
  );
}
