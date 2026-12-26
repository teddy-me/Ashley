import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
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

const ROOT_DESCRIPTION =
  'Save Vibe is a free all-in-one online social media video downloader. Save public HD MP4 videos or MP3 audio cleanly with no ads or login.';

export async function generateMetadata(): Promise<Metadata> {
  const globalSettings = await getGlobalSettingsCached();
  const verification = extractVerificationMeta(globalSettings.headScripts);
  const siteName = globalSettings.siteName || 'Save Vibe';

  return {
    metadataBase: getMetadataBase(),
    title: {
      default: `${siteName} - Free Social Media Video Downloader Online`,
      template: `%s | ${siteName}`,
    },
    description: ROOT_DESCRIPTION,
    icons: BRAND_ICONS,
    ...(verification ? { verification } : {}),
    openGraph: {
      title: `${siteName} - Free Social Media Video Downloader Online`,
      description: ROOT_DESCRIPTION,
      type: 'website',
      siteName,
      url: `${SITE_URL}/`,
      locale: 'en_US',
      images: [
        {
          url: OG_IMAGE_URL,
          width: 1200,
          height: 630,
          alt: `${siteName} - Free Social Media Video Downloader`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${siteName} - Free Social Media Video Downloader Online`,
      description: ROOT_DESCRIPTION,
      images: [OG_IMAGE_URL],
    },
  };
}

export default async function EnRootLayout({ children }: { children: React.ReactNode }) {
  const [globalSettings, activeLanguages, pageVisibility] = await Promise.all([
    getGlobalSettingsCached(),
    getActiveLanguagesCached(),
    getPageVisibilityMap(),
  ]);

  return (
    <html lang="en" dir="ltr" className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}>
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
