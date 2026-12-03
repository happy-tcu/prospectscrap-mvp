import { useEffect, useState } from 'react';
import { Menu, Search, Bell, LogOut, Sparkles } from '@/lib/icons';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ThemeToggle from '@/components/ThemeToggle';
import Sidebar from '@/components/Sidebar';
import { supabase } from '@/integrations/supabase/client';

const Topbar = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [email, setEmail] = useState<string>('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user.email ?? '');
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setEmail(s?.user.email ?? '');
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const initial = (email[0] ?? '?').toUpperCase();

  return (
    <header className="h-12 shrink-0 bg-band text-band-foreground sticky top-0 z-30 flex items-center gap-3 px-4 md:px-8">
      {/* Mobile hamburger */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden text-band-foreground hover:bg-white/10 hover:text-band-foreground"
          aria-label="Open navigation"
          onClick={() => setMobileOpen(true)}
        >
          <Menu className="h-5 w-5" />
        </Button>
        <SheetContent side="left" className="p-0 w-[260px]">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Sidebar onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      {/* Search (temporary no-op) */}
      <div className="flex-1 max-w-md">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 opacity-70" />
          {/* TODO: wire to contacts search */}
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              // TODO: wire to contacts search
              // eslint-disable-next-line no-console
              console.log('[topbar search]', e.target.value);
            }}
            placeholder="Search"
            className="h-8 w-full rounded-sm bg-transparent border border-white/40 dark:border-black/30 pl-9 pr-3 text-xs outline-none focus:border-white dark:focus:border-black placeholder:text-band-foreground/70"
          />
        </div>
      </div>

      <div className="flex items-center gap-2 ml-auto">
        <Button
          variant="outline"
          size="sm"
          className="hidden sm:inline-flex h-8 gap-1.5 rounded-sm bg-transparent text-band-foreground border-white/50 dark:border-black/30 hover:bg-white/10 hover:text-band-foreground"
          onClick={() => window.dispatchEvent(new CustomEvent('prospectscrap:open-feedback'))}
        >
          <Sparkles className="h-4 w-4" />
          Feedback
        </Button>
        <Button variant="ghost" size="icon" aria-label="Notifications" className="relative h-8 w-8 text-band-foreground hover:bg-white/10 hover:text-band-foreground">
          <Bell className="h-4 w-4" />
          <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-destructive ring-2 ring-band" />
        </Button>
        <ThemeToggle />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2 pl-1 pr-2 py-0.5 rounded-sm hover:bg-white/10 transition-colors"
              aria-label="Account menu"
            >
              <span className="w-6 h-6 rounded-full bg-band-foreground text-band flex items-center justify-center text-[11px] font-semibold">
                {initial}
              </span>
              <span className="hidden sm:inline text-xs text-band-foreground max-w-[160px] truncate">
                {email}
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="truncate">{email || 'Signed in'}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => supabase.auth.signOut()}>
              <LogOut className="h-4 w-4 mr-2" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
};

export default Topbar;
