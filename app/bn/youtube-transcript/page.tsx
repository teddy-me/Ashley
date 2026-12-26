import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  buildCmsJsonLdSchemas,
  generateCmsPageMetadata,
  getPublicPageBootstrap,
} from '@/lib/cms-seo';
import { TranscriptPageClient } from '@/components/TranscriptPageClient';

export async function generateMetadata(): Promise<Metadata> {
  return generateCmsPageMetadata('youtube-transcript', 'bn');
}

export default async function BnYouTubeTranscriptPage() {
  const { content, siteName, pageStatus } = await getPublicPageBootstrap(
    'bn',
    'youtube-transcript'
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
      <TranscriptPageClient locale="bn" pageStatus={pageStatus} />
    </>
  );
}
