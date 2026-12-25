import React from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  BookUser,
  Building2,
  Calculator,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  Landmark,
  Layers,
  LayoutDashboard,
  LogOut,
  Mail,
  MessageSquare,
  PiggyBank,
  Presentation,
  Receipt,
  ShieldCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AuthSession, ViewTab } from '../types';
import { CompanyLogoImage } from './CompanyLogoImage';
import { hasTabAccess } from '../utils/permissions';

export type SidebarSide = 'left' | 'right';

interface SidebarProps {
  companyName: string;
  district: string;
  region?: string;
  logoDataUrl?: string;
  activeTab: ViewTab;
  session: AuthSession | null;
  pendingApplicationsCount?: number;
  tomorrowRemindersCount?: number;
  onSelectTab: (tab: ViewTab) => void;
  onLock: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  side?: SidebarSide;
  collapsed?: boolean;
  onToggleSide?: () => void;
  onSetSide?: (side: SidebarSide) => void;
  onToggleCollapsed?: () => void;
}

const NAV_ITEMS: { id: ViewTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashibodi', icon: LayoutDashboard },
  { id: 'applications', label: 'Wateja wa Mtandaoni', icon: Globe },
  { id: 'customers', label: 'Wateja & Usajili', icon: Users },
  { id: 'loans', label: 'Mikopo & Adhabu', icon: Landmark },
  { id: 'schedule', label: 'Ratiba ya Marejesho', icon: CalendarClock },
  { id: 'collections', label: 'Marejesho & Risiti', icon: Receipt },
  { id: 'revenue_report', label: 'Ripoti ya Mapato', icon: BarChart3 },
  { id: 'tra_returns', label: 'Ripoti & Return za TRA', icon: FileSpreadsheet },
  { id: 'office_expenses', label: 'Mishahara & Matumizi', icon: Wallet },
  { id: 'accounting_sheets', label: 'Sheet za Uhasibu', icon: BookOpen },
  { id: 'capital', label: 'Mtaji wa Mikopo', icon: PiggyBank },
  { id: 'bank_debit', label: 'Makato ya Benki (API)', icon: CreditCard },
  { id: 'slides', label: 'Ripoti za Google Slides', icon: Presentation },
  { id: 'google_forms', label: 'Google Forms', icon: ClipboardList },
  { id: 'drive_picker', label: 'Google Picker (Drive)', icon: FolderOpen },
  { id: 'gmail', label: 'Gmail (Barua Pepe)', icon: Mail },
  { id: 'contacts', label: 'Google Contacts', icon: BookUser },
  { id: 'messaging', label: 'Ujumbe (WhatsApp)', icon: MessageSquare },
  { id: 'calculator', label: 'Kikokotoo cha Mkopo', icon: Calculator },
  { id: 'contract', label: 'Mkataba wa Mkopo', icon: FileText },
  { id: 'loan_types', label: 'Aina za Mikopo', icon: Layers },
  { id: 'staff', label: 'Wafanyakazi & Ruhusa', icon: UserCog },
  { id: 'company', label: 'Taarifa za Kampuni', icon: Building2 },
];

export const Sidebar: React.FC<SidebarProps> = ({
  companyName,
  district,
  region,
  logoDataUrl,
  activeTab,
  session,
  pendingApplicationsCount = 0,
  tomorrowRemindersCount = 0,
  onSelectTab,
  onLock,
  mobileOpen,
  onCloseMobile,
  side = 'left',
  collapsed = false,
  onToggleSide,
  onSetSide,
  onToggleCollapsed,
}) => {
  const handleNav = (id: ViewTab) => {
    onSelectTab(id);
    onCloseMobile();
  };

  const visibleNavItems = NAV_ITEMS.filter((item) => hasTabAccess(session, item.id));

  const CollapseIcon =
    side === 'left'
      ? collapsed
        ? ChevronRight
        : ChevronLeft
      : collapsed
        ? ChevronLeft
        : ChevronRight;

  const moveSideLabel =
    side === 'left' ? 'Hamisha Kulia' : 'Hamisha Kushoto';
  const collapseLabel = collapsed ? 'Panua Menyu' : 'Kunja Menyu';

  const selectSide = (nextSide: SidebarSide) => {
    if (nextSide === side) return;
    if (onSetSide) {
      onSetSide(nextSide);
    } else if (onToggleSide) {
      onToggleSide();
    }
  };

  const renderNavContent = (isCompact: boolean, isMobileDrawer: boolean) => (
    <div
      className={`relative overflow-hidden flex flex-col h-full max-h-[100dvh] bg-slate-900 text-slate-100 transition-[width] duration-200 ease-out ${
        isMobileDrawer ? 'w-72 max-w-[85vw]' : isCompact ? 'w-[72px]' : 'w-64'
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden"
      >
        <div
          className={`rounded-full bg-white p-2 opacity-[0.11] flex items-center justify-center overflow-hidden transition-all ${
            isCompact ? 'w-14 h-14' : 'w-56 h-56'
          }`}
        >
          <CompanyLogoImage
            logoDataUrl={logoDataUrl}
            alt=""
            className="w-full h-full object-contain rounded-full"
          />
        </div>
      </div>

      {/* Fixed Sidebar Header */}
      <div
        className={`relative z-10 shrink-0 border-b border-slate-800 ${
          isCompact ? 'px-2 py-3 space-y-2' : 'px-4 py-3.5 space-y-2.5'
        }`}
      >
        <div
          className={`flex items-center ${
            isCompact ? 'justify-center' : 'justify-between gap-2'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              if (!isMobileDrawer && onToggleCollapsed) {
                onToggleCollapsed();
              }
            }}
            title={
              isMobileDrawer
                ? companyName || 'MM-MICROFINANCE'
                : isCompact
                  ? 'Bonyeza kupanua menu bar'
                  : 'Bonyeza kukunja menu bar'
            }
            className={`flex items-center gap-3 min-w-0 text-left ${
              !isMobileDrawer && onToggleCollapsed ? 'cursor-pointer group' : 'cursor-default'
            }`}
          >
            <div
              className={`rounded-full bg-white p-0.5 ring-2 ring-amber-400/75 shadow-md flex items-center justify-center shrink-0 overflow-hidden transition-transform ${
                isCompact ? 'w-10 h-10' : 'w-11 h-11'
              } ${!isMobileDrawer && onToggleCollapsed ? 'group-hover:scale-105' : ''}`}
            >
              <CompanyLogoImage
                logoDataUrl={logoDataUrl}
                alt={`Logo ya ${companyName || 'MM-MICROFINANCE'}`}
                className="w-full h-full object-contain rounded-full"
              />
            </div>
            {!isCompact && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-white truncate">
                  {companyName || 'MM-MICROFINANCE'}
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  {district || 'TANDAHIMBA'}-{region || 'MTAA WA AMANI-MTWARA'}
                </div>
              </div>
            )}
          </button>

          {isMobileDrawer && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1.5 text-slate-400 hover:text-white rounded-md shrink-0"
              aria-label="Funga menyu"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Left / Right Move & Collapse Controls */}
        {(onToggleSide || onSetSide || (!isMobileDrawer && onToggleCollapsed)) && (
          <div
            className={`flex items-center gap-1.5 ${
              isCompact ? 'flex-col' : 'justify-between'
            }`}
          >
            {(onToggleSide || onSetSide) &&
              (isCompact ? (
                <button
                  type="button"
                  onClick={() => selectSide(side === 'left' ? 'right' : 'left')}
                  title={moveSideLabel}
                  aria-label={moveSideLabel}
                  className="inline-flex items-center justify-center w-10 h-9 rounded-lg bg-slate-800/90 hover:bg-slate-700 active:bg-slate-600 border border-slate-700/80 text-slate-200 hover:text-white transition-colors touch-manipulation"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                </button>
              ) : (
                <div
                  role="group"
                  aria-label="Upande wa menu bar"
                  className="flex-1 grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-800/90 border border-slate-700/80"
                >
                  <button
                    type="button"
                    onClick={() => selectSide('left')}
                    aria-pressed={side === 'left'}
                    className={`inline-flex items-center justify-center gap-1 min-h-[34px] px-2 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap touch-manipulation ${
                      side === 'left'
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'text-slate-300 hover:text-white hover:bg-slate-700/70 active:bg-slate-600'
                    }`}
                  >
                    <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                    <span>Kushoto</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectSide('right')}
                    aria-pressed={side === 'right'}
                    className={`inline-flex items-center justify-center gap-1 min-h-[34px] px-2 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap touch-manipulation ${
                      side === 'right'
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'text-slate-300 hover:text-white hover:bg-slate-700/70 active:bg-slate-600'
                    }`}
                  >
                    <span>Kulia</span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>
              ))}
            {!isMobileDrawer && onToggleCollapsed && (
              <button
                type="button"
                onClick={onToggleCollapsed}
                title={collapseLabel}
                aria-label={collapseLabel}
                className={`inline-flex items-center justify-center gap-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 active:bg-slate-600 border border-slate-700/80 text-slate-200 hover:text-white text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 touch-manipulation ${
                  isCompact ? 'w-10 h-9 p-0' : 'min-h-[42px] px-2.5'
                }`}
              >
                <CollapseIcon className="w-3.5 h-3.5 shrink-0" />
                {!isCompact && <span>Kunja</span>}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Independently Scrollable Navigation List */}
      <nav
        aria-label="Menyu kuu ya mfumo"
        className={`relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain sidebar-scroll py-3 space-y-1 ${
          isCompact ? 'px-2' : 'px-3'
        }`}
      >
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const badgeCount =
            item.id === 'applications'
              ? pendingApplicationsCount
              : item.id === 'messaging'
                ? tomorrowRemindersCount
                : 0;
          const label = badgeCount > 0 ? `${item.label} (${badgeCount})` : item.label;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              title={isCompact ? label : undefined}
              aria-label={label}
              className={`relative w-full flex items-center rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isCompact ? 'justify-center p-2.5' : 'gap-3 px-3 py-2.5'
              } ${
                active
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!isCompact && <span className="truncate">{label}</span>}
              {isCompact && badgeCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-slate-950 text-[9px] font-bold flex items-center justify-center">
                  {badgeCount > 99 ? '99+' : badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Fixed Sidebar Footer */}
      <div
        className={`relative z-10 shrink-0 border-t border-slate-800 space-y-2.5 ${
          isCompact ? 'p-2' : 'p-3'
        }`}
      >
        {session && !isCompact && (
          <div className="px-3 py-2.5 rounded-lg bg-slate-800/80 border border-slate-700/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white truncate">
                {session.fullName}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold rounded ${
                  session.actorType === 'admin'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-sky-500/20 text-sky-300'
                }`}
              >
                <ShieldCheck className="w-2.5 h-2.5" />
                {session.actorType === 'admin' ? 'ADMIN' : 'STAFF'}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 truncate mt-0.5">
              {session.roleTitle} · @{session.username}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onLock}
          title={isCompact ? 'Ondoka (Log Out)' : undefined}
          aria-label="Ondoka (Log Out)"
          className={`w-full flex items-center rounded-lg text-sm font-semibold text-red-200 bg-red-950/40 hover:bg-red-900/60 hover:text-white transition-colors whitespace-nowrap ${
            isCompact ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2.5'
          }`}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!isCompact && <span>Ondoka (Log Out)</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar: Independent full-viewport height scroll & movable Left/Right */}
      <aside
        className={`relative z-20 hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen lg:self-start shrink-0 bg-slate-900 no-print ${
          side === 'right' ? 'border-l border-slate-800' : 'border-r border-slate-800'
        }`}
      >
        {renderNavContent(collapsed, false)}
      </aside>

      {/* Mobile Drawer: Explicit left-0 / right-0 anchoring for reliable toggling on phones */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Menyu kuu ya mfumo"
        >
          <div
            className="absolute inset-0 z-0 bg-slate-900/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div
            key={side}
            className={`absolute inset-y-0 z-10 flex h-full max-h-[100dvh] shadow-2xl ${
              side === 'right'
                ? 'right-0 border-l border-slate-800'
                : 'left-0 border-r border-slate-800'
            }`}
          >
            {renderNavContent(false, true)}
          </div>
        </div>
      )}
    </>
  );
};

