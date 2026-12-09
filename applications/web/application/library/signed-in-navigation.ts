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
  switch (withoutTrailingSlash(pathname)) {
    case "/inbox/done": {
      return "Skip to completed tasks";
    }
    case "/profile": {
      return "Skip to your profile";
    }
    default: {
      return "Skip to your tasks";
    }
  }
}

/** The Inbox link is current on the Inbox and on its Done filter. */
export function isInboxCurrent(pathname: string): boolean {
  const path = withoutTrailingSlash(pathname);
  return path === "/inbox" || path === "/inbox/done";
}

export function isProfileCurrent(pathname: string): boolean {
  return withoutTrailingSlash(pathname) === "/profile";
}
