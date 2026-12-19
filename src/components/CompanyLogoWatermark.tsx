import React from 'react';
import { CompanyLogoImage } from './CompanyLogoImage';

interface CompanyLogoWatermarkProps {
  logoDataUrl?: string;
  companyName?: string;
  variant?: 'system' | 'login';
}

/**
 * Displays the official company logo as a crisp, unmistakable, non-interactive
 * watermark across both the login interface (center crest + side emblems) and
 * the main workspace background (multiply blend so white surfaces reveal only
 * the navy, gold, and teal crest ink cleanly without blocking text).
 */
export const CompanyLogoWatermark: React.FC<CompanyLogoWatermarkProps> = ({
  logoDataUrl,
  companyName,
  variant = 'system',
}) => {
  const altText = companyName ? `Watermark ya ${companyName}` : 'Watermark ya Kampuni';

  if (variant === 'login') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none overflow-hidden fixed inset-0 z-[3] no-print"
      >
        {/* Center large crest radiating behind the welcome header & login card */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-[440px] h-[440px] sm:w-[620px] sm:h-[620px] lg:w-[700px] lg:h-[700px] rounded-full bg-white p-2.5 opacity-[0.26] ring-2 ring-amber-400/50 shadow-2xl flex items-center justify-center overflow-hidden">
            <CompanyLogoImage
              logoDataUrl={logoDataUrl}
              alt={altText}
              className="w-full h-full object-contain rounded-full"
            />
          </div>
        </div>

        {/* Left & right emblem crests clearly flanking the login card on desktop */}
        <div className="hidden lg:flex absolute left-8 xl:left-16 top-1/2 -translate-y-1/2 w-52 h-52 xl:w-64 xl:h-64 rounded-full bg-white p-2 ring-2 ring-amber-400/70 opacity-[0.55] shadow-2xl items-center justify-center overflow-hidden">
          <CompanyLogoImage
            logoDataUrl={logoDataUrl}
            alt={altText}
            className="w-full h-full object-contain rounded-full"
          />
        </div>
        <div className="hidden lg:flex absolute right-8 xl:right-16 top-1/2 -translate-y-1/2 w-52 h-52 xl:w-64 xl:h-64 rounded-full bg-white p-2 ring-2 ring-amber-400/70 opacity-[0.55] shadow-2xl items-center justify-center overflow-hidden">
          <CompanyLogoImage
            logoDataUrl={logoDataUrl}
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
      <div className="w-[340px] h-[340px] sm:w-[460px] sm:h-[460px] lg:w-[560px] lg:h-[560px] flex items-center justify-center opacity-[0.14] mix-blend-multiply">
        <CompanyLogoImage
          logoDataUrl={logoDataUrl}
          alt={altText}
          className="w-full h-full object-contain rounded-full"
        />
      </div>
    </div>
  );
};
