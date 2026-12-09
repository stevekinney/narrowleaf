function withoutTrailingSlash(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/")
    ? pathname.slice(0, -1)
    : pathname;
}

/** The value for `aria-current`: `page` on the current link, and no attribute on the others. */
export function ariaCurrentFor(current: boolean): "page" | undefined {
  return current ? "page" : undefined;
}

/** The text of the skip link, which names where it lands. */
export function skipLinkTextFor(pathname: string): string {
  const path = withoutTrailingSlash(pathname);
  if (isClarifyPath(path)) return "Skip to your next action";
  switch (path) {
    case "/inbox/done": {
      return "Skip to completed tasks";
    }
    case "/focus": {
      return "Skip to your next actions";
    }
    case "/profile": {
      return "Skip to your profile";
    }
    default: {
      return "Skip to your tasks";
    }
  }
}

/** `/inbox/<id>/clarify`: the id is whatever the URL carries, and the store decides about it. */
function isClarifyPath(path: string): boolean {
  return /^\/inbox\/[^/]+\/clarify$/.test(path);
}

/** The Inbox link is current on the Inbox, on its Done filter and on Clarify, which starts there. */
export function isInboxCurrent(pathname: string): boolean {
  const path = withoutTrailingSlash(pathname);
  return path === "/inbox" || path === "/inbox/done" || isClarifyPath(path);
}

export function isFocusCurrent(pathname: string): boolean {
  return withoutTrailingSlash(pathname) === "/focus";
}

export function isProfileCurrent(pathname: string): boolean {
  return withoutTrailingSlash(pathname) === "/profile";
}
