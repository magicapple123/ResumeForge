// SPDX-License-Identifier: Apache-2.0
/** Shared AI card heading: brand icon + title, matching desktop card headers. */
import type { ReactNode } from "react";

export default function AiCardHeading({
  id,
  icon,
  title,
}: {
  id: string;
  icon: ReactNode;
  title: ReactNode;
}) {
  return (
    <span className="browser-ai-card-heading">
      <span className="browser-ai-card-icon" aria-hidden="true">
        {icon}
      </span>
      <h2 id={id} className="browser-ai-card-title">
        {title}
      </h2>
    </span>
  );
}
