/** The wordmark and the icon set: one stroke weight, round caps, drawn for ARU. */

export function Wordmark({ height = 24 }: { height?: number }) {
  return (
    <svg viewBox="0 0 80 32" height={height} width={(height * 80) / 32} fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="14" cy="16.5" r="10" />
      <path d="M24 6.5v20" />
      <path d="M37 6.5v20M37 16c0-6 4-9.6 10-9.4" />
      <path d="M55.5 6.5v10.5a10 10 0 0 0 20 0V6.5M75.5 17v9.5" />
    </svg>
  );
}

type IconProps = { size?: number };

function Icon({ size = 24, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flexShrink: 0 }}>
      {children}
    </svg>
  );
}

export const HomeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 10.6 12 4l8 6.6V19a1 1 0 0 1-1 1h-4.6v-5.4H9.6V20H5a1 1 0 0 1-1-1z" />
  </Icon>
);
/** A smear of cream: the type tab. */
export const TypeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 15.4C4 9.6 9.4 4.6 15 4.6c3.2 0 5 1.8 5 4 0 2.8-3 3.4-3 6 0 1.6 1 1.8 1 3 0 1-.9 1.8-2.4 1.8H9C6 19.4 4 17.9 4 15.4z" />
    <path d="M8.4 14.2c.6-2.6 2.8-4.7 5.4-5.2" />
  </Icon>
);
export const CameraIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 8.4V6a2 2 0 0 1 2-2h2.4M15.6 4H18a2 2 0 0 1 2 2v2.4M20 15.6V18a2 2 0 0 1-2 2h-2.4M8.4 20H6a2 2 0 0 1-2-2v-2.4" />
    <circle cx="12" cy="12" r="3.6" />
  </Icon>
);
export const LogIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 18.5 9 12l3.8 3.6L20 6.5" />
    <circle cx="20" cy="6.5" r=".6" fill="currentColor" />
    <path d="M4 21h16" />
  </Icon>
);
/** A pump bottle: the products tab. */
export const BottleIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 10.5h8a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 19v-7A1.5 1.5 0 0 1 8 10.5zM12 10.5V4M8.5 4H14a2 2 0 0 1 2 2" />
  </Icon>
);
export const CheckIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="m5 12.6 4.6 4.6L19.4 7" />
  </Icon>
);
export const ArrowIcon = (p: IconProps) => (
  <span className="aru-dir-arrow" aria-hidden style={{ display: "inline-flex" }}>
    <Icon {...p}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Icon>
  </span>
);
export const CloseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);
export const ShareIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 15V4M8 7.5 12 3.6l4 3.9M6 11.5H5v8.5h14v-8.5h-1" />
  </Icon>
);
export const SunIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
  </Icon>
);
export const MoonIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M19.5 14.2A8 8 0 1 1 9.8 4.5a6.5 6.5 0 0 0 9.7 9.7z" />
  </Icon>
);
