import React, { useState } from 'react';
import tzs10000Img from '../assets/images/tzs_10000_clean.jpg';
import tzs1000Img from '../assets/images/tzs_1000_clean.jpg';

interface FallingBanknotesBgProps {
  variant?: 'login' | 'dashboard';
}

type NoteDenomination = '10000' | '1000';

interface BanknoteSpec {
  id: number;
  denomination: NoteDenomination;
  anchor: 'left' | 'right';
  offsetPct: number;
  reducedTopVh: number;
  widthClass: string;
  durationSec: number;
  delaySec: number;
  swayX: number;
  startRot: number;
  endRot: number;
  loginOpacity: number;
  dashboardOpacity: number;
}

// Symmetric 50/50 split across BOTH left & right sides (8 x TZS 10,000 + 8 x TZS 1,000)
// Using `right` anchoring on the right-flank ensures notes never clip off the right viewport edge.
const BANKNOTE_ITEMS: BanknoteSpec[] = [
  // Left side (outer to inner) — 4 x 10,000 & 4 x 1,000
  { id: 1, denomination: '10000', anchor: 'left', offsetPct: 1.5, reducedTopVh: 10, widthClass: 'w-24 sm:w-36 md:w-44', durationSec: 12.5, delaySec: -1.5, swayX: 16, startRot: -12, endRot: 14, loginOpacity: 0.96, dashboardOpacity: 0.92 },
  { id: 2, denomination: '1000', anchor: 'left', offsetPct: 4, reducedTopVh: 46, widthClass: 'w-24 sm:w-36 md:w-44', durationSec: 14.5, delaySec: -7.5, swayX: -12, startRot: 10, endRot: -14, loginOpacity: 0.96, dashboardOpacity: 0.92 },
  { id: 3, denomination: '10000', anchor: 'left', offsetPct: 10, reducedTopVh: 74, widthClass: 'w-24 sm:w-36 md:w-40', durationSec: 13.5, delaySec: -4.2, swayX: 18, startRot: -8, endRot: 16, loginOpacity: 0.95, dashboardOpacity: 0.9 },
  { id: 4, denomination: '1000', anchor: 'left', offsetPct: 16, reducedTopVh: 24, widthClass: 'w-24 sm:w-36 md:w-40', durationSec: 15.5, delaySec: -11.2, swayX: -16, startRot: 12, endRot: -12, loginOpacity: 0.94, dashboardOpacity: 0.9 },
  { id: 5, denomination: '10000', anchor: 'left', offsetPct: 23, reducedTopVh: 58, widthClass: 'w-24 sm:w-32 md:w-36', durationSec: 15, delaySec: -9.0, swayX: 14, startRot: -15, endRot: 12, loginOpacity: 0.92, dashboardOpacity: 0.88 },
  { id: 6, denomination: '1000', anchor: 'left', offsetPct: 29, reducedTopVh: 16, widthClass: 'w-24 sm:w-32 md:w-36', durationSec: 16.5, delaySec: -2.8, swayX: -14, startRot: 8, endRot: -16, loginOpacity: 0.92, dashboardOpacity: 0.88 },
  { id: 7, denomination: '10000', anchor: 'left', offsetPct: 37, reducedTopVh: 80, widthClass: 'w-24 sm:w-32 md:w-36', durationSec: 14, delaySec: -6.4, swayX: 18, startRot: -10, endRot: 14, loginOpacity: 0.9, dashboardOpacity: 0.88 },
  { id: 8, denomination: '1000', anchor: 'left', offsetPct: 43, reducedTopVh: 34, widthClass: 'w-24 sm:w-32 md:w-36', durationSec: 17, delaySec: -13.5, swayX: -16, startRot: 11, endRot: -13, loginOpacity: 0.9, dashboardOpacity: 0.88 },

  // Right side (outer to inner, anchored with `right`) — 4 x 10,000 & 4 x 1,000
  { id: 9, denomination: '1000', anchor: 'right', offsetPct: 1.5, reducedTopVh: 14, widthClass: 'w-24 sm:w-36 md:w-44', durationSec: 13, delaySec: -3.2, swayX: -16, startRot: 12, endRot: -14, loginOpacity: 0.96, dashboardOpacity: 0.92 },
  { id: 10, denomination: '10000', anchor: 'right', offsetPct: 4, reducedTopVh: 52, widthClass: 'w-24 sm:w-36 md:w-44', durationSec: 15, delaySec: -9.8, swayX: 12, startRot: -10, endRot: 15, loginOpacity: 0.96, dashboardOpacity: 0.92 },
  { id: 11, denomination: '1000', anchor: 'right', offsetPct: 10, reducedTopVh: 78, widthClass: 'w-24 sm:w-36 md:w-40', durationSec: 13.8, delaySec: -5.8, swayX: -18, startRot: 9, endRot: -15, loginOpacity: 0.95, dashboardOpacity: 0.9 },
  { id: 12, denomination: '10000', anchor: 'right', offsetPct: 16, reducedTopVh: 28, widthClass: 'w-24 sm:w-36 md:w-40', durationSec: 16, delaySec: -12.4, swayX: 16, startRot: -14, endRot: 12, loginOpacity: 0.94, dashboardOpacity: 0.9 },
  { id: 13, denomination: '1000', anchor: 'right', offsetPct: 23, reducedTopVh: 62, widthClass: 'w-24 sm:w-32 md:w-36', durationSec: 14.8, delaySec: -1.2, swayX: -14, startRot: 14, endRot: -11, loginOpacity: 0.92, dashboardOpacity: 0.88 },
  { id: 14, denomination: '10000', anchor: 'right', offsetPct: 29, reducedTopVh: 18, widthClass: 'w-24 sm:w-32 md:w-36', durationSec: 16.8, delaySec: -8.1, swayX: 14, startRot: -9, endRot: 16, loginOpacity: 0.92, dashboardOpacity: 0.88 },
  { id: 15, denomination: '1000', anchor: 'right', offsetPct: 37, reducedTopVh: 84, widthClass: 'w-24 sm:w-32 md:w-36', durationSec: 14.2, delaySec: -4.9, swayX: -18, startRot: 10, endRot: -14, loginOpacity: 0.9, dashboardOpacity: 0.88 },
  { id: 16, denomination: '10000', anchor: 'right', offsetPct: 43, reducedTopVh: 40, widthClass: 'w-24 sm:w-32 md:w-36', durationSec: 17.4, delaySec: -14.2, swayX: 16, startRot: -12, endRot: 12, loginOpacity: 0.9, dashboardOpacity: 0.88 },
];

// Gentle foreground ambient layer for the logged-in dashboard (non-blocking pointer-events-none)
// Ensures banknotes remain unmistakably visible across full-width dashboard cards & hero banners.
const DASHBOARD_FOREGROUND_ITEMS: BanknoteSpec[] = [
  { id: 101, denomination: '10000', anchor: 'left', offsetPct: 1, reducedTopVh: 15, widthClass: 'w-20 sm:w-28 md:w-32', durationSec: 15.5, delaySec: -3.5, swayX: 14, startRot: -11, endRot: 13, loginOpacity: 0.34, dashboardOpacity: 0.38 },
  { id: 102, denomination: '1000', anchor: 'left', offsetPct: 14, reducedTopVh: 55, widthClass: 'w-20 sm:w-28 md:w-32', durationSec: 17.5, delaySec: -10.5, swayX: -14, startRot: 9, endRot: -13, loginOpacity: 0.3, dashboardOpacity: 0.28 },
  { id: 103, denomination: '10000', anchor: 'left', offsetPct: 34, reducedTopVh: 30, widthClass: 'w-20 sm:w-24 md:w-28', durationSec: 18.5, delaySec: -6.0, swayX: 16, startRot: -9, endRot: 11, loginOpacity: 0.26, dashboardOpacity: 0.24 },
  { id: 104, denomination: '1000', anchor: 'right', offsetPct: 1, reducedTopVh: 22, widthClass: 'w-20 sm:w-28 md:w-32', durationSec: 16, delaySec: -8.2, swayX: -14, startRot: 12, endRot: -12, loginOpacity: 0.34, dashboardOpacity: 0.38 },
  { id: 105, denomination: '10000', anchor: 'right', offsetPct: 14, reducedTopVh: 68, widthClass: 'w-20 sm:w-28 md:w-32', durationSec: 18, delaySec: -2.2, swayX: 14, startRot: -12, endRot: 14, loginOpacity: 0.3, dashboardOpacity: 0.28 },
  { id: 106, denomination: '1000', anchor: 'right', offsetPct: 34, reducedTopVh: 42, widthClass: 'w-20 sm:w-24 md:w-28', durationSec: 19, delaySec: -13.0, swayX: -16, startRot: 10, endRot: -10, loginOpacity: 0.26, dashboardOpacity: 0.24 },
];

const BanknoteSvgFallback: React.FC<{ denomination: NoteDenomination }> = ({
  denomination,
}) => {
  const isTenThousand = denomination === '10000';
  return (
    <svg
      viewBox="0 0 320 160"
      className="w-full h-full block"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={
        isTenThousand
          ? 'Noti ya Tanzania Shilingi 10,000'
          : 'Noti ya Tanzania Shilingi 1,000'
      }
    >
      <defs>
        <linearGradient id={`tzs-fb-${denomination}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={isTenThousand ? '#881337' : '#173b8f'} />
          <stop offset="50%" stopColor={isTenThousand ? '#be123c' : '#1d4ed8'} />
          <stop offset="100%" stopColor={isTenThousand ? '#e11d48' : '#0284c7'} />
        </linearGradient>
      </defs>
      <rect width="320" height="160" rx="6" fill={`url(#tzs-fb-${denomination})`} />
      <rect
        x="8"
        y="8"
        width="304"
        height="144"
        rx="4"
        fill="none"
        stroke={isTenThousand ? '#fecdd3' : '#bae6fd'}
        strokeWidth="1.5"
        strokeOpacity="0.72"
      />
      <rect x="208" y="8" width="9" height="144" fill="#fef08a" opacity="0.72" />
      <text
        x="20"
        y="30"
        fill={isTenThousand ? '#ffe4e6' : '#e0f2fe'}
        fontSize="11"
        fontWeight="800"
        letterSpacing="1.1"
        fontFamily="sans-serif"
      >
        BENKI KUU YA TANZANIA
      </text>
      <text
        x="20"
        y="45"
        fill="#fef08a"
        fontSize="8"
        fontWeight="700"
        letterSpacing="0.8"
        fontFamily="sans-serif"
      >
        {isTenThousand ? 'SHILINGI ELFU KUMI' : 'SHILINGI ELFU MOJA'}
      </text>
      <text
        x="300"
        y="37"
        textAnchor="end"
        fill="#ffffff"
        fontSize="22"
        fontWeight="900"
        fontFamily="monospace"
      >
        {denomination}
      </text>
      <text
        x="20"
        y="141"
        fill="#ffffff"
        fontSize="18"
        fontWeight="900"
        fontFamily="monospace"
      >
        {denomination}
      </text>
      <text
        x="300"
        y="141"
        textAnchor="end"
        fill="#fef08a"
        fontSize="13"
        fontWeight="800"
        fontFamily="monospace"
      >
        {isTenThousand ? 'TSH 10,000' : 'TSH 1,000'}
      </text>
    </svg>
  );
};

export const FallingBanknotesBg: React.FC<FallingBanknotesBgProps> = ({
  variant = 'login',
}) => {
  const [failedTenThousand, setFailedTenThousand] = useState(false);
  const [failedOneThousand, setFailedOneThousand] = useState(false);

  const renderLayer = (items: BanknoteSpec[], zClass: string, isForeground: boolean) => {
    const baseClass =
      variant === 'dashboard'
        ? `fixed inset-y-0 left-0 lg:left-64 right-0 pointer-events-none overflow-hidden ${zClass} no-print select-none`
        : `fixed inset-0 pointer-events-none overflow-hidden ${zClass} no-print select-none`;

    return (
      <div className={baseClass} aria-hidden="true">
        {items.map((item) => {
          const isTenThousand = item.denomination === '10000';
          const opacity =
            variant === 'dashboard' ? item.dashboardOpacity : item.loginOpacity;
          const imgSrc = isTenThousand ? tzs10000Img : tzs1000Img;
          const imgFailed = isTenThousand ? failedTenThousand : failedOneThousand;
          const midRot = (item.startRot + item.endRot) / 2;

          const noteStyle: React.CSSProperties & Record<string, string | number> = {
            ...(item.anchor === 'left'
              ? { left: `${item.offsetPct}%` }
              : { right: `${item.offsetPct}%` }),
            top: '0px',
            animation: `tzs-banknote-fall ${item.durationSec}s linear ${item.delaySec}s infinite`,
            '--sway-x': `${item.swayX}px`,
            '--start-rot': `${item.startRot}deg`,
            '--mid-rot': `${midRot}deg`,
            '--end-rot': `${item.endRot}deg`,
            '--reduced-top': `${item.reducedTopVh}vh`,
          };

          return (
            <div
              key={item.id}
              style={noteStyle}
              className={`tzs-falling-note absolute ${item.widthClass} aspect-[2/1]`}
            >
              <div
                style={{ opacity }}
                className={`w-full h-full rounded-[5px] overflow-hidden ${
                  variant === 'login'
                    ? 'border border-white/75 shadow-[0_14px_32px_rgba(0,0,0,0.48)]'
                    : isForeground
                      ? 'border border-white/50 shadow-[0_6px_16px_rgba(15,23,42,0.18)]'
                      : 'border border-slate-900/20 shadow-[0_10px_24px_rgba(15,23,42,0.22)]'
                } ${
                  isTenThousand ? 'bg-rose-950/20' : 'bg-blue-950/20'
                }`}
              >
                {imgFailed ? (
                  <BanknoteSvgFallback denomination={item.denomination} />
                ) : (
                  <img
                    src={imgSrc}
                    alt={
                      isTenThousand
                        ? 'Noti halisi ya Tanzania Shilingi 10,000'
                        : 'Noti halisi ya Tanzania Shilingi 1,000'
                    }
                    referrerPolicy="no-referrer"
                    loading="eager"
                    decoding="async"
                    draggable={false}
                    onError={() =>
                      isTenThousand
                        ? setFailedTenThousand(true)
                        : setFailedOneThousand(true)
                    }
                    className={`w-full h-full object-cover select-none pointer-events-none ${
                      variant === 'login' ? 'brightness-[1.06] contrast-[1.06]' : ''
                    } ${isTenThousand ? 'scale-[1.08]' : 'scale-[1.10]'}`}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <>
      {renderLayer(BANKNOTE_ITEMS, variant === 'dashboard' ? 'z-[1]' : 'z-[2]', false)}
      {variant === 'dashboard' && renderLayer(DASHBOARD_FOREGROUND_ITEMS, 'z-[15]', true)}
    </>
  );
};
