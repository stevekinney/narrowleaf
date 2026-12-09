import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@narrowleaf/components/dropdown-menu";
import ChevronDown from "lucide-react/icons/chevron-down";
import LogOut from "lucide-react/icons/log-out";
import User from "lucide-react/icons/user";
import { Form, Link, useLocation } from "react-router";
import {
  browserStorage,
  clearAllCaptureDrafts,
  stopWritingCaptureDrafts,
} from "../library/capture-drafts.ts";
import {
  ariaCurrentFor,
  isProfileCurrent,
} from "../library/signed-in-navigation.ts";

const signOutFormId = "sign-out-form";

function firstGrapheme(text: string): string {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  for (const { segment } of segmenter.segment(text)) {
    return segment.toLocaleUpperCase();
  }
  return "";
}

/**
 * Runs before the browser posts the form: signing out takes the drafts off this device. A session
 * that ended on its own doesn't, because the banner promises the drafts are kept.
 */
function clearDrafts(): void {
  // First, so a capture that fails while the sign-out request is in flight can't write one back.
  stopWritingCaptureDrafts();
  const storage = browserStorage();
  if (storage !== null) clearAllCaptureDrafts(storage);
}

/**
 * Profile and Sign out. It needs JavaScript: without it the trigger is there and does nothing.
 * Sign out is a submit button for a native form post (`useSubmit` has no `reloadDocument`), so the
 * browser sends `Origin`, the page state resets and the redirect is an ordinary one.
 */
export function AccountMenu({ displayName }: { displayName: string }) {
  const { pathname } = useLocation();
  return (
    <>
      <Form
        id={signOutFormId}
        method="post"
        action="/sign-out"
        reloadDocument
        onSubmit={clearDrafts}
        className="hidden"
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Account menu for ${displayName}`}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full text-sm font-medium md:rounded-lg md:pr-2.5 md:pl-1.5"
        >
          {/* The initial is generated content, so it isn't visible text that the label must repeat. */}
          <span
            aria-hidden="true"
            data-initial={firstGrapheme(displayName)}
            className="flex size-[34px] items-center justify-center rounded-full bg-secondary font-semibold text-secondary-foreground before:content-[attr(data-initial)] md:size-8"
          />

          <span className="hidden max-w-40 truncate md:inline">
            {displayName}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="hidden size-4 text-muted-foreground md:block"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={8}
          className="w-60 md:w-58"
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel className="truncate">
              {"Signed in as "}
              <span className="font-semibold text-popover-foreground">
                {displayName}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuItem
              render={
                <Link
                  to="/profile"
                  aria-current={ariaCurrentFor(isProfileCurrent(pathname))}
                />
              }
            >
              <User aria-hidden="true" />
              Profile
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              nativeButton
              render={<button type="submit" form={signOutFormId} />}
            >
              <LogOut aria-hidden="true" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
