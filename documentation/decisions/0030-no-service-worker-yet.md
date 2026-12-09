# 0030. The MVP has no service worker; offline is a banner

- Date: 2026-12-08
- Status: Accepted

## Choice

- No service worker and no web app manifest. The app can't be installed and doesn't load offline. A cold load with no connection shows the browser's own error page.
- With JavaScript running, the signed-in pages listen for `offline` and `online`. While offline they show the mocked offline banner and disable Capture.
- A save that fails because the network dropped keeps the typed text or the row, and offers "Try again" ([0016](0016-error-contract-and-request-ids.md)).
- The mocked offline error page is not built.

## Why

A service worker brings caching, update and invalidation rules that a steel thread doesn't need. The banner covers the case that happens most, a connection dropping mid-use.

## Costs

The app needs a connection to open. It can't be installed to the home screen.

## Where it applies

The signed-in layout, the capture and completion forms, and the error pages.

## Reopen when

People need to capture while offline, or want the app installed.
