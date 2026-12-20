import React from 'react';
import type { Metadata } from 'next';
import {
  buildCmsJsonLdSchemas,
  generateCmsPageMetadata,
  getPublicPageBootstrap,
} from '@/lib/cms-seo';
import { TranscriptPageClient } from '@/components/TranscriptPageClient';

export async function generateMetadata(): Promise<Metadata> {
  return generateCmsPageMetadata('youtube-transcript', 'en');
}

export default async function YouTubeTranscriptPage() {
  const { content, siteName } = await getPublicPageBootstrap('en', 'youtube-transcript');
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
      <TranscriptPageClient locale="en" />
    </>
  );
}
