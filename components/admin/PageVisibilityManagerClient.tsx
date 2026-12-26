'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  AlertCircle,
  PauseCircle,
  FileWarning,
  ExternalLink,
  Eye,
  EyeOff,
  Search,
  RefreshCw,
} from 'lucide-react';
import type {
  CmsManagedSubpageSlug,
  CmsPageVisibilityRecord,
  PageVisibilityStatus,
} from '@/lib/cms-types';
import { MANAGED_SUBPAGES_META } from '@/lib/page-visibility';

interface PageVisibilityManagerClientProps {
  initialRecords: CmsPageVisibilityRecord[];
}

const STATUS_OPTIONS: Array<{
  value: PageVisibilityStatus;
  label: string;
  shortDesc: string;
  activeClass: string;
  dotClass: string;
}> = [
  {
    value: 'active',
    label: 'Active',
    shortDesc: 'Visible everywhere · index, follow · API allowed',
    activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-xs',
    dotClass: 'bg-emerald-500',
  },
  {
    value: 'paused',
    label: 'Paused',
    shortDesc: 'Hidden from menus · 200 OK · SEO kept · API blocked',
    activeClass: 'bg-amber-500 text-white border-amber-500 shadow-xs',
    dotClass: 'bg-amber-500',
  },
  {
    value: 'draft',
    label: 'Draft',
    shortDesc: 'Hidden everywhere + sitemap · 404 · noindex · API blocked',
    activeClass: 'bg-rose-600 text-white border-rose-600 shadow-xs',
    dotClass: 'bg-rose-500',
  },
];

function getStatusBadge(status: PageVisibilityStatus) {
  if (status === 'active') {
    return {
      text: 'Active',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      robots: 'index, follow',
      sitemap: 'Included',
      api: 'Open',
      http: '200 OK',
    };
  }
  if (status === 'paused') {
    return {
      text: 'Paused (Maintenance)',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
      robots: 'index, follow',
      sitemap: 'Kept (SEO safe)',
      api: 'Blocked (503)',
      http: '200 OK',
    };
  }
  return {
    text: 'Draft (Hidden)',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
    robots: 'noindex, nofollow',
    sitemap: 'Excluded',
    api: 'Blocked (403)',
    http: '404 Not Found',
  };
}

export function PageVisibilityManagerClient({
  initialRecords,
}: PageVisibilityManagerClientProps) {
  const [records, setRecords] = useState<CmsPageVisibilityRecord[]>(initialRecords);
  const [savingSlug, setSavingSlug] = useState<CmsManagedSubpageSlug | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [query, setQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | PageVisibilityStatus>('all');

  const statusMap = useMemo(() => {
    const map = new Map<CmsManagedSubpageSlug, CmsPageVisibilityRecord>();
    for (const r of records) {
      map.set(r.pageSlug, r);
    }
    return map;
  }, [records]);

  const counts = useMemo(() => {
    let active = 0;
    let paused = 0;
    let draft = 0;
    for (const meta of MANAGED_SUBPAGES_META) {
      const s = statusMap.get(meta.slug)?.status ?? 'active';
      if (s === 'active') active++;
      else if (s === 'paused') paused++;
      else draft++;
    }
    return { total: MANAGED_SUBPAGES_META.length, active, paused, draft };
  }, [statusMap]);

  const filteredPages = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MANAGED_SUBPAGES_META.filter((meta) => {
      const st = statusMap.get(meta.slug)?.status ?? 'active';
      if (filterStatus !== 'all' && st !== filterStatus) return false;
      if (!q) return true;
      return (
        meta.label.toLowerCase().includes(q) ||
        meta.path.toLowerCase().includes(q) ||
        meta.slug.toLowerCase().includes(q) ||
        meta.category.toLowerCase().includes(q)
      );
    });
  }, [query, filterStatus, statusMap]);

  const handleUpdateStatus = async (
    slug: CmsManagedSubpageSlug,
    nextStatus: PageVisibilityStatus
  ) => {
    const current = statusMap.get(slug)?.status ?? 'active';
    if (current === nextStatus) return;

    setSavingSlug(slug);
    setStatusMsg('');
    setErrorMsg('');

    try {
      const res = await fetch('/api/admin/pages', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ pageSlug: slug, status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to update status for /${slug}.`);
      }
      if (Array.isArray(json.data)) {
        setRecords(json.data);
      } else {
        setRecords((prev) =>
          prev.map((r) =>
            r.pageSlug === slug
              ? { ...r, status: nextStatus, updatedAt: new Date().toISOString() }
              : r
          )
        );
      }
      const meta = MANAGED_SUBPAGES_META.find((m) => m.slug === slug);
      setStatusMsg(
        `${meta?.label || slug} (${meta?.path || `/${slug}`}) updated to ${nextStatus.toUpperCase()} — live site, sitemap.xml, and API rules updated immediately.`
      );
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to save page visibility status.'
      );
    } finally {
      setSavingSlug(null);
    }
  };

  const handleBulkAction = async (targetStatus: PageVisibilityStatus) => {
    setBulkSaving(true);
    setStatusMsg('');
    setErrorMsg('');

    try {
      const updates = filteredPages.map((m) => ({
        pageSlug: m.slug,
        status: targetStatus,
      }));
      if (updates.length === 0) return;

      const res = await fetch('/api/admin/pages', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ updates }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to apply bulk status update.');
      }
      if (Array.isArray(json.data)) {
        setRecords(json.data);
      }
      setStatusMsg(
        `Updated ${updates.length} page${updates.length === 1 ? '' : 's'} to ${targetStatus.toUpperCase()} immediately.`
      );
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to apply bulk update.'
      );
    } finally {
      setBulkSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight text-balance">
            Page Visibility Management
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Control visibility, SEO indexing rules, sitemap inclusion, and backend API access for every tool sub-page in real time without restarting the server.
          </p>
        </div>
      </div>

      {/* Mode Legend & Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => setFilterStatus(filterStatus === 'active' ? 'all' : 'active')}
          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
            filterStatus === 'active'
              ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-200'
              : 'bg-white border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <Eye className="w-3.5 h-3.5" />
              Active (Live)
            </span>
            <span className="text-xl font-bold text-slate-900">{counts.active}</span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Shown in homepage, 3-line menu, footer &amp; sitemap.xml. Downloader works with{' '}
            <code className="font-mono text-slate-800">index, follow</code>.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilterStatus(filterStatus === 'paused' ? 'all' : 'paused')}
          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
            filterStatus === 'paused'
              ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-200'
              : 'bg-white border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
              <PauseCircle className="w-3.5 h-3.5" />
              Paused (Maintenance)
            </span>
            <span className="text-xl font-bold text-slate-900">{counts.paused}</span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Hidden from menus, kept in sitemap.xml &amp; returns 200 OK with{' '}
            <code className="font-mono text-slate-800">index, follow</code>. Input &amp; API paused.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilterStatus(filterStatus === 'draft' ? 'all' : 'draft')}
          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
            filterStatus === 'draft'
              ? 'bg-rose-50 border-rose-400 ring-2 ring-rose-200'
              : 'bg-white border-slate-200 hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
              <EyeOff className="w-3.5 h-3.5" />
              Draft (Hidden)
            </span>
            <span className="text-xl font-bold text-slate-900">{counts.draft}</span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Hidden from menus &amp; sitemap.xml. Direct URL shows 404 with{' '}
            <code className="font-mono text-slate-800">noindex, nofollow</code>. API blocked.
          </p>
        </button>
      </div>

      {/* Feedback banners */}
      {statusMsg && (
        <div className="flex items-center gap-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-4 py-3">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages (e.g., facebook, youtube, insta-audio)..."
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/20 focus:border-[#1877F2]"
          />
        </div>

        <div className="flex items-center flex-wrap gap-2">
          {filterStatus !== 'all' && (
            <button
              type="button"
              onClick={() => setFilterStatus('all')}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              Show All ({counts.total})
            </button>
          )}
          <button
            type="button"
            disabled={bulkSaving || filteredPages.length === 0}
            onClick={() => handleBulkAction('active')}
            className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            Set Shown Active
          </button>
          <button
            type="button"
            disabled={bulkSaving || filteredPages.length === 0}
            onClick={() => handleBulkAction('paused')}
            className="px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            Pause Shown
          </button>
        </div>
      </div>

      {/* Sub-pages List */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
        {filteredPages.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileWarning className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-700">No sub-pages match your filter.</p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFilterStatus('all');
              }}
              className="text-xs font-semibold text-[#1877F2] hover:underline cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          filteredPages.map((meta) => {
            const record = statusMap.get(meta.slug);
            const currentStatus: PageVisibilityStatus = record?.status ?? 'active';
            const badge = getStatusBadge(currentStatus);
            const isSaving = savingSlug === meta.slug || bulkSaving;
            const formattedTime = record?.updatedAt
              ? new Date(record.updatedAt).toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '';

            return (
              <div
                key={meta.slug}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
              >
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex items-center flex-wrap gap-2">
                    <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                      {meta.label}
                    </h2>
                    <Link
                      href={meta.path}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono text-slate-600 bg-slate-100 hover:bg-slate-200 hover:text-slate-900 rounded transition-colors"
                    >
                      <span>{meta.path}</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold border rounded ${badge.className}`}
                    >
                      {badge.text}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600">{meta.description}</p>

                  {/* Compact Technical Impact Summary */}
                  <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                    <span>
                      HTTP: <strong className="text-slate-700 font-medium">{badge.http}</strong>
                    </span>
                    <span>
                      Robots:{' '}
                      <code className="font-mono text-slate-700">{badge.robots}</code>
                    </span>
                    <span>
                      Sitemap:{' '}
                      <strong className="text-slate-700 font-medium">{badge.sitemap}</strong>
                    </span>
                    <span>
                      API: <strong className="text-slate-700 font-medium">{badge.api}</strong>
                    </span>
                    <span className="text-slate-400">
                      Endpoint: <code className="font-mono">{meta.apiHint}</code>
                    </span>
                    {formattedTime && (
                      <span className="text-slate-400">Updated {formattedTime}</span>
                    )}
                  </div>
                </div>

                {/* 3-option Status Selector */}
                <div className="flex items-center gap-2 shrink-0">
                  {isSaving && (
                    <RefreshCw className="w-4 h-4 text-slate-400 animate-spin shrink-0" />
                  )}
                  <div
                    role="radiogroup"
                    aria-label={`Visibility status for ${meta.label}`}
                    className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-1 gap-1"
                  >
                    {STATUS_OPTIONS.map((opt) => {
                      const isSelected = currentStatus === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          disabled={isSaving}
                          onClick={() => handleUpdateStatus(meta.slug, opt.value)}
                          title={opt.shortDesc}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                            isSelected
                              ? opt.activeClass
                              : 'bg-transparent border-transparent text-slate-600 hover:text-slate-900 hover:bg-white'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isSelected ? 'bg-white' : opt.dotClass
                            }`}
                          />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Reference Note */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-600 space-y-1">
        <p className="font-semibold text-slate-800">How Page Visibility Works</p>
        <p>
          Changes are saved directly to the database and immediately purge Next.js route caches and{' '}
          <code className="font-mono">sitemap.xml</code>. When a page is set to{' '}
          <strong>Paused</strong>, users visiting the URL directly still see its SEO article and
          FAQ (HTTP 200 OK, <code className="font-mono">index, follow</code>) while the downloader
          form is replaced by the maintenance notice and backend API requests are blocked.
        </p>
      </div>
    </div>
  );
}
