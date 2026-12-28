// SPDX-License-Identifier: Apache-2.0
/** Shared form field shell for AI cards: label, control and helper text. */
import type { ReactNode } from "react";

export default function AiField({
  label,
  htmlFor,
  help,
  children,
}: {
  label: string;
  htmlFor?: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div className="browser-ai-field">
      <label className="browser-ai-field-label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {help ? <span className="browser-ai-field-help">{help}</span> : null}
    </div>
  );
}
