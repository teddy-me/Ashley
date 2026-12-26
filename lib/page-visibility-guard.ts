import { NextResponse } from 'next/server';
import { getPageVisibilityStatus } from './cms-store';
import type { CmsManagedSubpageSlug } from './cms-types';
import { DRAFT_UNAVAILABLE_MESSAGE, PAUSED_MAINTENANCE_MESSAGE } from './page-visibility';

export async function checkPageApiAvailability(
  slug: CmsManagedSubpageSlug
): Promise<NextResponse | null> {
  const status = await getPageVisibilityStatus(slug);
  if (status === 'active') {
    return null;
  }
  if (status === 'paused') {
    return NextResponse.json(
      {
        success: false,
        error: PAUSED_MAINTENANCE_MESSAGE,
        errorCode: 'SERVICE_PAUSED',
      },
      { status: 503 }
    );
  }
  return NextResponse.json(
    {
      success: false,
      error: DRAFT_UNAVAILABLE_MESSAGE,
      errorCode: 'SERVICE_UNAVAILABLE',
    },
    { status: 403 }
  );
}
