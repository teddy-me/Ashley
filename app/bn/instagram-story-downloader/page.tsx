import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  buildCmsJsonLdSchemas,
  generateCmsPageMetadata,
  getPublicPageBootstrap,
} from '@/lib/cms-seo';
import { InstagramStoryPageClient } from '@/components/InstagramStoryPageClient';

export async function generateMetadata(): Promise<Metadata> {
  return generateCmsPageMetadata('instagram-story-downloader', 'bn');
}

export default async function BnInstagramStoryDownloaderPage() {
  const { content, activeLanguages, siteName, pageStatus } = await getPublicPageBootstrap(
    'bn',
    'instagram-story-downloader'
  );
  if (pageStatus === 'draft') notFound();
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
      <InstagramStoryPageClient
        locale="bn"
        cmsContent={content}
        activeLanguages={activeLanguages}
        siteName={siteName}
        pageStatus={pageStatus}
      />
    </>
  );
}
