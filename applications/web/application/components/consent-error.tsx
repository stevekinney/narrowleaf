import { AuthenticationPage } from "./authentication-page.tsx";

type ConsentErrorProperties = { heading: string; message: string };

/** The consent screen's error view: the message sits in the one `alert` region and the heading takes focus. */
export function ConsentError({ heading, message }: ConsentErrorProperties) {
  return (
    <AuthenticationPage>
      <title>{`${heading} · Narrowleaf`}</title>
      <h1 className="text-2xl leading-tight font-semibold">{heading}</h1>
      <p
        role="alert"
        className="text-base leading-normal text-muted-foreground"
      >
        {message}
      </p>
    </AuthenticationPage>
  );
}
