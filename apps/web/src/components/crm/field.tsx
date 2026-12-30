"use client";

import { useId } from "react";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { FieldContext } from "@/components/ui/field-context";
import { cn } from "@/lib/utils";

/**
 * Campo con etiqueta. Enlaza solo el `<label>` con su control (Input, Textarea, SelectField,
 * LineMultiSelect) vía contexto: no hace falta pasar ids. `htmlFor` sigue funcionando si el
 * control ya trae su propio id. `hint` y `error` quedan en aria-describedby; `error` marca aria-invalid.
 */
export function Field({
  label,
  htmlFor,
  children,
  className,
  hint,
  error,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
}) {
  const auto = useId();
  const controlId = htmlFor ?? `${auto}-control`;
  const labelId = `${auto}-label`;
  const hintId = hint ? `${auto}-hint` : undefined;
  const errorId = error ? `${auto}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  return (
    <FieldContext.Provider value={{ controlId, labelId, describedBy, invalid: Boolean(error) }}>
      <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
        <Label htmlFor={controlId} id={labelId} className="text-xs text-muted-foreground">
          {label}
        </Label>
        {children}
        {error && (
          <p id={errorId} role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        {hint && (
          <p id={hintId} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )}
      </div>
    </FieldContext.Provider>
  );
}

export interface Option {
  value: string;
  label: string;
}

/** Select nativo (mejor en celular) con opción vacía opcional. */
export function SelectField({
  id,
  value,
  onChange,
  options,
  placeholder,
  className,
  size,
  disabled,
  "aria-label": ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  placeholder?: string;
  className?: string;
  size?: "sm" | "default";
  disabled?: boolean;
  "aria-label"?: string;
}) {
  return (
    <NativeSelect
      id={id}
      value={value}
      size={size}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      className={cn("w-full", className)}
    >
      {placeholder !== undefined && <NativeSelectOption value="">{placeholder}</NativeSelectOption>}
      {options.map((o) => (
        <NativeSelectOption key={o.value} value={o.value}>
          {o.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

export function toOptions<T extends string>(labels: Record<T, string>, order?: readonly T[]): Option[] {
  const keys = order ?? (Object.keys(labels) as T[]);
  return keys.map((k) => ({ value: k, label: labels[k] }));
}
