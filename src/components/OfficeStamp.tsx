import React, { useId } from 'react';
import { formatDateSW } from '../utils/finance';

interface OfficeStampProps {
  dateStr: string;
  dateLabel?: string;
  size?: number;
  className?: string;
}

export const OfficeStamp: React.FC<OfficeStampProps> = ({
  dateStr,
  dateLabel = 'TAREHE YA MKOPO',
  size = 172,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const topArcId = `mm-stamp-top-${uid}`;
  const bottomArcId = `mm-stamp-bot-${uid}`;
  const formattedDate = formatDateSW(dateStr).toUpperCase();

  return (
    <div
      className={`select-none shrink-0 ${className}`}
      style={{
        transform: 'rotate(-6deg)',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
      aria-label={`Muhuri wa Ofisi MM MICROFINANCE-TANDAHIMBA Tarehe ${formattedDate}`}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 180 180"
        xmlns="http://www.w3.org/2000/svg"
        className="font-sans"
      >
        <defs>
          <path id={topArcId} d="M 31.74,111.20 A 62,62 0 1,1 148.26,111.20" />
          <path id={bottomArcId} d="M 30.20,117.90 A 66,66 0 0,0 149.80,117.90" />
        </defs>
        <circle
          cx="90"
          cy="90"
          r="82"
          fill="rgba(30, 58, 138, 0.04)"
          stroke="#1e3a8a"
          strokeWidth="3.5"
        />
        <circle
          cx="90"
          cy="90"
          r="76"
          fill="none"
          stroke="#1e3a8a"
          strokeWidth="1.2"
        />
        <circle
          cx="90"
          cy="90"
          r="48"
          fill="none"
          stroke="#1e3a8a"
          strokeWidth="1.4"
        />

        <text
          fill="#1e3a8a"
          fontSize="10"
          fontWeight="800"
          letterSpacing="1"
        >
          <textPath href={`#${topArcId}`} startOffset="50%" textAnchor="middle">
            MM MICROFINANCE-TANDAHIMBA
          </textPath>
        </text>

        <text
          fill="#1e3a8a"
          fontSize="8.2"
          fontWeight="700"
          letterSpacing="1"
        >
          <textPath href={`#${bottomArcId}`} startOffset="50%" textAnchor="middle">
            ★ MHURI RASMI WA OFISI ★
          </textPath>
        </text>

        <text
          x="90"
          y="62"
          textAnchor="middle"
          fill="#1e3a8a"
          fontSize="6.5"
          fontWeight="700"
          letterSpacing="0.8"
        >
          OFISI YA MIKOPO
        </text>

        <line
          x1="44"
          y1="69"
          x2="136"
          y2="69"
          stroke="#1e3a8a"
          strokeWidth="1.2"
        />

        <text
          x="90"
          y="81"
          textAnchor="middle"
          fill="#1e3a8a"
          fontSize="6.5"
          fontWeight="700"
          letterSpacing="0.6"
        >
          {dateLabel}
        </text>

        <text
          x="90"
          y="99"
          textAnchor="middle"
          fill="#1e3a8a"
          fontSize="12.5"
          fontWeight="800"
          letterSpacing="0.8"
        >
          {formattedDate}
        </text>

        <line
          x1="44"
          y1="109"
          x2="136"
          y2="109"
          stroke="#1e3a8a"
          strokeWidth="1.2"
        />

        <text
          x="90"
          y="122"
          textAnchor="middle"
          fill="#1e3a8a"
          fontSize="6.5"
          fontWeight="700"
          letterSpacing="0.8"
        >
          IMETHIBITISHWA
        </text>
      </svg>
    </div>
  );
};
