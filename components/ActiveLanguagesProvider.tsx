'use client';

import React, { createContext, useContext } from 'react';
import type { CmsLanguageRecord, PageVisibilityMap } from '@/lib/cms-types';

interface SiteLanguageContextValue {
  activeLanguages: CmsLanguageRecord[];
  siteName?: string;
  pageVisibility?: PageVisibilityMap;
}

const SiteLanguageContext = createContext<SiteLanguageContextValue | null>(null);

export function ActiveLanguagesProvider({
  activeLanguages,
  siteName,
  pageVisibility,
  children,
}: {
  activeLanguages: CmsLanguageRecord[];
  siteName?: string;
  pageVisibility?: PageVisibilityMap;
  children: React.ReactNode;
}) {
  return (
    <SiteLanguageContext.Provider value={{ activeLanguages, siteName, pageVisibility }}>
      {children}
    </SiteLanguageContext.Provider>
  );
}

export function useSiteLanguages(): SiteLanguageContextValue | null {
  return useContext(SiteLanguageContext);
}

export function usePageVisibility(): PageVisibilityMap | undefined {
  return useContext(SiteLanguageContext)?.pageVisibility;
}
