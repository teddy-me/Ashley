'use client';

import React from 'react';
import { Wrench } from 'lucide-react';
import { PAUSED_MAINTENANCE_MESSAGE } from '@/lib/page-visibility';

interface PausedToolNoticeProps {
  title: string;
  subtitle?: string;
  isBn?: boolean;
}

export function PausedToolNotice({ title, subtitle, isBn = false }: PausedToolNoticeProps) {
  return (
    <section className="relative z-10 w-full max-w-3xl mx-auto text-center pt-10 sm:pt-12 md:pt-14 pb-8 sm:pb-10 px-4">
      {/* Preserved SEO Hero Title & Subtitle */}
      <div className="space-y-3 sm:space-y-3.5 mb-7 sm:mb-8">
        <h1
          className={`max-w-3xl mx-auto font-bold text-[#1E293B] tracking-[-0.025em] text-balance ${
            isBn
              ? 'text-[27px] sm:text-[38px] lg:text-[42px] leading-[1.3] sm:leading-[1.24]'
              : 'text-[28px] sm:text-[40px] lg:text-[46px] leading-[1.16] sm:leading-[1.14]'
          }`}
        >
          {title}
        </h1>
        {subtitle && (
          <p className="max-w-xl mx-auto text-sm sm:text-[17px] text-slate-600 font-normal leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>

      {/* Maintenance Notice replacing downloader input box */}
      <div
        role="status"
        aria-live="polite"
        className="w-full max-w-2xl mx-auto rounded-2xl bg-amber-50/90 border border-amber-200 px-6 py-7 shadow-xs flex flex-col items-center text-center gap-3"
      >
        <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center border border-amber-200/80">
          <Wrench className="w-5 h-5" />
        </div>
        <p className="text-sm sm:text-base font-semibold text-amber-950 leading-relaxed max-w-lg">
          {PAUSED_MAINTENANCE_MESSAGE}
        </p>
      </div>
    </section>
  );
}
