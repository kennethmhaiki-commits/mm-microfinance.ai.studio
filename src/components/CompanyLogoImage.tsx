import React, { useEffect, useState } from 'react';
import {
  DEFAULT_COMPANY_LOGO_PATH,
  getEffectiveCompanyLogoSrc,
} from '../utils/companyLogo';

interface CompanyLogoImageProps {
  logoDataUrl?: string;
  alt: string;
  className?: string;
  loading?: 'eager' | 'lazy';
}

/**
 * Renders the company logo reliably with automatic fallback to the Vite-bundled
 * official MM Microfinance crest if a custom logo URL ever fails to decode.
 */
export const CompanyLogoImage: React.FC<CompanyLogoImageProps> = ({
  logoDataUrl,
  alt,
  className = 'w-full h-full object-contain rounded-full',
  loading = 'eager',
}) => {
  const preferredSrc = getEffectiveCompanyLogoSrc(logoDataUrl);
  const [src, setSrc] = useState<string>(preferredSrc);

  useEffect(() => {
    setSrc(preferredSrc);
  }, [preferredSrc]);

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      draggable={false}
      onError={() => {
        if (src !== DEFAULT_COMPANY_LOGO_PATH) {
          setSrc(DEFAULT_COMPANY_LOGO_PATH);
        }
      }}
      className={className}
    />
  );
};
