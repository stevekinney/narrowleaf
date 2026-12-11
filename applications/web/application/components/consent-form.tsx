import { Button } from "@narrowleaf/components/button";
import { mcpScopeLabels, type McpScope } from "@narrowleaf/domain/mcp-scopes";
import { useEffect, useRef } from "react";
import { Form, useNavigation } from "react-router";
import { AuthenticationPage } from "./authentication-page.tsx";

type ConsentFormProperties = {
  clientName: string;
  reference: string;
  /** The scopes the client asked for, in page order. */
  requested: McpScope[];
  /** Which boxes start checked: all of them, or what the person submitted last. */
  selected: McpScope[];
  /** The group's validation message, when the last submission was refused. */
  error: string | null;
  /** A temporary failure sentence, kept on the screen with the person's selection. */
  failure: string | null;
};

const errorId = "permissions-error";

function useFocusFirstBoxOnError(error: string | null) {
  const group = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (error === null) return;
    group.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [error]);
  return group;
}

function PermissionBox({
  scope,
  checked,
  invalid,
}: {
  scope: McpScope;
  checked: boolean;
  invalid: boolean;
}) {
  const id = `scope-${scope.replace(":", "-")}`;
  return (
    <label
      htmlFor={id}
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border px-3 py-2"
    >
      <input
        id={id}
        type="checkbox"
        name="scope"
        value={scope}
        defaultChecked={checked}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid ? errorId : undefined}
        className="size-5 flex-none accent-primary"
      />
      <span>{mcpScopeLabels[scope]}</span>
    </label>
  );
}

/** Allow and Deny stay available with nothing selected, so the refusal can be announced on submit. */
export function ConsentForm({
  clientName,
  reference,
  requested,
  selected,
  error,
  failure,
}: ConsentFormProperties) {
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const decision = navigation.formData?.get("decision");
  const group = useFocusFirstBoxOnError(error);
  return (
    <AuthenticationPage>
      <title>{`Connect ${clientName} · Narrowleaf`}</title>
      <h1 className="text-2xl leading-tight font-semibold break-words">
        Connect <span dir="auto">{clientName}</span>
      </h1>
      <Form method="post" action="/authorize" className="flex flex-col gap-5">
        <input type="hidden" name="reference" value={reference} />
        {/* Only so a temporarily failed submission can show this screen again. */}
        <input type="hidden" name="clientName" value={clientName} />
        {requested.map((scope) => (
          <input key={scope} type="hidden" name="requested" value={scope} />
        ))}
        <fieldset
          ref={group}
          aria-describedby={error === null ? undefined : errorId}
          className="flex flex-col gap-2"
        >
          <legend className="mb-2 text-sm font-medium text-muted-foreground">
            Permissions
          </legend>
          {requested.map((scope) => (
            <PermissionBox
              key={`${scope}-${selected.includes(scope) ? "on" : "off"}`}
              scope={scope}
              checked={selected.includes(scope)}
              invalid={error !== null}
            />
          ))}
          <p
            id={errorId}
            role={error === null ? undefined : "alert"}
            className="min-h-5 text-sm text-destructive"
          >
            {error}
          </p>
        </fieldset>
        {failure === null ? null : (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        )}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            type="submit"
            name="decision"
            value="deny"
            variant="outline"
            disabled={submitting}
          >
            Deny
          </Button>
          <Button
            type="submit"
            name="decision"
            value="allow"
            disabled={submitting}
          >
            {submitting && decision === "allow" ? "Connecting…" : "Allow"}
          </Button>
        </div>
      </Form>
    </AuthenticationPage>
  );
}
