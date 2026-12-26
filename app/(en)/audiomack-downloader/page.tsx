import React from 'react';
import type { Metadata } from 'next';
import {
  buildCmsJsonLdSchemas,
  generateCmsPageMetadata,
  getPublicPageBootstrap,
} from '@/lib/cms-seo';
import { AudiomackPageClient } from '@/components/AudiomackPageClient';

export async function generateMetadata(): Promise<Metadata> {
  return generateCmsPageMetadata('audiomack-downloader', 'en');
}

export default async function AudiomackDownloaderPage() {
  const { content, activeLanguages, siteName } = await getPublicPageBootstrap(
    'en',
    'audiomack-downloader'
  );
  const schemas = buildCmsJsonLdSchemas(content, siteName);

  return (
    <>
      {schemas.map((schema, idx) => (
        <script
          key={idx}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
        />
      ))}
      <AudiomackPageClient
        locale="en"
        cmsContent={content}
        activeLanguages={activeLanguages}
        siteName={siteName}
      />
    </>
  );
}
