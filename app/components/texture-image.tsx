import type { TextureKey } from "@/lib/texture-type";

/** The block colour behind a type. The images are rendered on the same colour, so they
 *  can run off the edge of a block without a seam (scripts/textures/render.py). */
export const texBg = (key: TextureKey) => `var(--tex-${key})`;

/** Decorative by default: the type's name is always written next to it. */
export function TextureImage({ k, small, alt = "", style, className, eager }: { k: TextureKey; small?: boolean; alt?: string; style?: React.CSSProperties; className?: string; eager?: boolean }) {
  const px = small ? 320 : 1080;
  return (
    // next/image would route these through an optimizer for no gain: they are already sized webp.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={small ? `/textures/s/${k}.webp` : `/textures/${k}.webp`}
      width={px}
      height={px}
      alt={alt}
      decoding="async"
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      className={className}
      style={{ display: "block", width: "100%", height: "auto", ...style }}
    />
  );
}
