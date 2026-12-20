import React from 'react';
import { getEffectiveCompanyLogoSrc } from '../utils/companyLogo';
import { CompanyLogoImage } from './CompanyLogoImage';

interface CompanyLogoWatermarkProps {
  logoDataUrl?: string;
  companyName?: string;
  variant?: 'system' | 'login' | 'card';
}

/**
 * Displays the official company logo as a crisp, unmistakable, non-interactive
 * watermark across every interface:
 * - "login": Full-bleed subtle pattern + large center crest + crisp flank emblems
 * - "system": Full-workspace tiled/corner accents + central crest (multiply blend
 *   so white cards reveal only the navy, gold, and teal crest ink without hurting contrast)
 * - "card": Centered subtle document/profile watermark for modals, receipts, and contracts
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
        {/* Subtle full-screen repeating watermark field so every corner carries the brand */}
        <div
          className="absolute inset-0 opacity-[0.10]"
          style={{
            backgroundImage: `url("${logoSrc}")`,
            backgroundSize: '180px 180px',
            backgroundRepeat: 'repeat',
            backgroundPosition: 'center',
          }}
        />

        {/* Soft dark radial vignette keeps login typography crisp over the tiled crests */}
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(15,23,42,0.52)_0%,rgba(15,23,42,0.72)_100%)]" />

        {/* Large center crest radiating behind the welcome header & login card */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-[460px] h-[460px] sm:w-[640px] sm:h-[640px] lg:w-[740px] lg:h-[740px] rounded-full bg-white p-3 opacity-[0.34] ring-2 ring-amber-400/70 shadow-2xl flex items-center justify-center overflow-hidden">
            <CompanyLogoImage
              logoDataUrl={logoDataUrl}
              alt={altText}
              className="w-full h-full object-contain rounded-full"
            />
          </div>
        </div>

        {/* Unmistakable left & right emblem crests flanking the login card on desktop */}
        <div className="hidden lg:flex absolute left-8 xl:left-16 top-1/2 -translate-y-1/2 w-56 h-56 xl:w-64 xl:h-64 rounded-full bg-white p-2 ring-2 ring-amber-400/80 opacity-[0.72] shadow-2xl items-center justify-center overflow-hidden">
          <CompanyLogoImage
            logoDataUrl={logoDataUrl}
            alt={altText}
            className="w-full h-full object-contain rounded-full"
          />
        </div>
        <div className="hidden lg:flex absolute right-8 xl:right-16 top-1/2 -translate-y-1/2 w-56 h-56 xl:w-64 xl:h-64 rounded-full bg-white p-2 ring-2 ring-amber-400/80 opacity-[0.72] shadow-2xl items-center justify-center overflow-hidden">
          <CompanyLogoImage
            logoDataUrl={logoDataUrl}
            alt={altText}
            className="w-full h-full object-contain rounded-full"
          />
        </div>
      </div>
    );
  }

  if (variant === 'card') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden"
      >
        <div className="w-64 h-64 sm:w-80 sm:h-80 opacity-[0.11] mix-blend-multiply flex items-center justify-center">
          <CompanyLogoImage
            logoDataUrl={logoDataUrl}
            alt=""
            className="w-full h-full object-contain rounded-full"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none overflow-hidden fixed inset-0 lg:left-64 z-[15] no-print"
    >
      {/* Prominent central crest visible across all workspace, dashboard, and profile pages */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="w-[340px] h-[340px] sm:w-[460px] sm:h-[460px] lg:w-[560px] lg:h-[560px] flex items-center justify-center opacity-[0.16] mix-blend-multiply">
          <CompanyLogoImage
            logoDataUrl={logoDataUrl}
            alt={altText}
            className="w-full h-full object-contain rounded-full"
          />
        </div>
      </div>

      {/* Subtle corner crests so the brand background remains visible even when scrolling wide tables/profiles */}
      <div className="hidden sm:flex absolute top-20 right-8 w-40 h-40 lg:w-48 lg:h-48 opacity-[0.12] mix-blend-multiply items-center justify-center">
        <CompanyLogoImage
          logoDataUrl={logoDataUrl}
          alt=""
          className="w-full h-full object-contain rounded-full"
        />
      </div>
      <div className="hidden sm:flex absolute bottom-8 left-8 w-40 h-40 lg:w-48 lg:h-48 opacity-[0.12] mix-blend-multiply items-center justify-center">
        <CompanyLogoImage
          logoDataUrl={logoDataUrl}
          alt=""
          className="w-full h-full object-contain rounded-full"
        />
      </div>
    </div>
  );
};
