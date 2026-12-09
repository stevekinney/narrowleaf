// The consent screen's copy lives apart from consent.ts, which imports the OAuth provider and so
// runs only in the Worker. The screen's component also runs in the browser and needs these.
export const scopeRequiredMessage = "Select at least one permission.";
export const scopeWidenedMessage =
  "Choose only the permissions this app asked for.";
export const staleConsentMessage =
  "This connection request is no longer active. Start again in your client.";
export const invalidRequestMessage =
  "This connection request isn’t valid. Start again in your client.";
export const connectFailedMessage =
  "Couldn’t connect. Start again in your client.";
