import React from 'react';
import type { Metadata } from 'next';
import {
  buildCmsJsonLdSchemas,
  generateCmsPageMetadata,
  getPublicPageBootstrap,
} from '@/lib/cms-seo';
import { AudiomackPageClient } from '@/components/AudiomackPageClient';

export async function generateMetadata(): Promise<Metadata> {
  return generateCmsPageMetadata('audiomack-downloader', 'bn');
}

export default async function BnAudiomackDownloaderPage() {
  const { content, activeLanguages, siteName } = await getPublicPageBootstrap(
    'bn',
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
        locale="bn"
        cmsContent={content}
        activeLanguages={activeLanguages}
        siteName={siteName}
      />
    </>
  );
}
