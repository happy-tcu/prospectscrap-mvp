import { NavLink, useLocation } from 'react-router-dom';
import { LayoutDashboard, Scan, Users, HelpCircle, Sparkles, Building, ChevronDown, Check, type LucideIcon } from '@/lib/icons';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useProgram } from '@/contexts/ProgramContext';

export const SHORTCUTS_HELP_EVENT = 'prospectscrap:open-shortcuts';

type NavItemDef = {
  label: string;
  to?: string;
  icon: LucideIcon;
  onClick?: () => void;
};

const navItems: NavItemDef[] = [
  { label: 'Dashboard', to: '/', icon: LayoutDashboard },
  { label: 'Scanner', to: '/scan', icon: Scan },
  { label: 'Contacts', to: '/contacts', icon: Users },
  { label: 'Programs', to: '/programs', icon: Building },
];

type SidebarProps = {
  onNavigate?: () => void;
};

const Sidebar = ({ onNavigate }: SidebarProps) => {
  const location = useLocation();
  const { memberships, currentProgramId, setCurrentProgramId } = useProgram();
  const current = memberships.find((m) => m.program_id === currentProgramId);
  const currentLabel = current ? current.name : 'Personal';

  const openShortcuts = () => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: '?', bubbles: true })
    );
    onNavigate?.();
  };

  return (
    <aside className="relative w-[260px] shrink-0 flex flex-col h-full overflow-hidden bg-[#0B1430] text-white">
      {/* Gradient mesh matching the login screen */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(600px 300px at -10% -10%, rgba(72,128,255,0.35), transparent 60%), radial-gradient(500px 300px at 110% 110%, rgba(98,38,239,0.30), transparent 60%)',
        }}
      />
      {/* Subtle grid */}
      <div
        className="absolute inset-0 opacity-[0.06] pointer-events-none"
        style={{
          backgroundImage:
            'linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />

      <div className="relative px-6 py-6 flex items-center gap-3">
        <img src="/logo.svg" alt="" className="h-9 w-9 shrink-0" />
        <div className="font-bold text-base text-white tracking-tight leading-none">
          Prospect<br />Scrap
        </div>
      </div>

      <div className="relative px-3 pb-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="w-full flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] px-3 py-2 text-left transition-colors"
            >
              <span className="h-7 w-7 rounded-md bg-white/10 flex items-center justify-center shrink-0">
                <Building className="h-4 w-4 text-white/80" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[10px] uppercase tracking-wide text-white/50">
                  Workspace
                </span>
                <span className="block text-sm font-semibold text-white truncate">
                  {currentLabel}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 text-white/60 shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel className="text-xs">Switch workspace</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => setCurrentProgramId(null)}>
              <span className="flex-1">Personal</span>
              {currentProgramId === null && <Check className="h-4 w-4 ml-2" />}
            </DropdownMenuItem>
            {memberships.length > 0 && <DropdownMenuSeparator />}
            {memberships.map((m) => (
              <DropdownMenuItem
                key={m.program_id}
                onClick={() => setCurrentProgramId(m.program_id)}
              >
                <span className="flex-1 truncate">{m.name}</span>
                {currentProgramId === m.program_id && <Check className="h-4 w-4 ml-2" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <nav className="relative flex-1 px-3 py-2 space-y-1">
        {navItems.map((item) => {
          const active =
            item.to === '/'
              ? location.pathname === '/'
              : !!item.to && location.pathname.startsWith(item.to);
          const Icon = item.icon;
          return (
            <NavLink
              key={item.label}
              to={item.to!}
              onClick={() => onNavigate?.()}
              className={cn(
                'relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all',
                active
                  ? 'bg-primary text-primary-foreground shadow-[0_8px_20px_-6px_rgba(72,128,255,0.6)]'
                  : 'text-white/70 hover:text-white hover:bg-white/5'
              )}
            >
              <span
                className={cn(
                  'h-8 w-8 rounded-lg flex items-center justify-center shrink-0 transition-colors',
                  active ? 'bg-white/20' : 'bg-white/5'
                )}
              >
                <Icon
                  className={cn(
                    'h-[18px] w-[18px]',
                    active ? 'text-white' : 'text-white/80'
                  )}
                />
              </span>
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="relative p-3 space-y-2">
        <button
          type="button"
          onClick={openShortcuts}
          className={cn(
            'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors',
            'text-white/70 hover:text-white hover:bg-white/5'
          )}
        >
          <span className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 bg-white/5">
            <HelpCircle className="h-[18px] w-[18px] text-white/80" />
          </span>
          <span>Help</span>
        </button>

        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent('prospectscrap:open-feedback'));
            onNavigate?.();
          }}
          className="w-full text-left rounded-xl border border-white/10 bg-white/[0.04] backdrop-blur-sm p-4 hover:bg-white/[0.08] hover:border-white/20 transition-all"
        >
          <div className="flex items-center gap-2 mb-2">
            <Sparkles className="h-4 w-4 text-[#4880FF]" />
            <span className="text-xs font-semibold text-white">Private beta</span>
          </div>
          <p className="text-xs text-white/60 leading-relaxed">
            You're one of the first to use Prospect Scrap.
          </p>
          <p className="text-xs text-[#4880FF] font-semibold mt-2">
            Send feedback →
          </p>
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
