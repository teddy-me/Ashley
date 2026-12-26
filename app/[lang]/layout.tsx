import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import { notFound } from 'next/navigation';
import '../globals.css';
import { BRAND_ICONS, extractVerificationMeta, getMetadataBase } from '@/lib/seo-data';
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
    icons: BRAND_ICONS,
    ...(verification ? { verification } : {}),
  };
}

export default async function DynamicLangLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const code = lang.toLowerCase();

  // Explicit routes handle 'en' (root), 'bn', and 'admin'
  if (code === 'en' || code === 'bn' || code === 'admin' || code === 'api') {
    notFound();
  }

  const [activeLanguages, globalSettings, pageVisibility] = await Promise.all([
    getActiveLanguagesCached(),
    getGlobalSettingsCached(),
    getPageVisibilityMap(),
  ]);

  const langRecord = activeLanguages.find((l) => l.code === code);
  if (!langRecord) {
    notFound();
  }

  return (
    <html
      lang={langRecord.code}
      dir={langRecord.direction}
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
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
