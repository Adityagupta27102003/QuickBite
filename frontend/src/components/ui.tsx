import {
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  useId,
} from 'react';
import { Loader2 } from 'lucide-react';
import { IconBlob, FoodPlaceholder, IconComponent } from './illustrations';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2';

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}) {
  const base = `inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-all disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98] ${FOCUS_RING}`;
  const sizes: Record<string, string> = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2.5 text-sm',
    lg: 'px-6 py-3 text-base',
  };
  const variants: Record<string, string> = {
    primary: 'bg-brand-600 text-white shadow-sm hover:bg-brand-700 hover:shadow-md',
    secondary: 'bg-ink-100 text-ink-800 hover:bg-ink-200',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    ghost: 'bg-transparent text-ink-600 hover:bg-ink-100',
    outline: 'border border-ink-300 bg-white text-ink-800 hover:border-ink-400 hover:bg-ink-50',
  };
  return (
    <button
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 transition-colors focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10 ${className}`}
      {...props}
    />
  );
}

export function Textarea({ className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`w-full rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 transition-colors focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10 ${className}`}
      {...props}
    />
  );
}

export function Select({ className = '', children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`w-full rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-sm text-ink-900 transition-colors focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10 ${className}`}
      {...props}
    >
      {children}
    </select>
  );
}

export function Card({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`rounded-2xl bg-white shadow-card ${className}`} {...props}>
      {children}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-ink-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-400">{hint}</span>}
    </label>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return <Loader2 className={`h-6 w-6 animate-spin text-brand-600 ${className}`} />;
}

/** Centered spinner for whole-page loading states. */
export function PageLoader() {
  return (
    <div className="flex justify-center py-24">
      <Spinner className="h-8 w-8" />
    </div>
  );
}

export function EmptyState({
  title,
  subtitle,
  icon,
  action,
}: {
  title: string;
  subtitle?: string;
  icon?: IconComponent;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-ink-200 bg-white/60 py-20 text-center">
      {icon && <IconBlob icon={icon} size={80} />}
      <div>
        <p className="text-base font-bold text-ink-800">{title}</p>
        {subtitle && <p className="mt-1 text-sm text-ink-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
      {message}
    </div>
  );
}

/** Small pill used for cuisine tags, meta info, counts. */
export function Chip({
  children,
  active = false,
  className = '',
  ...props
}: HTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition-all ${FOCUS_RING} ${
        active
          ? 'bg-ink-900 text-white shadow-sm'
          : 'border border-ink-200 bg-white text-ink-600 hover:border-ink-300 hover:bg-ink-50'
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/**
 * Footer for a paginated list: how much is loaded out of the server's total,
 * plus the control to pull the next page. Every list endpoint paginates, so
 * without this the UI silently stops at the first page.
 */
export function LoadMore({
  loaded,
  total,
  loading = false,
  onClick,
  label = 'Load more',
}: {
  loaded: number;
  total: number;
  loading?: boolean;
  onClick: () => void;
  label?: string;
}) {
  if (total === 0) return null;
  return (
    <div className="flex flex-col items-center gap-2 pt-2">
      <p className="text-sm text-ink-400">
        Showing {loaded} of {total}
      </p>
      {loaded < total && (
        <Button variant="outline" size="sm" loading={loading} onClick={onClick}>
          {label}
        </Button>
      )}
    </div>
  );
}

/** Section heading with optional trailing content (e.g. a "view all" link). */
export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 className="text-xl font-bold text-ink-900">{title}</h2>
        {subtitle && <p className="mt-0.5 text-sm text-ink-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function ImageUpload({
  imageUrl,
  onUpload,
  uploading = false,
  size = 56,
}: {
  imageUrl?: string;
  onUpload: (file: File) => void;
  uploading?: boolean;
  size?: number;
}) {
  const inputId = useId();
  return (
    <div className="flex items-center gap-3">
      {imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          style={{ width: size, height: size }}
          className="rounded-xl object-cover ring-1 ring-ink-200"
        />
      ) : (
        <FoodPlaceholder className="rounded-xl" style={{ width: size, height: size }} />
      )}
      <label
        htmlFor={inputId}
        className="cursor-pointer text-sm font-semibold text-brand-600 transition-colors hover:text-brand-700"
      >
        {uploading ? 'Uploading…' : imageUrl ? 'Change photo' : 'Add photo'}
      </label>
      <input
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        disabled={uploading}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUpload(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}
