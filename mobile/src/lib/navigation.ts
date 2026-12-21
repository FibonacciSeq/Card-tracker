type BackCapableRouter = {
  canGoBack: () => boolean;
  back: () => void;
  replace: (href: "/") => void;
};

/**
 * Navigate back when there is a previous route, otherwise fall back to the
 * home screen. Calling `router.back()` as the first route in a stack throws
 * "The action 'GO_BACK' was not handled by any navigator".
 */
export function goBackOrHome(router: BackCapableRouter): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/");
  }
}
