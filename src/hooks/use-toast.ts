// Shim: forwards the legacy shadcn `useToast` API to Sonner.
// Lets existing call sites keep working after we dropped the radix Toaster.
import { toast as sonnerToast } from 'sonner';

type ToastInput = {
  title?: React.ReactNode;
  description?: React.ReactNode;
  variant?: 'default' | 'destructive';
};

const toText = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  // React node → fall back to empty; callers overwhelmingly pass strings.
  return '';
};

export const toast = ({ title, description, variant }: ToastInput) => {
  const t = toText(title);
  const d = toText(description);
  const msg = t || d || '';
  const opts = t && d ? { description: d } : undefined;
  if (variant === 'destructive') {
    sonnerToast.error(msg, opts);
  } else {
    sonnerToast(msg, opts);
  }
  return { id: '', dismiss: () => {}, update: () => {} };
};

export const useToast = () => ({
  toast,
  dismiss: () => {},
  toasts: [] as unknown[],
});
