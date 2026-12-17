// Stroke icons from the redesign mocks (20x20 grid, decorative: always paired with a text label).
import type { ReactNode } from "react";

function Stroke({ size = 20, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

export const DashboardIcon = () => (
  <Stroke>
    <rect x="3" y="3" width="5.5" height="5.5" rx="1.2" />
    <rect x="11.5" y="3" width="5.5" height="5.5" rx="1.2" />
    <rect x="3" y="11.5" width="5.5" height="5.5" rx="1.2" />
    <rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1.2" />
  </Stroke>
);

export const ConferencesIcon = () => (
  <Stroke>
    <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
    <path d="M3 8.5h14M7 2.5v4M13 2.5v4" />
  </Stroke>
);

export const BooksIcon = () => (
  <Stroke>
    <path d="M4.5 16.5v-12A1.5 1.5 0 0 1 6 3h10v12H6a1.5 1.5 0 0 0-1.5 1.5zM4.5 16.5A1.5 1.5 0 0 0 6 18h10" />
  </Stroke>
);

export const SubmissionsIcon = () => (
  <Stroke>
    <path d="M9 5.5h8M9 10h8M9 14.5h8M3 5.5l1.3 1.3 2.3-2.3M3 14.5l1.3 1.3 2.3-2.3M4.3 10h.01" />
  </Stroke>
);

export const AdminIcon = () => (
  <Stroke>
    <path d="M10 2.5 16 5v4.5c0 3.6-2.5 6.6-6 8-3.5-1.4-6-4.4-6-8V5z" />
    <path d="M7.5 10l1.8 1.8 3.4-3.6" />
  </Stroke>
);

export const MenuIcon = () => (
  <Stroke size={22}>
    <path d="M3 6h14M3 10h14M3 14h14" />
  </Stroke>
);

export const CloseIcon = () => (
  <Stroke size={22}>
    <path d="M5 5l10 10M15 5 5 15" />
  </Stroke>
);

export const BackIcon = () => (
  <Stroke size={18}>
    <path d="M12.5 4.5 7 10l5.5 5.5" />
  </Stroke>
);

/** A spinning ring. Pass `label` when it is the only sign that something is loading. */
export function Spinner({ label, size = 18 }: { label?: string; size?: number }) {
  const ring = (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" className="shrink-0 animate-spin">
      <circle cx="9" cy="9" r="7" fill="none" stroke="var(--color-line)" strokeWidth="2.4" />
      <path d="M9 2a7 7 0 0 1 7 7" fill="none" stroke="var(--color-ink)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
  if (!label) return ring;
  return (
    <span role="status" className="inline-flex">
      {ring}
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** The Hello Bitcoin mark: an orange ₿ on a black tile. */
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
      <rect width="36" height="36" rx="9" fill="#000000" />
      <path
        d="M12 9v18M12 9h6.5a4.5 4.5 0 0 1 0 9H12M12 18h7.5a4.5 4.5 0 0 1 0 9H12M14.5 6v3M18 6v3M14.5 27v3M18 27v3"
        fill="none"
        stroke="var(--color-btc)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const ClockIcon = () => (
  <Stroke size={16}>
    <circle cx="10" cy="10" r="7" />
    <path d="M10 6.5V10l2.5 1.5" />
  </Stroke>
);

export const MemoryIcon = () => (
  <Stroke size={16}>
    <rect x="4" y="4" width="12" height="12" rx="2" />
    <path d="M8 1.5V4M12 1.5V4M8 16v2.5M12 16v2.5M1.5 8H4M1.5 12H4M16 8h2.5M16 12h2.5" />
  </Stroke>
);

/** Green tick or red cross in a circle, for verdicts. */
export function VerdictIcon({ ok, size = 18 }: { ok: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" className="shrink-0">
      <circle cx="9" cy="9" r="8" fill={ok ? "var(--color-pass)" : "var(--color-fail)"} />
      {ok ? (
        <path d="M5.4 9.3l2.4 2.4 4.8-5" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M6.2 6.2l5.6 5.6M11.8 6.2l-5.6 5.6" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      )}
    </svg>
  );
}

export const CopyIcon = () => (
  <Stroke size={16}>
    <rect x="7" y="7" width="9.5" height="9.5" rx="1.5" />
    <path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 5v6.5A1.5 1.5 0 0 0 5 13h2" />
  </Stroke>
);

export const LogoutIcon = () => (
  <Stroke>
    <path d="M8 3.5H5A1.5 1.5 0 0 0 3.5 5v10A1.5 1.5 0 0 0 5 16.5h3M12.5 6.5 16 10l-3.5 3.5M16 10H8" />
  </Stroke>
);

export function PlayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="shrink-0">
      <path d="M3.5 2.2v9.6a.6.6 0 0 0 .9.5l7.6-4.8a.6.6 0 0 0 0-1L4.4 1.7a.6.6 0 0 0-.9.5z" fill="currentColor" />
    </svg>
  );
}
