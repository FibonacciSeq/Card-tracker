import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLocale } from "../state/localeContext";
import { PictureZoomContext, type Picture, type PictureZoom } from "../state/pictureZoomContext";

/** Long enough that moving the mouse across a list does not flash pictures. */
const PEEK_AFTER_MS = 200;
const PEEK_WIDTH = 320;
const RATIO = 88 / 63;
const GAP = 14;

/** Beside the small picture, on the side with more room, and always inside the window. */
function placeBeside(box: DOMRect): CSSProperties {
  const { clientWidth, clientHeight } = document.documentElement;
  const right = clientWidth - box.right;
  const room = Math.max(right, box.left) - 2 * GAP;
  const width = Math.min(PEEK_WIDTH, room, (clientHeight - 2 * GAP) / RATIO);
  const height = width * RATIO;
  const middle = box.top + box.height / 2 - height / 2;
  return {
    width,
    height,
    left: right >= box.left ? box.right + GAP : box.left - GAP - width,
    top: Math.min(Math.max(middle, GAP), clientHeight - GAP - height),
  };
}

/** The small picture is already loaded, so it stands in until the large one arrives. */
function LargePicture({ picture, alt }: { picture: Picture; alt: string }) {
  return <img src={picture.large} alt={alt} style={{ backgroundImage: `url(${JSON.stringify(picture.small)})` }} />;
}

/** One large card picture for all pages, as in the customer app. */
export function PictureZoomProvider({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const [opened, setOpened] = useState<Picture | null>(null);
  const [peeked, setPeeked] = useState<{ picture: Picture; style: CSSProperties } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dialog = useRef<HTMLDialogElement>(null);

  const zoom = useMemo<PictureZoom>(() => {
    const endPeek = () => {
      clearTimeout(timer.current);
      setPeeked(null);
    };
    return {
      endPeek,
      peek: (picture, beside) => {
        clearTimeout(timer.current);
        timer.current = setTimeout(
          () => setPeeked({ picture, style: placeBeside(beside.getBoundingClientRect()) }),
          PEEK_AFTER_MS,
        );
      },
      open: (picture) => {
        endPeek();
        setOpened(picture);
      },
    };
  }, []);

  useEffect(() => {
    if (opened) dialog.current?.showModal();
  }, [opened]);

  // The small picture moves away under the mouse when the page scrolls.
  useEffect(() => {
    window.addEventListener("scroll", zoom.endPeek, { capture: true, passive: true });
    return () => {
      window.removeEventListener("scroll", zoom.endPeek, { capture: true });
      clearTimeout(timer.current);
    };
  }, [zoom]);

  return (
    <PictureZoomContext.Provider value={zoom}>
      {children}
      {peeked ? (
        <div className="peek" style={peeked.style} aria-hidden="true" data-testid="picture-peek">
          <LargePicture picture={peeked.picture} alt="" />
        </div>
      ) : null}
      {opened ? (
        <dialog
          ref={dialog}
          className="zoom"
          aria-label={opened.name}
          onClick={(event) => event.currentTarget.close()}
          onClose={() => setOpened(null)}
          data-testid="picture-zoom"
        >
          <LargePicture picture={opened} alt={opened.name} />
          <button type="button" className="btn">
            {t("Close")}
          </button>
        </dialog>
      ) : null}
    </PictureZoomContext.Provider>
  );
}
