import type { HTMLAttributes, ReactNode } from "react";
import type { GraphNodeField } from "./types";

export function GraphNodeFieldContainer({ field, fieldLabel, fieldHelpText, children, ...props }: HTMLAttributes<HTMLElement> & {
  field: GraphNodeField; fieldLabel: string; fieldHelpText?: string | null; children: ReactNode;
}) {
  // A label may wrap one control. A list owns several independently named inputs.
  if (field.type === "string_list") return <div {...props}>{children}</div>;
  return <label {...props}>
    <span>{fieldLabel}{field.required ? " *" : ""}</span>
    {children}
    {fieldHelpText ? <small className="graph-node-field-note">{fieldHelpText}</small> : null}
  </label>;
}
