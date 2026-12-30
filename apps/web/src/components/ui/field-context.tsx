"use client"

import * as React from "react"

/**
 * Contexto que `Field` (components/crm/field.tsx) provee a su control para enlazar
 * `<label>` ↔ control sin que quien llama pase ids. Input, Textarea y NativeSelect lo leen.
 */
export interface FieldControlContext {
  /** id del control (el `htmlFor` del label). */
  controlId: string
  /** id del `<label>`, para controles compuestos (role="group") vía aria-labelledby. */
  labelId: string
  /** ids de pista/error para aria-describedby (puede ir vacío). */
  describedBy?: string
  invalid: boolean
}

export const FieldContext = React.createContext<FieldControlContext | null>(null)

export function useFieldContext() {
  return React.useContext(FieldContext)
}

type ControlA11yProps = {
  id?: string
  "aria-describedby"?: string
  "aria-invalid"?: React.AriaAttributes["aria-invalid"]
}

/** Completa id / aria-describedby / aria-invalid desde el Field que envuelve al control. Lo explícito gana. */
export function useFieldControlProps<P extends ControlA11yProps>(props: P): P {
  const ctx = useFieldContext()
  if (!ctx) return props
  const describedBy = [props["aria-describedby"], ctx.describedBy].filter(Boolean).join(" ") || undefined
  return {
    ...props,
    id: props.id ?? ctx.controlId,
    "aria-describedby": describedBy,
    "aria-invalid": props["aria-invalid"] ?? (ctx.invalid ? true : undefined),
  }
}
