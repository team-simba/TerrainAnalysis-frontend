import logoUrl from "../assets/logo-hamenateach.webp";

/**
 * "חדר ניתוח" logo: the glass sphere with the surgeon drawing a scalpel across the globe's contour lines – the
 * user's own artwork, cut out as a round transparent image (src/assets, bundled – offline).
 */
export function LogoMark({ size = 56, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src={logoUrl}
      width={size}
      height={size}
      className={`select-none rounded-full ${className}`}
      alt="חדר ניתוח"
      role="img"
      aria-label="חדר ניתוח"
      draggable={false}
    />
  );
}
