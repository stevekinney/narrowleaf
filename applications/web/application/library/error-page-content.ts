export type ErrorStatus = 403 | 404 | 429 | 500 | 503;

type ErrorPageContent = {
  heading: string;
  body: string;
  actionLabel: string;
  /** `null` reloads the current URL. */
  actionPath: string | null;
  showReference: boolean;
};

export const errorPageContent: Record<ErrorStatus, ErrorPageContent> = {
  500: {
    heading: "Something went wrong on our side",
    body: "Your tasks are safe. This page couldn't load, so try again in a moment.",
    actionLabel: "Try again",
    actionPath: null,
    showReference: true,
  },
  404: {
    heading: "We couldn't find that",
    body: "The page or task may have been completed, or the link is wrong. Tasks only ever show up for the person who captured them.",
    actionLabel: "Go to your Inbox",
    actionPath: "/inbox",
    showReference: false,
  },
  503: {
    heading: "Narrowleaf is unavailable",
    body: "We're not taking requests right now. Nothing you've captured is lost. Check back shortly.",
    actionLabel: "Try again",
    actionPath: null,
    showReference: true,
  },
  403: {
    heading: "That request didn't come from Narrowleaf",
    body: "For your safety we only accept changes made from this site. Go back to your Inbox and try again from there.",
    actionLabel: "Go to your Inbox",
    actionPath: "/inbox",
    showReference: false,
  },
  429: {
    heading: "Slow down a little",
    body: "That's a lot of requests in a short time. Wait a minute, then try again.",
    actionLabel: "Try again",
    actionPath: null,
    showReference: false,
  },
};
