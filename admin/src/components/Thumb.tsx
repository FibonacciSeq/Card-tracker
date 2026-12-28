/** A card picture, or an empty card of the same size. The name is always written beside it. */
export function Thumb({ src, width }: { src?: string | null; width: number }) {
  const size = { width, height: Math.round(width * 1.395) };
  return src ? (
    <img className="thumb" src={src} alt="" {...size} style={size} loading="lazy" />
  ) : (
    <span className="thumb" aria-hidden="true" style={size} />
  );
}
