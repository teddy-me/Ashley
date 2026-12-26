import { NextRequest, NextResponse } from 'next/server';
import { getAdminSession, isSameOriginMutation } from '@/lib/admin-auth';
import {
  bulkUpdatePageVisibility,
  listPageVisibility,
  updatePageVisibility,
} from '@/lib/cms-store';
import {
  pageVisibilityBulkUpdateSchema,
  pageVisibilityUpdateSchema,
} from '@/lib/cms-types';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const records = await listPageVisibility();
  return NextResponse.json({ success: true, data: records });
}

export async function PUT(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!isSameOriginMutation(req)) {
    return NextResponse.json({ success: false, error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const raw = await req.json().catch(() => null);
    if (!raw || typeof raw !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    if ('updates' in raw) {
      const bulkParsed = pageVisibilityBulkUpdateSchema.safeParse(raw);
      if (!bulkParsed.success) {
        return NextResponse.json(
          {
            success: false,
            error: bulkParsed.error.issues[0]?.message || 'Invalid bulk visibility update payload.',
          },
          { status: 400 }
        );
      }
      const updated = await bulkUpdatePageVisibility(bulkParsed.data.updates);
      return NextResponse.json({ success: true, data: updated, revalidated: true });
    }

    const parsed = pageVisibilityUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid page visibility payload.',
        },
        { status: 400 }
      );
    }

    const updated = await updatePageVisibility(parsed.data);
    const all = await listPageVisibility();
    return NextResponse.json({ success: true, data: all, updated, revalidated: true });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to update page visibility status.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  return PUT(req);
}
