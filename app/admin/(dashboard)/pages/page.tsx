import React from 'react';
import { listPageVisibility } from '@/lib/cms-store';
import { PageVisibilityManagerClient } from '@/components/admin/PageVisibilityManagerClient';

export const dynamic = 'force-dynamic';

export default async function AdminPageVisibilityPage() {
  const initialRecords = await listPageVisibility();
  return <PageVisibilityManagerClient initialRecords={initialRecords} />;
}
