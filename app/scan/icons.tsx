/** Icons only this screen needs, on the grid and stroke of app/components/brand.tsx. */

function Icon({ size = 24, children }: { size?: number; children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flexShrink: 0 }}>
      {children}
    </svg>
  );
}

/** A phone with a closed lock: the photo stays on the device. */
export const DeviceIcon = () => (
  <Icon>
    <path d="M17.5 8.4V5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h2.6" />
    <path d="M14.6 14.6h4.8a.9.9 0 0 1 .9.9v4.1a.9.9 0 0 1-.9.9h-4.8a.9.9 0 0 1-.9-.9v-4.1a.9.9 0 0 1 .9-.9zM15.2 14.6v-1.2a1.8 1.8 0 0 1 3.6 0v1.2" />
  </Icon>
);

/** Not met yet, beside CheckIcon for met. */
export const OpenIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <circle cx="12" cy="12" r="6.5" />
  </Icon>
);
