import { useEffect, type MouseEvent, type PointerEvent } from "react";
import { useLocale } from "../state/localeContext";
import { usePictureZoom } from "../state/pictureZoomContext";

/**
 * A card picture that can be enlarged, or an empty card of the same size. The
 * name is always written beside it.
 */
export function Thumb({
  name,
  src,
  large,
  width,
  inButton = false,
}: {
  name: string;
  src?: string | null;
  /** The picture to enlarge, when it is not the shown one. */
  large?: string | null;
  width: number;
  /**
   * True when the picture is part of a list button. A click on the picture
   * still enlarges it; from the keyboard that works on the item it opens.
   */
  inButton?: boolean;
}) {
  const { t } = useLocale();
  const { open, peek, endPeek } = usePictureZoom();
  const size = { width, height: Math.round(width * 1.395) };

  // A picture that leaves the page never hears that the mouse left it.
  useEffect(() => endPeek, [endPeek]);

  if (!src) return <span className="thumb" aria-hidden="true" style={size} />;
  const picture = { name, small: src, large: large ?? src };
  const shared = {
    className: "thumb thumb--zoom",
    style: size,
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === "mouse") peek(picture, event.currentTarget);
    },
    onPointerLeave: endPeek,
    onClick: (event: MouseEvent) => {
      event.stopPropagation();
      open(picture);
    },
  };
  const image = <img src={src} alt="" loading="lazy" />;
  return inButton ? (
    <span {...shared}>{image}</span>
  ) : (
    <button type="button" {...shared} aria-label={t("Enlarge the picture of {name}", { name })}>
      {image}
    </button>
  );
}
