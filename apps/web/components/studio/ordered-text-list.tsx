"use client";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { orderedTextError, type OrderedTextRules } from "@/lib/studio-ordered-text";

export function OrderedTextList({ value, rules, onChange, disabled, externalError, inputClassName = "studio-prompt-textarea" }: {
  value: unknown; rules: OrderedTextRules; onChange: (value: string[] | undefined) => void;
  disabled?: boolean; externalError?: string | null; inputClassName?: string;
}) {
  const id = useId();
  const rows = Array.isArray(value) ? value.map((item) => typeof item === "string" ? item : "") : [];
  const error = orderedTextError(value, rules) ?? externalError;
  function move(index: number, direction: number) {
    const next = [...rows];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    onChange(next);
  }
  return (
    <fieldset className="nodrag nopan w-full min-w-0 space-y-2 text-sm" disabled={disabled} aria-describedby={error ? `${id}-error` : undefined}>
      <legend>{rules.label} (optional)</legend>
      {rows.length ? <>
        <p>{descriptionHelp(rules)}</p>
        <ol className="space-y-2">
          {rows.map((text, index) => {
            const label = descriptionLabel(rules, index);
            return <li key={index} className="min-w-0 space-y-1">
              <label htmlFor={`${id}-${index}`}>{label}</label>
              <textarea id={`${id}-${index}`} className={inputClassName} value={text} maxLength={rules.maxChars} rows={1} style={{ minHeight: 36, height: "auto" }}
                onChange={(event) => onChange(rows.map((row, position) => position === index ? event.target.value : row))} />
              <div className="flex flex-wrap gap-2">
                <Button appearance="admin" variant="ghost" size="inline" disabled={disabled || index === 0} aria-label={`Move ${label} up`} onClick={() => move(index, -1)}>Move up</Button>
                <Button appearance="admin" variant="ghost" size="inline" disabled={disabled || index === rows.length - 1} aria-label={`Move ${label} down`} onClick={() => move(index, 1)}>Move down</Button>
                <Button appearance="admin" variant="ghost" size="inline" disabled={disabled} aria-label={`Remove ${label}`} onClick={() => onChange(rows.filter((_, position) => position !== index))}>Remove</Button>
              </div>
            </li>;
          })}
        </ol>
        <Button appearance="admin" variant="subtle" size="compact" disabled={disabled || rows.length >= rules.max} onClick={() => onChange([...rows, ""])}>Add description</Button>
        <Button appearance="admin" variant="ghost" size="compact" disabled={disabled} onClick={() => onChange(undefined)}>Remove descriptions</Button>
      </> : <Button appearance="admin" variant="subtle" size="compact" disabled={disabled} onClick={() => onChange(Array.from({ length: rules.min }, () => ""))}>Add descriptions</Button>}
      {error ? <p id={`${id}-error`} role="alert">{error}</p> : null}
    </fieldset>
  );
}

function descriptionLabel(rules: OrderedTextRules, index: number) {
  return rules.itemLabels[index] ?? (rules.itemLabels[0] === "Background" ? `Layer ${index}` : `Object ${index + 1}`);
}

function descriptionHelp(rules: OrderedTextRules) {
  return rules.itemLabels[0] === "Background" ? "Background first, then objects." : "Name one object per description. Cutouts follow this order.";
}
