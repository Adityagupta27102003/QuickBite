import { ComponentType, CSSProperties } from 'react';
import { Pizza, Coffee, Soup, IceCreamCone, UtensilsCrossed } from 'lucide-react';

// lucide-react doesn't export a prop type for its icon components in this
// version, and its components' own `propTypes` static field doesn't
// structurally match a hand-written prop shape closely enough to satisfy
// strict mode - `any` avoids fighting the library's internal typing here.
export type IconComponent = ComponentType<any>;

/** A soft gradient circle with a centered icon — used for empty states. */
export function IconBlob({
  icon: Icon,
  size = 72,
  className = '',
}: {
  icon: IconComponent;
  size?: number;
  className?: string;
}) {
  return (
    <div
      className={`flex items-center justify-center rounded-full bg-gradient-to-br from-brand-100 to-brand-200 ${className}`}
      style={{ width: size, height: size }}
    >
      <Icon className="text-brand-500" strokeWidth={1.5} style={{ width: size * 0.45, height: size * 0.45 }} />
    </div>
  );
}

/** Rectangular gradient placeholder for a restaurant/menu-item photo slot with no upload yet. */
export function FoodPlaceholder({
  className = '',
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      className={`flex items-center justify-center bg-gradient-to-br from-brand-50 via-brand-100 to-orange-100 ${className}`}
      style={style}
    >
      <UtensilsCrossed className="h-1/3 w-1/3 text-brand-400" strokeWidth={1.5} />
    </div>
  );
}

/** Larger decorative banner for a restaurant page with no cover photo. */
export function RestaurantHeroPlaceholder({ className = '' }: { className?: string }) {
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-brand-100 via-brand-50 to-orange-50 ${className}`}
    >
      <Pizza className="absolute -left-3 -top-3 h-16 w-16 -rotate-[15deg] text-brand-200" strokeWidth={1} />
      <Soup className="absolute -bottom-3 -right-2 h-16 w-16 rotate-[10deg] text-brand-200" strokeWidth={1} />
      <UtensilsCrossed className="relative h-10 w-10 text-brand-400" strokeWidth={1.5} />
    </div>
  );
}

/** Decorative side panel for the login/register pages. */
export function AuthHeroPanel() {
  return (
    <div className="relative hidden w-1/2 items-center justify-center overflow-hidden bg-gradient-to-br from-brand-500 to-brand-700 sm:flex">
      <Pizza className="absolute left-12 top-20 h-20 w-20 -rotate-[12deg] text-white/20" strokeWidth={1} />
      <Coffee className="absolute right-16 top-32 h-16 w-16 rotate-[8deg] text-white/20" strokeWidth={1} />
      <IceCreamCone className="absolute bottom-28 left-20 h-16 w-16 rotate-[10deg] text-white/20" strokeWidth={1} />
      <Soup className="absolute bottom-16 right-14 h-20 w-20 -rotate-[8deg] text-white/20" strokeWidth={1} />
      <div className="relative z-10 max-w-xs px-8 text-center text-white">
        <UtensilsCrossed className="mx-auto mb-4 h-12 w-12" strokeWidth={1.5} />
        <h2 className="text-2xl font-bold leading-tight">
          Delicious food,
          <br />
          delivered fast.
        </h2>
        <p className="mt-3 text-sm text-white/80">
          Order from your favorite local restaurants in just a few taps.
        </p>
      </div>
    </div>
  );
}
