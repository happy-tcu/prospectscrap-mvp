import { NavLink, useLocation } from 'react-router-dom';
import { LayoutDashboard, Scan, Users, HelpCircle, Sparkles, Building, ChevronDown, Check, List, type LucideIcon } from '@/lib/icons';
import { useScanQueue } from '@/contexts/ScanQueueContext';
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
  { label: 'Queue', to: '/queue', icon: List },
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
  const queue = useScanQueue();
  const queueActive = queue?.activeCount ?? 0;
  const queueReady = queue?.jobs.filter((j) => j.status === 'ready').length ?? 0;

  const openShortcuts = () => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: '?', bubbles: true })
    );
    onNavigate?.();
  };

  return (
    <aside className="w-[240px] shrink-0 flex flex-col h-full bg-card text-foreground border-r border-border">
      <div className="h-12 px-5 flex items-center gap-2 bg-band text-band-foreground">
        <img src="/logo-mono.svg" alt="" className="h-5 w-5 shrink-0 invert dark:invert-0" />
        <span className="text-sm font-semibold tracking-tight">Prospect Scrap</span>
      </div>

      <div className="px-5 pt-6 pb-4">
        <div className="fig-label mb-2">Workspace</div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="w-full flex items-center gap-2 border border-foreground/70 px-3 py-2 text-left hover:bg-accent transition-colors"
            >
              <Building className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="flex-1 min-w-0 text-sm truncate">{currentLabel}</span>
              <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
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

      <nav className="flex-1 px-5 py-2">
        <div className="fig-label mb-2">Sections</div>
        <ul className="border-t border-foreground/80">
          {navItems.map((item, i) => {
            const active =
              item.to === '/'
                ? location.pathname === '/'
                : !!item.to && location.pathname.startsWith(item.to);
            const Icon = item.icon;
            return (
              <li key={item.label} className="border-b border-border">
                <NavLink
                  to={item.to!}
                  onClick={() => onNavigate?.()}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-3 py-2.5 text-sm transition-colors',
                    active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <span
                    className={cn(
                      'font-mono text-[11px] w-6 h-6 rounded-full flex items-center justify-center shrink-0',
                      active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                    )}
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="flex-1">{item.label}</span>
                  {item.to === '/queue' && (queueActive > 0 || queueReady > 0) && (
                    <span
                      className={cn(
                        'font-mono text-[10px] px-1.5 py-0.5',
                        queueActive ? 'bg-primary text-primary-foreground animate-pulse' : 'bg-foreground text-background'
                      )}
                      title={queueActive ? `${queueActive} running` : `${queueReady} ready to review`}
                    >
                      {queueActive || queueReady}
                    </span>
                  )}
                  <Icon className="h-4 w-4 opacity-60" />
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="px-5 pb-5 space-y-3">
        <button
          type="button"
          onClick={openShortcuts}
          className="w-full flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <HelpCircle className="h-4 w-4" />
          <span>Keyboard shortcuts</span>
        </button>

        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent('prospectscrap:open-feedback'));
            onNavigate?.();
          }}
          className="w-full text-left border-t border-foreground/80 pt-3 group"
        >
          <div className="fig-label flex items-center gap-1.5 mb-1">
            <Sparkles className="h-3 w-3" /> Private beta
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            You're one of the first to use Prospect Scrap.
          </p>
          <p className="text-xs text-primary mt-1 group-hover:underline">Send feedback →</p>
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
