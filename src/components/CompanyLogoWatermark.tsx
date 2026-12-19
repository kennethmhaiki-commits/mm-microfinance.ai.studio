import React from 'react';
import { getEffectiveCompanyLogoSrc } from '../utils/companyLogo';

interface CompanyLogoWatermarkProps {
  logoDataUrl?: string;
  companyName?: string;
  variant?: 'system' | 'login';
}

/**
 * Displays the official company logo as a crisp, unmistakable, non-interactive
 * watermark on both the main workspace (using multiply blend so white card
 * surfaces show only the crest ink cleanly) and the login interface flanks.
 */
export const CompanyLogoWatermark: React.FC<CompanyLogoWatermarkProps> = ({
  logoDataUrl,
  companyName,
  variant = 'system',
}) => {
  const logoSrc = getEffectiveCompanyLogoSrc(logoDataUrl);
  const altText = companyName ? `Watermark ya ${companyName}` : 'Watermark ya Kampuni';

  if (variant === 'login') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none overflow-hidden fixed inset-0 z-[3] no-print"
      >
        {/* Center large crest radiating behind the welcome header & login card */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-[520px] h-[520px] sm:w-[700px] sm:h-[700px] lg:w-[780px] lg:h-[780px] rounded-full bg-white p-3 opacity-[0.18] shadow-2xl flex items-center justify-center overflow-hidden">
            <img
              src={logoSrc}
              alt={altText}
              className="w-full h-full object-contain rounded-full"
            />
          </div>
        </div>

        {/* Unmistakable left & right emblem crests on wider screens flanking the login card */}
        <div className="hidden lg:flex absolute left-8 xl:left-16 top-1/2 -translate-y-1/2 w-56 h-56 xl:w-64 xl:h-64 rounded-full bg-white p-1.5 ring-2 ring-amber-400/40 opacity-[0.30] shadow-2xl items-center justify-center overflow-hidden">
          <img
            src={logoSrc}
            alt={altText}
            className="w-full h-full object-contain rounded-full"
          />
        </div>
        <div className="hidden lg:flex absolute right-8 xl:right-16 top-1/2 -translate-y-1/2 w-56 h-56 xl:w-64 xl:h-64 rounded-full bg-white p-1.5 ring-2 ring-amber-400/40 opacity-[0.30] shadow-2xl items-center justify-center overflow-hidden">
          <img
            src={logoSrc}
            alt={altText}
            className="w-full h-full object-contain rounded-full"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none overflow-hidden fixed inset-0 lg:left-64 z-[15] flex items-center justify-center no-print"
    >
      <div className="w-[340px] h-[340px] sm:w-[460px] sm:h-[460px] lg:w-[540px] lg:h-[540px] flex items-center justify-center opacity-[0.075] mix-blend-multiply">
        <img
          src={logoSrc}
          alt={altText}
          className="w-full h-full object-contain rounded-full"
        />
      </div>
    </div>
  );
};
