import fs from 'fs';
import os from 'os';
import path from 'path';
import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';
import {
  CmsBlogPostRecord,
  CmsDownloadLogRecord,
  CmsGlobalSettingsRecord,
  CmsLanguageRecord,
  CmsManagedSubpageSlug,
  CmsPageContentRecord,
  CmsPageSlug,
  CmsPageVisibilityRecord,
  CmsPlatformConfigRecord,
  CmsPlatformKey,
  DashboardMetricsResponse,
  MANAGED_SUBPAGE_SLUGS,
  PAGE_SLUGS,
  PLATFORM_KEYS,
  PageVisibilityMap,
  PageVisibilityStatus,
  sanitizeBlogSlug,
} from './cms-types';
import {
  buildAllDefaultContents,
  buildDefaultBlogPosts,
  buildDefaultGlobalSettings,
  buildDefaultLanguages,
  buildDefaultPageContent,
  buildDefaultPageVisibility,
  buildDefaultPlatformConfigs,
} from './cms-defaults';
import { getDefaultPageVisibilityStatus } from './page-visibility';
import { getPrismaClient } from './prisma';

const BUNDLED_DATA_DIR = path.resolve(process.cwd(), '.savevibe-data');
const BUNDLED_CMS_STORE_FILE = path.resolve(BUNDLED_DATA_DIR, 'cms-store.json');
const TMP_DATA_DIR = path.resolve(os.tmpdir(), '.savevibe-data');
const TMP_CMS_STORE_FILE = path.resolve(TMP_DATA_DIR, 'cms-store.json');

const IS_SERVERLESS_READONLY = Boolean(
  process.env.VERCEL ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.AWS_EXECUTION_ENV ||
    process.env.NOW_REGION
);

interface FileStoreSchema {
  languages: CmsLanguageRecord[];
  contents: CmsPageContentRecord[];
  platformConfigs: CmsPlatformConfigRecord[];
  globalSettings: CmsGlobalSettingsRecord;
  downloadLogs: CmsDownloadLogRecord[];
  blogPosts: CmsBlogPostRecord[];
  pageVisibility: CmsPageVisibilityRecord[];
}

declare global {
  var __savevibeMemoryStore: FileStoreSchema | undefined;
}

function buildInitialStore(): FileStoreSchema {
  return {
    languages: buildDefaultLanguages(),
    contents: buildAllDefaultContents(),
    platformConfigs: buildDefaultPlatformConfigs(),
    globalSettings: buildDefaultGlobalSettings(),
    downloadLogs: [],
    blogPosts: buildDefaultBlogPosts(),
    pageVisibility: buildDefaultPageVisibility(),
  };
}

function normalizeParsedStore(raw: string): FileStoreSchema {
  const parsed = JSON.parse(raw) as Partial<FileStoreSchema>;
  const defaultPlatforms = buildDefaultPlatformConfigs();
  const storedPlatforms = Array.isArray(parsed.platformConfigs) ? parsed.platformConfigs : [];
  const platformMap = new Map(storedPlatforms.map((p) => [p.platform, p]));
  const mergedPlatforms = defaultPlatforms.map((def) => platformMap.get(def.platform) || def);

  const defaultVisibility = buildDefaultPageVisibility();
  const storedVisibility = Array.isArray(parsed.pageVisibility) ? parsed.pageVisibility : [];
  const visibilityMap = new Map(storedVisibility.map((v) => [v.pageSlug, v]));
  const mergedVisibility: CmsPageVisibilityRecord[] = defaultVisibility.map((def) => {
    const found = visibilityMap.get(def.pageSlug);
    if (
      found &&
      (found.status === 'active' || found.status === 'paused' || found.status === 'draft')
    ) {
      return {
        pageSlug: def.pageSlug,
        status: found.status,
        updatedAt: found.updatedAt || def.updatedAt,
      };
    }
    return def;
  });

  const defaultContents = buildAllDefaultContents();
  const storedContents =
    Array.isArray(parsed.contents) && parsed.contents.length > 0
      ? parsed.contents
      : [];
  const existingKeys = new Set(
    storedContents.map((c) => `${c.languageCode}:${c.pageSlug}`)
  );
  const mergedContents = [
    ...storedContents,
    ...defaultContents.filter((def) => !existingKeys.has(`${def.languageCode}:${def.pageSlug}`)),
  ];

  return {
    languages:
      Array.isArray(parsed.languages) && parsed.languages.length > 0
        ? parsed.languages
        : buildDefaultLanguages(),
    contents: mergedContents,
    platformConfigs: mergedPlatforms,
    globalSettings: parsed.globalSettings || buildDefaultGlobalSettings(),
    downloadLogs: Array.isArray(parsed.downloadLogs) ? parsed.downloadLogs : [],
    blogPosts: Array.isArray(parsed.blogPosts) ? parsed.blogPosts : buildDefaultBlogPosts(),
    pageVisibility: mergedVisibility,
  };
}

function isReadOnlyFsError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === 'EROFS' || code === 'EACCES' || code === 'EPERM';
}

function ensureStoreFile(): FileStoreSchema {
  const candidateFiles = IS_SERVERLESS_READONLY
    ? [TMP_CMS_STORE_FILE, BUNDLED_CMS_STORE_FILE]
    : [BUNDLED_CMS_STORE_FILE, TMP_CMS_STORE_FILE];

  for (const filePath of candidateFiles) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const normalized = normalizeParsedStore(raw);
        globalThis.__savevibeMemoryStore = normalized;
        return normalized;
      }
    } catch {
      // Try next candidate or memory/default fallback
    }
  }

  if (globalThis.__savevibeMemoryStore) {
    return globalThis.__savevibeMemoryStore;
  }

  const initial = buildInitialStore();
  globalThis.__savevibeMemoryStore = initial;
  writeStoreFile(initial);
  return initial;
}

function writeStoreFile(store: FileStoreSchema) {
  globalThis.__savevibeMemoryStore = store;
  const serialized = JSON.stringify(store, null, 2);

  if (!IS_SERVERLESS_READONLY) {
    try {
      if (!fs.existsSync(BUNDLED_DATA_DIR)) {
        fs.mkdirSync(BUNDLED_DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(BUNDLED_CMS_STORE_FILE, serialized, 'utf-8');
      return;
    } catch (err) {
      if (!isReadOnlyFsError(err)) {
        console.warn('CMS store write to project dir failed, falling back to tmp:', err);
      }
    }
  }

  try {
    if (!fs.existsSync(TMP_DATA_DIR)) {
      fs.mkdirSync(TMP_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(TMP_CMS_STORE_FILE, serialized, 'utf-8');
  } catch (err) {
    console.warn('CMS store write to tmp dir failed, keeping in-memory store:', err);
  }
}

// ---------- Cache Revalidation ----------
export function revalidateCmsCache(extraPaths: string[] = []) {
  revalidateTag('cms-languages');
  revalidateTag('cms-content');
  revalidateTag('cms-blogs');
  revalidateTag('platform-settings');
  revalidateTag('global-settings');
  revalidateTag('page-visibility');

  revalidatePath('/', 'layout');
  revalidatePath('/blog', 'layout');
  revalidatePath('/bn', 'layout');
  revalidatePath('/bn/blog', 'layout');
  revalidatePath('/sitemap.xml');
  for (const p of extraPaths) {
    revalidatePath(p, 'layout');
  }
}

// ---------- Languages ----------
export async function listLanguages(): Promise<CmsLanguageRecord[]> {
  const prisma = getPrismaClient();
  if (prisma) {
    try {
      const rows = await prisma.language.findMany({
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      });
      if (rows.length > 0) {
        return rows.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          nativeName: r.nativeName,
          hreflang: r.hreflang,
          direction: r.direction === 'rtl' ? 'rtl' : 'ltr',
          isDefault: r.isDefault,
          isActive: r.isActive,
          sortOrder: r.sortOrder,
          updatedAt: r.updatedAt.toISOString(),
        }));
      }
      // Auto-seed default languages into empty PostgreSQL table on first boot
      const defaults = buildDefaultLanguages();
      for (const lang of defaults) {
        await prisma.language.upsert({
          where: { code: lang.code },
          update: {},
          create: {
            code: lang.code,
            name: lang.name,
            nativeName: lang.nativeName,
            hreflang: lang.hreflang,
            direction: lang.direction,
            isDefault: lang.isDefault,
            isActive: lang.isActive,
            sortOrder: lang.sortOrder,
          },
        });
      }
      return listLanguages();
    } catch (error) {
      console.error('Prisma listLanguages fallback:', error);
    }
  }
  return ensureStoreFile().languages.sort((a, b) => a.sortOrder - b.sortOrder);
}

export const getActiveLanguagesCached = unstable_cache(
  async (): Promise<CmsLanguageRecord[]> => {
    const all = await listLanguages();
    return all.filter((l) => l.isActive);
  },
  ['cms-active-languages'],
  { tags: ['cms-languages'], revalidate: 3600 }
);

export async function createLanguage(input: {
  code: string;
  name: string;
  nativeName: string;
  hreflang: string;
  direction: 'ltr' | 'rtl';
  isActive: boolean;
  sortOrder: number;
}): Promise<CmsLanguageRecord> {
  const prisma = getPrismaClient();
  const code = input.code.toLowerCase();

  if (prisma) {
    const existing = await prisma.language.findUnique({ where: { code } });
    if (existing) {
      throw new Error(`Language code "${code}" already exists.`);
    }
    const created = await prisma.language.create({
      data: {
        code,
        name: input.name,
        nativeName: input.nativeName,
        hreflang: input.hreflang.toLowerCase(),
        direction: input.direction,
        isDefault: false,
        isActive: input.isActive,
        sortOrder: input.sortOrder,
      },
    });

    // Seed starter page contents for this language based on English template
    for (const slug of PAGE_SLUGS) {
      const starter = buildDefaultPageContent('en', slug);
      await prisma.pageContent.create({
        data: {
          languageId: created.id,
          pageSlug: slug,
          heroTitle: starter.heroTitle,
          heroSubtitle: starter.heroSubtitle,
          placeholder: starter.placeholder,
          featuresSubtitle: starter.featuresSubtitle,
          features: starter.features as unknown as object,
          guideBadge: starter.guideBadge,
          guideTitle: starter.guideTitle,
          guideParagraphs: starter.guideParagraphs as unknown as object,
          supportedFormats: starter.supportedFormats as unknown as object,
          howToSteps: starter.howToSteps as unknown as object,
          faqs: starter.faqs as unknown as object,
          seoTitle: starter.seoTitle,
          seoDescription: starter.seoDescription,
          seoKeywords: starter.seoKeywords as unknown as object,
          ogTitle: starter.ogTitle,
          ogDescription: starter.ogDescription,
          ogImageUrl: starter.ogImageUrl,
        },
      });
    }

    revalidateCmsCache([`/${created.code}`]);
    return {
      id: created.id,
      code: created.code,
      name: created.name,
      nativeName: created.nativeName,
      hreflang: created.hreflang,
      direction: created.direction === 'rtl' ? 'rtl' : 'ltr',
      isDefault: created.isDefault,
      isActive: created.isActive,
      sortOrder: created.sortOrder,
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  const store = ensureStoreFile();
  if (store.languages.some((l) => l.code === code)) {
    throw new Error(`Language code "${code}" already exists.`);
  }
  const now = new Date().toISOString();
  const created: CmsLanguageRecord = {
    id: `lang-${code}-${Date.now()}`,
    code,
    name: input.name,
    nativeName: input.nativeName,
    hreflang: input.hreflang.toLowerCase(),
    direction: input.direction,
    isDefault: false,
    isActive: input.isActive,
    sortOrder: input.sortOrder,
    updatedAt: now,
  };
  store.languages.push(created);

  for (const slug of PAGE_SLUGS) {
    const starter = buildDefaultPageContent('en', slug);
    store.contents.push({
      ...starter,
      id: `content-${code}-${slug}`,
      languageCode: code,
      updatedAt: now,
    });
  }
  writeStoreFile(store);
  revalidateCmsCache([`/${code}`]);
  return created;
}

export async function updateLanguage(input: {
  code: string;
  name?: string;
  nativeName?: string;
  hreflang?: string;
  direction?: 'ltr' | 'rtl';
  isActive?: boolean;
  isDefault?: boolean;
  sortOrder?: number;
}): Promise<CmsLanguageRecord> {
  const code = input.code.toLowerCase();
  const prisma = getPrismaClient();

  if (prisma) {
    const existing = await prisma.language.findUnique({ where: { code } });
    if (!existing) throw new Error(`Language "${code}" not found.`);

    if (input.isDefault) {
      await prisma.language.updateMany({ data: { isDefault: false } });
    }

    const updated = await prisma.language.update({
      where: { code },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.nativeName !== undefined ? { nativeName: input.nativeName } : {}),
        ...(input.hreflang !== undefined ? { hreflang: input.hreflang.toLowerCase() } : {}),
        ...(input.direction !== undefined ? { direction: input.direction } : {}),
        ...(input.isActive !== undefined ? { isActive: existing.isDefault ? true : input.isActive } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      },
    });
    revalidateCmsCache([`/${code}`]);
    return {
      id: updated.id,
      code: updated.code,
      name: updated.name,
      nativeName: updated.nativeName,
      hreflang: updated.hreflang,
      direction: updated.direction === 'rtl' ? 'rtl' : 'ltr',
      isDefault: updated.isDefault,
      isActive: updated.isActive,
      sortOrder: updated.sortOrder,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  const store = ensureStoreFile();
  const idx = store.languages.findIndex((l) => l.code === code);
  if (idx === -1) throw new Error(`Language "${code}" not found.`);

  if (input.isDefault) {
    store.languages = store.languages.map((l) => ({ ...l, isDefault: l.code === code }));
  }

  const cur = store.languages[idx];
  const updated: CmsLanguageRecord = {
    ...cur,
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.nativeName !== undefined ? { nativeName: input.nativeName } : {}),
    ...(input.hreflang !== undefined ? { hreflang: input.hreflang.toLowerCase() } : {}),
    ...(input.direction !== undefined ? { direction: input.direction } : {}),
    ...(input.isActive !== undefined ? { isActive: cur.isDefault ? true : input.isActive } : {}),
    ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    updatedAt: new Date().toISOString(),
  };
  store.languages[idx] = updated;
  writeStoreFile(store);
  revalidateCmsCache([`/${code}`]);
  return updated;
}

export async function deleteLanguage(codeInput: string): Promise<void> {
  const code = codeInput.toLowerCase();
  if (code === 'en') {
    throw new Error('Default English language cannot be deleted.');
  }
  const prisma = getPrismaClient();
  if (prisma) {
    const existing = await prisma.language.findUnique({ where: { code } });
    if (!existing) throw new Error('Language not found.');
    if (existing.isDefault) throw new Error('Cannot delete the default language.');
    await prisma.language.delete({ where: { code } });
    revalidateCmsCache([`/${code}`]);
    return;
  }

  const store = ensureStoreFile();
  const target = store.languages.find((l) => l.code === code);
  if (!target) throw new Error('Language not found.');
  if (target.isDefault) throw new Error('Cannot delete the default language.');

  store.languages = store.languages.filter((l) => l.code !== code);
  store.contents = store.contents.filter((c) => c.languageCode !== code);
  writeStoreFile(store);
  revalidateCmsCache([`/${code}`]);
}

// ---------- Page Content & SEO ----------
export async function getPageContent(
  languageCodeInput: string,
  pageSlug: CmsPageSlug
): Promise<CmsPageContentRecord> {
  const languageCode = languageCodeInput.toLowerCase();
  const prisma = getPrismaClient();

  if (prisma) {
    try {
      const lang = await prisma.language.findUnique({ where: { code: languageCode } });
      if (lang) {
        const found = await prisma.pageContent.findUnique({
          where: { languageId_pageSlug: { languageId: lang.id, pageSlug } },
        });
        if (found) {
          return {
            id: found.id,
            languageCode,
            pageSlug: found.pageSlug as CmsPageSlug,
            heroTitle: found.heroTitle,
            heroSubtitle: found.heroSubtitle,
            placeholder: found.placeholder,
            featuresSubtitle: found.featuresSubtitle,
            features: (found.features as unknown as CmsPageContentRecord['features']) || [],
            guideBadge: found.guideBadge,
            guideTitle: found.guideTitle,
            guideParagraphs: (found.guideParagraphs as unknown as string[]) || [],
            supportedFormats: (found.supportedFormats as unknown as string[]) || [],
            howToSteps: (found.howToSteps as unknown as CmsPageContentRecord['howToSteps']) || [],
            faqs: (found.faqs as unknown as CmsPageContentRecord['faqs']) || [],
            seoTitle: found.seoTitle,
            seoDescription: found.seoDescription,
            seoKeywords: (found.seoKeywords as unknown as string[]) || [],
            ogTitle: found.ogTitle,
            ogDescription: found.ogDescription,
            ogImageUrl: found.ogImageUrl || '/og-image.png',
            updatedAt: found.updatedAt.toISOString(),
          };
        }
      }
    } catch (error) {
      console.error('Prisma getPageContent fallback:', error);
    }
  }

  const store = ensureStoreFile();
  const matched = store.contents.find(
    (c) => c.languageCode === languageCode && c.pageSlug === pageSlug
  );
  if (matched) return matched;
  return buildDefaultPageContent(languageCode === 'bn' ? 'bn' : 'en', pageSlug);
}

export const getPageContentCached = unstable_cache(
  async (languageCode: string, pageSlug: CmsPageSlug) => getPageContent(languageCode, pageSlug),
  ['cms-page-content'],
  { tags: ['cms-content'], revalidate: 3600 }
);

export async function savePageContent(
  input: Omit<CmsPageContentRecord, 'id' | 'updatedAt'>
): Promise<CmsPageContentRecord> {
  const languageCode = input.languageCode.toLowerCase();
  const prisma = getPrismaClient();

  if (prisma) {
    let lang = await prisma.language.findUnique({ where: { code: languageCode } });
    if (!lang) {
      await listLanguages();
      lang = await prisma.language.findUnique({ where: { code: languageCode } });
    }
    if (!lang) {
      throw new Error(`Language "${languageCode}" does not exist.`);
    }

    const saved = await prisma.pageContent.upsert({
      where: {
        languageId_pageSlug: {
          languageId: lang.id,
          pageSlug: input.pageSlug,
        },
      },
      update: {
        heroTitle: input.heroTitle,
        heroSubtitle: input.heroSubtitle,
        placeholder: input.placeholder,
        featuresSubtitle: input.featuresSubtitle,
        features: input.features as unknown as object,
        guideBadge: input.guideBadge,
        guideTitle: input.guideTitle,
        guideParagraphs: input.guideParagraphs as unknown as object,
        supportedFormats: input.supportedFormats as unknown as object,
        howToSteps: input.howToSteps as unknown as object,
        faqs: input.faqs as unknown as object,
        seoTitle: input.seoTitle,
        seoDescription: input.seoDescription,
        seoKeywords: input.seoKeywords as unknown as object,
        ogTitle: input.ogTitle,
        ogDescription: input.ogDescription,
        ogImageUrl: input.ogImageUrl,
      },
      create: {
        languageId: lang.id,
        pageSlug: input.pageSlug,
        heroTitle: input.heroTitle,
        heroSubtitle: input.heroSubtitle,
        placeholder: input.placeholder,
        featuresSubtitle: input.featuresSubtitle,
        features: input.features as unknown as object,
        guideBadge: input.guideBadge,
        guideTitle: input.guideTitle,
        guideParagraphs: input.guideParagraphs as unknown as object,
        supportedFormats: input.supportedFormats as unknown as object,
        howToSteps: input.howToSteps as unknown as object,
        faqs: input.faqs as unknown as object,
        seoTitle: input.seoTitle,
        seoDescription: input.seoDescription,
        seoKeywords: input.seoKeywords as unknown as object,
        ogTitle: input.ogTitle,
        ogDescription: input.ogDescription,
        ogImageUrl: input.ogImageUrl,
      },
    });

    const slugPath = input.pageSlug === 'home' ? '' : `/${input.pageSlug}`;
    const targetPath = languageCode === 'en' ? slugPath || '/' : `/${languageCode}${slugPath}`;
    revalidateCmsCache([targetPath]);

    return {
      id: saved.id,
      languageCode,
      pageSlug: saved.pageSlug as CmsPageSlug,
      heroTitle: saved.heroTitle,
      heroSubtitle: saved.heroSubtitle,
      placeholder: saved.placeholder,
      featuresSubtitle: saved.featuresSubtitle,
      features: (saved.features as unknown as CmsPageContentRecord['features']) || [],
      guideBadge: saved.guideBadge,
      guideTitle: saved.guideTitle,
      guideParagraphs: (saved.guideParagraphs as unknown as string[]) || [],
      supportedFormats: (saved.supportedFormats as unknown as string[]) || [],
      howToSteps: (saved.howToSteps as unknown as CmsPageContentRecord['howToSteps']) || [],
      faqs: (saved.faqs as unknown as CmsPageContentRecord['faqs']) || [],
      seoTitle: saved.seoTitle,
      seoDescription: saved.seoDescription,
      seoKeywords: (saved.seoKeywords as unknown as string[]) || [],
      ogTitle: saved.ogTitle,
      ogDescription: saved.ogDescription,
      ogImageUrl: saved.ogImageUrl || '/og-image.png',
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  const store = ensureStoreFile();
  const idx = store.contents.findIndex(
    (c) => c.languageCode === languageCode && c.pageSlug === input.pageSlug
  );
  const record: CmsPageContentRecord = {
    ...input,
    id: idx >= 0 ? store.contents[idx].id : `content-${languageCode}-${input.pageSlug}`,
    languageCode,
    updatedAt: new Date().toISOString(),
  };
  if (idx >= 0) {
    store.contents[idx] = record;
  } else {
    store.contents.push(record);
  }
  writeStoreFile(store);

  const slugPath = input.pageSlug === 'home' ? '' : `/${input.pageSlug}`;
  const targetPath = languageCode === 'en' ? slugPath || '/' : `/${languageCode}${slugPath}`;
  revalidateCmsCache([targetPath]);
  return record;
}

// ---------- Platform Configs (Toggles, Cookies, Proxy) ----------
export async function listPlatformConfigs(options?: { maskSecrets?: boolean }): Promise<CmsPlatformConfigRecord[]> {
  const maskSecrets = options?.maskSecrets ?? false;
  const prisma = getPrismaClient();

  let records: CmsPlatformConfigRecord[];

  if (prisma) {
    try {
      const rows = await prisma.platformConfig.findMany();
      const map = new Map(rows.map((r) => [r.platform, r]));
      const defaults = buildDefaultPlatformConfigs();
      records = defaults.map((def) => {
        const found = map.get(def.platform);
        if (!found) return def;
        return {
          platform: found.platform as CmsPlatformKey,
          isEnabled: found.isEnabled,
          cookies: found.cookies || '',
          hasCookies: Boolean(found.cookies && found.cookies.trim().length > 0),
          proxyUrl: found.proxyUrl || '',
          userAgent: found.userAgent || '',
          statusNote: found.statusNote || '',
          updatedAt: found.updatedAt.toISOString(),
        };
      });
    } catch (error) {
      console.error('Prisma listPlatformConfigs fallback:', error);
      records = ensureStoreFile().platformConfigs;
    }
  } else {
    records = ensureStoreFile().platformConfigs;
  }

  if (!maskSecrets) return records;
  return records.map((r) => ({
    ...r,
    hasCookies: Boolean(r.cookies && r.cookies.trim().length > 0),
    cookies: r.cookies ? '•••••••• (Configured — enter new cookies to replace)' : '',
  }));
}

export const getPlatformConfigsCached = unstable_cache(
  async () => listPlatformConfigs({ maskSecrets: false }),
  ['cms-platform-configs'],
  { tags: ['platform-settings'], revalidate: 300 }
);

export async function updatePlatformConfig(input: {
  platform: CmsPlatformKey;
  isEnabled: boolean;
  cookies?: string;
  clearCookies?: boolean;
  proxyUrl: string;
  userAgent: string;
  statusNote: string;
}): Promise<CmsPlatformConfigRecord> {
  const prisma = getPrismaClient();
  const isSentinelMasked = Boolean(input.cookies && input.cookies.startsWith('••••••••'));

  if (prisma) {
    const existing = await prisma.platformConfig.findUnique({
      where: { platform: input.platform },
    });

    const nextCookies = input.clearCookies
      ? null
      : input.cookies !== undefined && !isSentinelMasked
      ? input.cookies
      : existing?.cookies ?? null;

    const updated = await prisma.platformConfig.upsert({
      where: { platform: input.platform },
      update: {
        isEnabled: input.isEnabled,
        cookies: nextCookies,
        proxyUrl: input.proxyUrl || null,
        userAgent: input.userAgent || null,
        statusNote: input.statusNote || null,
      },
      create: {
        platform: input.platform,
        isEnabled: input.isEnabled,
        cookies: nextCookies,
        proxyUrl: input.proxyUrl || null,
        userAgent: input.userAgent || null,
        statusNote: input.statusNote || null,
      },
    });

    revalidateCmsCache([`/${input.platform}`, `/bn/${input.platform}`]);
    return {
      platform: updated.platform as CmsPlatformKey,
      isEnabled: updated.isEnabled,
      cookies: updated.cookies ? '•••••••• (Configured — enter new cookies to replace)' : '',
      hasCookies: Boolean(updated.cookies && updated.cookies.trim().length > 0),
      proxyUrl: updated.proxyUrl || '',
      userAgent: updated.userAgent || '',
      statusNote: updated.statusNote || '',
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  const store = ensureStoreFile();
  const idx = store.platformConfigs.findIndex((p) => p.platform === input.platform);
  const prev = idx >= 0 ? store.platformConfigs[idx] : buildDefaultPlatformConfigs()[0];

  const nextCookies = input.clearCookies
    ? ''
    : input.cookies !== undefined && !isSentinelMasked
    ? input.cookies
    : prev.cookies;

  const updated: CmsPlatformConfigRecord = {
    platform: input.platform,
    isEnabled: input.isEnabled,
    cookies: nextCookies,
    hasCookies: Boolean(nextCookies && nextCookies.trim().length > 0),
    proxyUrl: input.proxyUrl,
    userAgent: input.userAgent,
    statusNote: input.statusNote,
    updatedAt: new Date().toISOString(),
  };
  if (idx >= 0) {
    store.platformConfigs[idx] = updated;
  } else {
    store.platformConfigs.push(updated);
  }
  writeStoreFile(store);
  revalidateCmsCache([`/${input.platform}`, `/bn/${input.platform}`]);

  return {
    ...updated,
    cookies: updated.cookies ? '•••••••• (Configured — enter new cookies to replace)' : '',
  };
}

// ---------- Global Site Settings ----------
export async function getGlobalSettings(): Promise<CmsGlobalSettingsRecord> {
  const prisma = getPrismaClient();
  if (prisma) {
    try {
      const row = await prisma.globalSettings.findUnique({ where: { id: 'singleton' } });
      if (row) {
        return {
          siteName: row.siteName,
          logoUrl: row.logoUrl,
          faviconUrl: row.faviconUrl,
          defaultOgImage: row.defaultOgImage,
          headScripts: row.headScripts,
          bodyScripts: row.bodyScripts,
          maintenanceMode: row.maintenanceMode,
          maintenanceMessage: row.maintenanceMessage,
          updatedAt: row.updatedAt.toISOString(),
        };
      }
      const def = buildDefaultGlobalSettings();
      await prisma.globalSettings.create({
        data: {
          id: 'singleton',
          siteName: def.siteName,
          logoUrl: def.logoUrl,
          faviconUrl: def.faviconUrl,
          defaultOgImage: def.defaultOgImage,
          headScripts: def.headScripts,
          bodyScripts: def.bodyScripts,
          maintenanceMode: def.maintenanceMode,
          maintenanceMessage: def.maintenanceMessage,
        },
      });
      return def;
    } catch (error) {
      console.error('Prisma getGlobalSettings fallback:', error);
    }
  }
  return ensureStoreFile().globalSettings;
}

export const getGlobalSettingsCached = unstable_cache(
  async () => getGlobalSettings(),
  ['cms-global-settings'],
  { tags: ['global-settings'], revalidate: 3600 }
);

export async function updateGlobalSettings(
  input: Omit<CmsGlobalSettingsRecord, 'updatedAt'>
): Promise<CmsGlobalSettingsRecord> {
  const prisma = getPrismaClient();
  if (prisma) {
    const saved = await prisma.globalSettings.upsert({
      where: { id: 'singleton' },
      update: {
        siteName: input.siteName,
        logoUrl: input.logoUrl,
        faviconUrl: input.faviconUrl,
        defaultOgImage: input.defaultOgImage,
        headScripts: input.headScripts,
        bodyScripts: input.bodyScripts,
        maintenanceMode: input.maintenanceMode,
        maintenanceMessage: input.maintenanceMessage,
      },
      create: {
        id: 'singleton',
        siteName: input.siteName,
        logoUrl: input.logoUrl,
        faviconUrl: input.faviconUrl,
        defaultOgImage: input.defaultOgImage,
        headScripts: input.headScripts,
        bodyScripts: input.bodyScripts,
        maintenanceMode: input.maintenanceMode,
        maintenanceMessage: input.maintenanceMessage,
      },
    });
    revalidateCmsCache();
    return {
      siteName: saved.siteName,
      logoUrl: saved.logoUrl,
      faviconUrl: saved.faviconUrl,
      defaultOgImage: saved.defaultOgImage,
      headScripts: saved.headScripts,
      bodyScripts: saved.bodyScripts,
      maintenanceMode: saved.maintenanceMode,
      maintenanceMessage: saved.maintenanceMessage,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  const store = ensureStoreFile();
  const updated: CmsGlobalSettingsRecord = {
    ...input,
    updatedAt: new Date().toISOString(),
  };
  store.globalSettings = updated;
  writeStoreFile(store);
  revalidateCmsCache();
  return updated;
}

// ---------- Download Logs & Dashboard Analytics ----------
export async function recordDownloadEvent(input: {
  platform: CmsPlatformKey;
  videoUrl: string;
  status: 'SUCCESS' | 'FAILED';
  errorMessage?: string | null;
  errorCode?: string | null;
  quality?: string | null;
  locale?: string;
}): Promise<void> {
  const prisma = getPrismaClient();
  const safeUrl = input.videoUrl.slice(0, 1000);
  const safeErr = input.errorMessage ? input.errorMessage.slice(0, 1000) : null;

  if (prisma) {
    try {
      await prisma.downloadLog.create({
        data: {
          platform: input.platform,
          videoUrl: safeUrl,
          status: input.status,
          errorMessage: safeErr,
          errorCode: input.errorCode || null,
          quality: input.quality || null,
          locale: input.locale || 'en',
        },
      });
      return;
    } catch (error) {
      console.error('Prisma recordDownloadEvent fallback:', error);
    }
  }

  try {
    const store = ensureStoreFile();
    store.downloadLogs.unshift({
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      platform: input.platform,
      videoUrl: safeUrl,
      status: input.status,
      errorMessage: safeErr,
      errorCode: input.errorCode || null,
      quality: input.quality || null,
      locale: input.locale || 'en',
      createdAt: new Date().toISOString(),
    });
    store.downloadLogs = store.downloadLogs.slice(0, 500);
    writeStoreFile(store);
  } catch (error) {
    console.warn('recordDownloadEvent file fallback skipped:', error);
  }
}

export async function clearFailedDownloadLogs(): Promise<void> {
  const prisma = getPrismaClient();
  if (prisma) {
    await prisma.downloadLog.deleteMany({ where: { status: 'FAILED' } });
    return;
  }
  const store = ensureStoreFile();
  store.downloadLogs = store.downloadLogs.filter((l) => l.status !== 'FAILED');
  writeStoreFile(store);
}

export async function deleteDownloadLogById(id: string): Promise<void> {
  const prisma = getPrismaClient();
  if (prisma) {
    await prisma.downloadLog.delete({ where: { id } }).catch(() => {});
    return;
  }
  const store = ensureStoreFile();
  store.downloadLogs = store.downloadLogs.filter((l) => l.id !== id);
  writeStoreFile(store);
}

export async function getDashboardMetrics(): Promise<DashboardMetricsResponse> {
  const platformConfigs = await listPlatformConfigs({ maskSecrets: true });
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  let logs: CmsDownloadLogRecord[] = [];
  let totalSuccess = 0;
  let totalFailed = 0;
  let todaySuccess = 0;
  let todayFailed = 0;

  const platformLabels: Record<CmsPlatformKey, string> = {
    youtube: 'YouTube',
    facebook: 'Facebook',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    reddit: 'Reddit',
  };

  const breakdownMap = new Map<
    CmsPlatformKey,
    { total: number; today: number; success: number; failed: number }
  >(
    PLATFORM_KEYS.map((k) => [k, { total: 0, today: 0, success: 0, failed: 0 }])
  );

  const prisma = getPrismaClient();
  if (prisma) {
    try {
      const [allAgg, todayAgg, failedRows, recentRows] = await Promise.all([
        prisma.downloadLog.groupBy({
          by: ['platform', 'status'],
          _count: { _all: true },
        }),
        prisma.downloadLog.groupBy({
          by: ['platform', 'status'],
          where: { createdAt: { gte: startOfToday } },
          _count: { _all: true },
        }),
        prisma.downloadLog.findMany({
          where: { status: 'FAILED' },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        prisma.downloadLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
      ]);

      for (const row of allAgg) {
        const entry = breakdownMap.get(row.platform as CmsPlatformKey);
        if (!entry) continue;
        const c = row._count._all;
        entry.total += c;
        if (row.status === 'SUCCESS') {
          entry.success += c;
          totalSuccess += c;
        } else {
          entry.failed += c;
          totalFailed += c;
        }
      }

      for (const row of todayAgg) {
        const entry = breakdownMap.get(row.platform as CmsPlatformKey);
        if (!entry) continue;
        const c = row._count._all;
        entry.today += c;
        if (row.status === 'SUCCESS') todaySuccess += c;
        else todayFailed += c;
      }

      const mapRow = (r: typeof failedRows[number]): CmsDownloadLogRecord => ({
        id: r.id,
        platform: r.platform as CmsPlatformKey,
        videoUrl: r.videoUrl,
        status: r.status,
        errorMessage: r.errorMessage,
        errorCode: r.errorCode,
        quality: r.quality,
        locale: r.locale,
        createdAt: r.createdAt.toISOString(),
      });

      const totalDownloads = totalSuccess;
      const totalAttempts = totalSuccess + totalFailed;
      return {
        todayDownloads: todaySuccess,
        totalDownloads,
        todayFailed,
        totalFailed,
        successRate: totalAttempts > 0 ? Math.round((totalSuccess / totalAttempts) * 100) : 100,
        platformBreakdown: PLATFORM_KEYS.map((platform) => {
          const stats = breakdownMap.get(platform)!;
          const cfg = platformConfigs.find((c) => c.platform === platform);
          return {
            platform,
            label: platformLabels[platform],
            total: stats.success,
            today: stats.today,
            success: stats.success,
            failed: stats.failed,
            isEnabled: cfg ? cfg.isEnabled : true,
          };
        }),
        failedLogs: failedRows.map(mapRow),
        recentLogs: recentRows.map(mapRow),
      };
    } catch (error) {
      console.error('Prisma getDashboardMetrics fallback:', error);
    }
  }

  logs = ensureStoreFile().downloadLogs;
  for (const log of logs) {
    const entry = breakdownMap.get(log.platform);
    if (!entry) continue;
    const isToday = new Date(log.createdAt) >= startOfToday;
    entry.total += 1;
    if (isToday) entry.today += 1;
    if (log.status === 'SUCCESS') {
      entry.success += 1;
      totalSuccess += 1;
      if (isToday) todaySuccess += 1;
    } else {
      entry.failed += 1;
      totalFailed += 1;
      if (isToday) todayFailed += 1;
    }
  }

  const totalAttempts = totalSuccess + totalFailed;
  return {
    todayDownloads: todaySuccess,
    totalDownloads: totalSuccess,
    todayFailed,
    totalFailed,
    successRate: totalAttempts > 0 ? Math.round((totalSuccess / totalAttempts) * 100) : 100,
    platformBreakdown: PLATFORM_KEYS.map((platform) => {
      const stats = breakdownMap.get(platform)!;
      const cfg = platformConfigs.find((c) => c.platform === platform);
      return {
        platform,
        label: platformLabels[platform],
        total: stats.success,
        today: stats.today,
        success: stats.success,
        failed: stats.failed,
        isEnabled: cfg ? cfg.isEnabled : true,
      };
    }),
    failedLogs: logs.filter((l) => l.status === 'FAILED').slice(0, 50),
    recentLogs: logs.slice(0, 25),
  };
}

// ---------- Blog Posts CRUD ----------
function buildBlogRevalidatePaths(languageCode: string, slug: string): string[] {
  const lang = languageCode.toLowerCase();
  const prefix = lang === 'en' ? '' : `/${lang}`;
  return [`${prefix}/blog`, `${prefix}/blog/${slug}`];
}

function sortBlogPostsNewest(posts: CmsBlogPostRecord[]): CmsBlogPostRecord[] {
  return [...posts].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );
}

export async function listBlogPosts(options?: {
  languageCode?: string;
  category?: string;
  publishedOnly?: boolean;
}): Promise<CmsBlogPostRecord[]> {
  const languageCode = options?.languageCode?.trim().toLowerCase();
  const category = options?.category?.trim();
  const publishedOnly = options?.publishedOnly ?? false;
  const prisma = getPrismaClient();

  if (prisma) {
    try {
      const rows = await prisma.blogPost.findMany({
        where: {
          ...(languageCode ? { languageCode } : {}),
          ...(category ? { category: { equals: category, mode: 'insensitive' } } : {}),
          ...(publishedOnly ? { isPublished: true } : {}),
        },
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      });

      return rows.map((r) => ({
        id: r.id,
        title: r.title,
        slug: r.slug,
        category: r.category,
        languageCode: r.languageCode,
        metaDescription: r.metaDescription,
        coverImageUrl: r.coverImageUrl,
        content: r.content,
        isPublished: r.isPublished,
        publishedAt: r.publishedAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }));
    } catch (error) {
      console.error('Prisma listBlogPosts fallback:', error);
    }
  }

  let posts = ensureStoreFile().blogPosts;
  if (languageCode) {
    posts = posts.filter((p) => p.languageCode.toLowerCase() === languageCode);
  }
  if (category) {
    const catLower = category.toLowerCase();
    posts = posts.filter((p) => p.category.toLowerCase() === catLower);
  }
  if (publishedOnly) {
    posts = posts.filter((p) => p.isPublished);
  }
  return sortBlogPostsNewest(posts);
}

export const getPublishedBlogPostsCached = unstable_cache(
  async (languageCode?: string): Promise<CmsBlogPostRecord[]> =>
    listBlogPosts({ languageCode, publishedOnly: true }),
  ['cms-blog-posts'],
  { tags: ['cms-blogs'], revalidate: 300 }
);

export async function getBlogPostBySlug(
  languageCodeInput: string,
  slugInput: string,
  options?: { publishedOnly?: boolean }
): Promise<CmsBlogPostRecord | null> {
  const languageCode = languageCodeInput.trim().toLowerCase();
  const slug = slugInput.trim().toLowerCase();
  const publishedOnly = options?.publishedOnly ?? true;
  const prisma = getPrismaClient();

  if (prisma) {
    try {
      const found = await prisma.blogPost.findUnique({
        where: {
          languageCode_slug: {
            languageCode,
            slug,
          },
        },
      });
      if (!found) return null;
      if (publishedOnly && !found.isPublished) return null;
      return {
        id: found.id,
        title: found.title,
        slug: found.slug,
        category: found.category,
        languageCode: found.languageCode,
        metaDescription: found.metaDescription,
        coverImageUrl: found.coverImageUrl,
        content: found.content,
        isPublished: found.isPublished,
        publishedAt: found.publishedAt.toISOString(),
        createdAt: found.createdAt.toISOString(),
        updatedAt: found.updatedAt.toISOString(),
      };
    } catch (error) {
      console.error('Prisma getBlogPostBySlug fallback:', error);
    }
  }

  const posts = ensureStoreFile().blogPosts;
  const matched = posts.find(
    (p) =>
      p.languageCode.toLowerCase() === languageCode &&
      p.slug.toLowerCase() === slug &&
      (!publishedOnly || p.isPublished)
  );
  return matched || null;
}

export async function createBlogPost(input: {
  title: string;
  slug: string;
  category: string;
  languageCode: string;
  metaDescription: string;
  coverImageUrl: string;
  content: string;
  isPublished: boolean;
}): Promise<CmsBlogPostRecord> {
  const languageCode = input.languageCode.trim().toLowerCase();
  const slug = sanitizeBlogSlug(input.slug || input.title);
  if (!slug) {
    throw new Error('A valid URL slug is required.');
  }

  const prisma = getPrismaClient();
  if (prisma) {
    try {
      const existing = await prisma.blogPost.findUnique({
        where: { languageCode_slug: { languageCode, slug } },
      });
      if (existing) {
        throw new Error(`A blog post with slug "${slug}" already exists for language "${languageCode}".`);
      }

      const created = await prisma.blogPost.create({
        data: {
          title: input.title.trim(),
          slug,
          category: input.category.trim() || 'General',
          languageCode,
          metaDescription: input.metaDescription.trim(),
          coverImageUrl: input.coverImageUrl.trim(),
          content: input.content.trim(),
          isPublished: input.isPublished,
          publishedAt: new Date(),
        },
      });

      revalidateCmsCache(buildBlogRevalidatePaths(created.languageCode, created.slug));
      return {
        id: created.id,
        title: created.title,
        slug: created.slug,
        category: created.category,
        languageCode: created.languageCode,
        metaDescription: created.metaDescription,
        coverImageUrl: created.coverImageUrl,
        content: created.content,
        isPublished: created.isPublished,
        publishedAt: created.publishedAt.toISOString(),
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      };
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== 'P2021') {
        throw error;
      }
      console.error('Prisma createBlogPost table missing, falling back to file store:', error);
    }
  }

  const store = ensureStoreFile();
  const duplicate = store.blogPosts.some(
    (p) => p.languageCode.toLowerCase() === languageCode && p.slug.toLowerCase() === slug
  );
  if (duplicate) {
    throw new Error(`A blog post with slug "${slug}" already exists for language "${languageCode}".`);
  }

  const now = new Date().toISOString();
  const created: CmsBlogPostRecord = {
    id: `blog-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: input.title.trim(),
    slug,
    category: input.category.trim() || 'General',
    languageCode,
    metaDescription: input.metaDescription.trim(),
    coverImageUrl: input.coverImageUrl.trim(),
    content: input.content.trim(),
    isPublished: input.isPublished,
    publishedAt: now,
    createdAt: now,
    updatedAt: now,
  };

  store.blogPosts.unshift(created);
  writeStoreFile(store);
  revalidateCmsCache(buildBlogRevalidatePaths(created.languageCode, created.slug));
  return created;
}

export async function updateBlogPost(input: {
  id: string;
  title?: string;
  slug?: string;
  category?: string;
  languageCode?: string;
  metaDescription?: string;
  coverImageUrl?: string;
  content?: string;
  isPublished?: boolean;
}): Promise<CmsBlogPostRecord> {
  const prisma = getPrismaClient();

  if (prisma) {
    try {
      const existing = await prisma.blogPost.findUnique({ where: { id: input.id } });
      if (!existing) {
        throw new Error('Blog post not found.');
      }

      const nextLang = (input.languageCode ?? existing.languageCode).trim().toLowerCase();
      const nextSlug = sanitizeBlogSlug(input.slug ?? existing.slug);
      if (!nextSlug) {
        throw new Error('A valid URL slug is required.');
      }

      if (nextLang !== existing.languageCode || nextSlug !== existing.slug) {
        const conflict = await prisma.blogPost.findUnique({
          where: { languageCode_slug: { languageCode: nextLang, slug: nextSlug } },
        });
        if (conflict && conflict.id !== existing.id) {
          throw new Error(`Another post with slug "${nextSlug}" already exists for language "${nextLang}".`);
        }
      }

      const updated = await prisma.blogPost.update({
        where: { id: input.id },
        data: {
          ...(input.title !== undefined ? { title: input.title.trim() } : {}),
          slug: nextSlug,
          ...(input.category !== undefined ? { category: input.category.trim() || 'General' } : {}),
          languageCode: nextLang,
          ...(input.metaDescription !== undefined ? { metaDescription: input.metaDescription.trim() } : {}),
          ...(input.coverImageUrl !== undefined ? { coverImageUrl: input.coverImageUrl.trim() } : {}),
          ...(input.content !== undefined ? { content: input.content.trim() } : {}),
          ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
        },
      });

      revalidateCmsCache([
        ...buildBlogRevalidatePaths(existing.languageCode, existing.slug),
        ...buildBlogRevalidatePaths(updated.languageCode, updated.slug),
      ]);

      return {
        id: updated.id,
        title: updated.title,
        slug: updated.slug,
        category: updated.category,
        languageCode: updated.languageCode,
        metaDescription: updated.metaDescription,
        coverImageUrl: updated.coverImageUrl,
        content: updated.content,
        isPublished: updated.isPublished,
        publishedAt: updated.publishedAt.toISOString(),
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      };
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== 'P2021') {
        throw error;
      }
      console.error('Prisma updateBlogPost table missing, falling back to file store:', error);
    }
  }

  const store = ensureStoreFile();
  const idx = store.blogPosts.findIndex((p) => p.id === input.id);
  if (idx === -1) {
    throw new Error('Blog post not found.');
  }

  const prev = store.blogPosts[idx];
  const nextLang = (input.languageCode ?? prev.languageCode).trim().toLowerCase();
  const nextSlug = sanitizeBlogSlug(input.slug ?? prev.slug);
  if (!nextSlug) {
    throw new Error('A valid URL slug is required.');
  }

  const conflict = store.blogPosts.some(
    (p) =>
      p.id !== prev.id &&
      p.languageCode.toLowerCase() === nextLang &&
      p.slug.toLowerCase() === nextSlug
  );
  if (conflict) {
    throw new Error(`Another post with slug "${nextSlug}" already exists for language "${nextLang}".`);
  }

  const updated: CmsBlogPostRecord = {
    ...prev,
    title: input.title !== undefined ? input.title.trim() : prev.title,
    slug: nextSlug,
    category: input.category !== undefined ? input.category.trim() || 'General' : prev.category,
    languageCode: nextLang,
    metaDescription:
      input.metaDescription !== undefined ? input.metaDescription.trim() : prev.metaDescription,
    coverImageUrl:
      input.coverImageUrl !== undefined ? input.coverImageUrl.trim() : prev.coverImageUrl,
    content: input.content !== undefined ? input.content.trim() : prev.content,
    isPublished: input.isPublished !== undefined ? input.isPublished : prev.isPublished,
    updatedAt: new Date().toISOString(),
  };

  store.blogPosts[idx] = updated;
  writeStoreFile(store);
  revalidateCmsCache([
    ...buildBlogRevalidatePaths(prev.languageCode, prev.slug),
    ...buildBlogRevalidatePaths(updated.languageCode, updated.slug),
  ]);
  return updated;
}

export async function deleteBlogPost(id: string): Promise<void> {
  const prisma = getPrismaClient();

  if (prisma) {
    try {
      const existing = await prisma.blogPost.findUnique({ where: { id } });
      if (!existing) {
        throw new Error('Blog post not found.');
      }
      await prisma.blogPost.delete({ where: { id } });
      revalidateCmsCache(buildBlogRevalidatePaths(existing.languageCode, existing.slug));
      return;
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== 'P2021') {
        throw error;
      }
      console.error('Prisma deleteBlogPost table missing, falling back to file store:', error);
    }
  }

  const store = ensureStoreFile();
  const target = store.blogPosts.find((p) => p.id === id);
  if (!target) {
    throw new Error('Blog post not found.');
  }
  store.blogPosts = store.blogPosts.filter((p) => p.id !== id);
  writeStoreFile(store);
  revalidateCmsCache(buildBlogRevalidatePaths(target.languageCode, target.slug));
}

// ---------- Page Visibility Management ----------
function mergePageVisibilityRecords(
  stored: Array<{ pageSlug: string; status: string; updatedAt: Date | string }>
): CmsPageVisibilityRecord[] {
  const map = new Map(stored.map((r) => [r.pageSlug, r]));
  const defaults = buildDefaultPageVisibility();
  return defaults.map((def) => {
    const found = map.get(def.pageSlug);
    if (
      found &&
      (found.status === 'active' || found.status === 'paused' || found.status === 'draft')
    ) {
      return {
        pageSlug: def.pageSlug,
        status: found.status as PageVisibilityStatus,
        updatedAt:
          found.updatedAt instanceof Date
            ? found.updatedAt.toISOString()
            : found.updatedAt || def.updatedAt,
      };
    }
    return def;
  });
}

export async function listPageVisibility(): Promise<CmsPageVisibilityRecord[]> {
  const prisma = getPrismaClient();
  if (prisma) {
    try {
      const rows = await prisma.pageVisibility.findMany();
      return mergePageVisibilityRecords(rows);
    } catch (error) {
      console.error('Prisma listPageVisibility fallback:', error);
    }
  }
  return mergePageVisibilityRecords(ensureStoreFile().pageVisibility);
}

export async function getPageVisibilityMap(): Promise<PageVisibilityMap> {
  const records = await listPageVisibility();
  const map = {} as PageVisibilityMap;
  for (const slug of MANAGED_SUBPAGE_SLUGS) {
    map[slug] = getDefaultPageVisibilityStatus(slug);
  }
  for (const rec of records) {
    map[rec.pageSlug] = rec.status;
  }
  return map;
}

export async function getPageVisibilityStatus(
  pageSlug: CmsManagedSubpageSlug
): Promise<PageVisibilityStatus> {
  const map = await getPageVisibilityMap();
  return map[pageSlug] ?? getDefaultPageVisibilityStatus(pageSlug);
}

export async function updatePageVisibility(input: {
  pageSlug: CmsManagedSubpageSlug;
  status: PageVisibilityStatus;
}): Promise<CmsPageVisibilityRecord> {
  const prisma = getPrismaClient();
  const extraPaths = [`/${input.pageSlug}`, `/bn/${input.pageSlug}`];

  if (prisma) {
    try {
      const saved = await prisma.pageVisibility.upsert({
        where: { pageSlug: input.pageSlug },
        update: { status: input.status },
        create: { pageSlug: input.pageSlug, status: input.status },
      });
      revalidateCmsCache(extraPaths);
      return {
        pageSlug: saved.pageSlug as CmsManagedSubpageSlug,
        status: saved.status as PageVisibilityStatus,
        updatedAt: saved.updatedAt.toISOString(),
      };
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== 'P2021') {
        throw error;
      }
      console.error('Prisma updatePageVisibility table missing, falling back to file store:', error);
    }
  }

  const store = ensureStoreFile();
  const now = new Date().toISOString();
  const idx = store.pageVisibility.findIndex((r) => r.pageSlug === input.pageSlug);
  const updated: CmsPageVisibilityRecord = {
    pageSlug: input.pageSlug,
    status: input.status,
    updatedAt: now,
  };
  if (idx >= 0) {
    store.pageVisibility[idx] = updated;
  } else {
    store.pageVisibility.push(updated);
  }
  writeStoreFile(store);
  revalidateCmsCache(extraPaths);
  return updated;
}

export async function bulkUpdatePageVisibility(
  updates: Array<{ pageSlug: CmsManagedSubpageSlug; status: PageVisibilityStatus }>
): Promise<CmsPageVisibilityRecord[]> {
  const prisma = getPrismaClient();
  const extraPaths = updates.flatMap((u) => [`/${u.pageSlug}`, `/bn/${u.pageSlug}`]);

  if (prisma) {
    try {
      await prisma.$transaction(
        updates.map((u) =>
          prisma.pageVisibility.upsert({
            where: { pageSlug: u.pageSlug },
            update: { status: u.status },
            create: { pageSlug: u.pageSlug, status: u.status },
          })
        )
      );
      revalidateCmsCache(extraPaths);
      return listPageVisibility();
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== 'P2021') {
        throw error;
      }
      console.error('Prisma bulkUpdatePageVisibility table missing, falling back to file store:', error);
    }
  }

  const store = ensureStoreFile();
  const now = new Date().toISOString();
  for (const u of updates) {
    const idx = store.pageVisibility.findIndex((r) => r.pageSlug === u.pageSlug);
    const updated: CmsPageVisibilityRecord = {
      pageSlug: u.pageSlug,
      status: u.status,
      updatedAt: now,
    };
    if (idx >= 0) {
      store.pageVisibility[idx] = updated;
    } else {
      store.pageVisibility.push(updated);
    }
  }
  writeStoreFile(store);
  revalidateCmsCache(extraPaths);
  return mergePageVisibilityRecords(store.pageVisibility);
}
