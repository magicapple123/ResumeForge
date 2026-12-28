// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from "react";

export default function PageHeader({
  title,
  description,
  extra,
}: {
  title: string;
  description?: string;
  extra?: ReactNode;
}) {
  return (
    <header className="bp-page-head">
      <div className="bp-page-head-text">
        <h1 className="bp-page-title">{title}</h1>
        {description ? <p className="bp-page-desc">{description}</p> : null}
      </div>
      {extra ? <div className="bp-page-actions">{extra}</div> : null}
    </header>
  );
}
