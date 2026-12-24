/** The official Fuse logo. Its geometry and colors are locked. The visible name next to it is the label. */
export function FuseLogo({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true" className="shrink-0">
      <polygon points="17,42 47,12 47,34 17,64" fill="#1D4ED8" />
      <polygon points="35,54 65,24 65,46 35,76" fill="#2563EB" />
      <polygon points="53,66 83,36 83,58 53,88" fill="#60A5FA" />
    </svg>
  );
}
