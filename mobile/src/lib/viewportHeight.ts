/** Keep the web app shell matched to the browser's own visible bottom edge.
 *
 * Browsers (Edge, Safari, Chrome on mobile) resize the visual viewport as their
 * toolbars, zoom, scrollbars, and display scaling change. react-native-web sizes
 * the navigation tree from visualViewport, so feeding that same measurement
 * back to `--app-height` keeps the footer flush with the viewport instead of
 * clipping its last couple of pixels.
 */
export function viewportHeightPx(): number | null {
  if (typeof window === "undefined") return null;
  const visual = window.visualViewport;
  const height = visual
    ? Math.floor(visual.height * visual.scale)
    : document.documentElement.clientHeight;
  return Number.isFinite(height) && height > 0 ? height : null;
}

export function syncViewportHeight(): () => void {
  if (typeof window === "undefined") return () => {};

  const apply = () => {
    const height = viewportHeightPx();
    if (height !== null) {
      document.documentElement.style.setProperty("--app-height", `${height}px`);
    }
  };

  apply();
  window.addEventListener("resize", apply);
  window.visualViewport?.addEventListener("resize", apply);

  return () => {
    window.removeEventListener("resize", apply);
    window.visualViewport?.removeEventListener("resize", apply);
  };
}
