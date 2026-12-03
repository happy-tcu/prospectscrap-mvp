import { Sun, Moon, Monitor } from '@/lib/icons';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/hooks/useTheme';

const labels = {
  light: 'Light theme (click for dark)',
  dark: 'Dark theme (click for system)',
  system: 'System theme (click for light)',
} as const;

export const ThemeToggle = () => {
  const { theme, cycleTheme } = useTheme();
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-8 w-8 text-band-foreground hover:bg-white/10 hover:text-band-foreground"
      onClick={cycleTheme}
      aria-label={labels[theme]}
      title={labels[theme]}
    >
      <Icon className="h-4 w-4" />
    </Button>
  );
};

export default ThemeToggle;
