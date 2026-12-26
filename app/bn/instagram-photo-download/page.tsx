import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  buildCmsJsonLdSchemas,
  generateCmsPageMetadata,
  getPublicPageBootstrap,
} from '@/lib/cms-seo';
import { InstagramPhotoPageClient } from '@/components/InstagramPhotoPageClient';

export async function generateMetadata(): Promise<Metadata> {
  return generateCmsPageMetadata('instagram-photo-download', 'bn');
}

export default async function BnInstagramPhotoDownloaderPage() {
  const { content, activeLanguages, siteName, pageStatus } = await getPublicPageBootstrap(
    'bn',
    'instagram-photo-download'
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
      <InstagramPhotoPageClient
        locale="bn"
        cmsContent={content}
        activeLanguages={activeLanguages}
        siteName={siteName}
        pageStatus={pageStatus}
      />
    </>
  );
}
