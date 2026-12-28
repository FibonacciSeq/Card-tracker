import { createContext, useContext } from "react";

export type Picture = { name: string; small: string; large: string };

export type PictureZoom = {
  /** Fills the screen with the picture until the next click. */
  open: (picture: Picture) => void;
  /** Shows the picture beside a small one while the mouse rests on it. */
  peek: (picture: Picture, beside: Element) => void;
  endPeek: () => void;
};

export const PictureZoomContext = createContext<PictureZoom | null>(null);

export function usePictureZoom(): PictureZoom {
  const context = useContext(PictureZoomContext);
  if (!context) throw new Error("usePictureZoom must be used inside PictureZoomProvider");
  return context;
}
