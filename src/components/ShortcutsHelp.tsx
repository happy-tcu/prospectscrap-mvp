import { useEffect, useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useTheme } from '@/hooks/useTheme';

const isEditableTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
};

const shortcuts: Array<{ keys: string; description: string }> = [
  { keys: '?', description: 'Show this help panel' },
  { keys: 't', description: 'Cycle theme (light → dark → system)' },
  { keys: 'Esc', description: 'Close open sheets and modals' },
];

export const ShortcutsHelp = () => {
  const [open, setOpen] = useState(false);
  const { cycleTheme } = useTheme();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === '?') {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        cycleTheme();
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cycleTheme]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>Keyboard shortcuts</SheetTitle>
          <SheetDescription>
            Shortcuts are disabled while typing in a text field.
          </SheetDescription>
        </SheetHeader>
        <div className="mt-6">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-2 pr-4 font-medium">Key</th>
                <th className="py-2 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {shortcuts.map((s) => (
                <tr key={s.keys} className="border-t">
                  <td className="py-2 pr-4">
                    <kbd className="inline-flex items-center rounded border bg-muted px-2 py-0.5 font-mono text-xs">
                      {s.keys}
                    </kbd>
                  </td>
                  <td className="py-2">{s.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default ShortcutsHelp;
