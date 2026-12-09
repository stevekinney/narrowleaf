# 0035. Keep Clarify drafts on temporary failures and structure MCP tool errors

- Date: 2026-12-09
- Status: Accepted

This supersedes [0016](0016-error-contract-and-request-ids.md) and carries forward its statuses, logging and request identity rules with the additions below.

## Choice

When a Clarify save hits a temporary 503 or the 429 write limit, the route re-renders the same form with its submitted wording and a retry action for both a document form and a JavaScript submission. Preserve the response status, request identifier and any `Retry-After`. Unexpected failures continue through the existing error page.

MCP tool failures are structured results with `isError: true`, a human-readable text item and `structuredContent` carrying `error`, `status` and `requestId`. Use `insufficient_scope` (403), `validation_failed` (422, with `fieldErrors`), `rate_limited` (429, with `retryAfterSeconds`), `unavailable` (503) and `unexpected` (500). An invalid or revoked bearer is HTTP 401 before dispatch. If revocation wins during dispatch, return the equivalent typed tool failure `invalid_token` (401) without performing the operation.

## Why

The capture remains useful only if a temporary failure leaves the authored wording recoverable. A structured tool failure lets MCP callers distinguish scope, input and temporary availability failures.

## Costs

The Clarify action handles its recoverable errors locally and the MCP handler tests the client-facing error mapping separately from provider transport responses.

## Where it applies

Clarify, the OAuth-protected MCP handler and the existing shared response and request ID conventions. The workshop implementation is tracked in NL-40 and NL-58.

## Reopen when

Another document action needs an exception to the error boundary or an MCP result needs a meaning the shared statuses do not express.
