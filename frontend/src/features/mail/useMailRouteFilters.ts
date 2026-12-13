// SPDX-License-Identifier: Apache-2.0
/** Apply one-time mail view and needs-reply routes to the page filters. */
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { useSearchParams } from "react-router-dom";
import { isMailView } from "./mailViewParams";
import type { MailView } from "./types";

export function useMailRouteFilters({
  setView,
  setSelectedId,
}: {
  setView: Dispatch<SetStateAction<MailView>>;
  setSelectedId: Dispatch<SetStateAction<number | null>>;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [needsReplyOnly, setNeedsReplyOnly] = useState(false);

  useEffect(() => {
    const requestedView = searchParams.get("view");
    const needsReply = searchParams.get("needs_reply") === "1";
    const hasRequestedView = isMailView(requestedView);
    if (!hasRequestedView && !needsReply) return;

    // The URL is external router state. Apply its one-time destination to page filters.
    if (hasRequestedView) setView(requestedView);
    if (needsReply) {
      setView("all");
      setSelectedId(null);
      setNeedsReplyOnly(true);
    }

    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (hasRequestedView) next.delete("view");
        if (needsReply) next.delete("needs_reply");
        return next;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams, setSelectedId, setView]);

  return { needsReplyOnly, setNeedsReplyOnly };
}
