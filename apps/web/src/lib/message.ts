// Utilidades para redactar mensajes en frío (plantillas y generador con IA).

import { ruleForCountry } from "./outreach-rules";
import type { ContactChannel, LeadStatus, MessageStep, TemplateLanguage } from "./types";
import { TEMPLATE_LANGUAGES } from "./types";

const PLACEHOLDER = /\[[^\]\n]+\]/g;

/** Marcadores `[…]` que siguen en el texto, sin repetir y en orden de aparición. */
export function findPlaceholders(...texts: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  for (const t of texts) for (const m of (t ?? "").match(PLACEHOLDER) ?? []) seen.add(m);
  return Array.from(seen);
}

/** Lo que falta completar: los `missing` de la IA que siguen en el texto + cualquier otro marcador. */
export function pendingPlaceholders(missing: string[], ...texts: (string | null | undefined)[]): string[] {
  const all = texts.map((t) => t ?? "").join("\n");
  const fromAi = missing.filter((m) => m && all.includes(m));
  return Array.from(new Set([...fromAi, ...findPlaceholders(...texts)]));
}

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Largo máximo que pide el contrato: WhatsApp/LinkedIn ≤ 90 palabras; el resto ≤ 140. */
export function wordLimit(channel: ContactChannel): number {
  return channel === "whatsapp" || channel === "linkedin" ? 90 : 140;
}

/** Paso sugerido según el estado: frío → primer contacto, contactado → seguimiento 1, seguimiento 1 → seguimiento 2. */
export function defaultStep(status: LeadStatus): MessageStep {
  if (status === "contactado") return "seguimiento_1";
  if (status === "seguimiento_1" || status === "seguimiento_2") return "seguimiento_2";
  return "primer_contacto";
}

export function toTemplateLanguage(value: string | null | undefined): TemplateLanguage {
  return (TEMPLATE_LANGUAGES as readonly string[]).includes(value ?? "") ? (value as TemplateLanguage) : "es";
}

/**
 * Número para wa.me: solo dígitos; "00" inicial se quita. Un número colombiano de 10 dígitos sin indicativo
 * (celular 3xx o fijo 60x) recibe 57 cuando la cuenta es de Colombia o no tiene país. Si se escribió con "+",
 * se respeta tal cual. Menos de 8 dígitos → null.
 */
export function whatsappNumber(phone: string | null | undefined, country?: string | null): string | null {
  if (!phone) return null;
  const raw = phone.trim();
  let digits = raw.replace(/\D/g, "");
  if (!raw.startsWith("+") && digits.startsWith("00")) digits = digits.slice(2);
  else if (!raw.startsWith("+")) {
    const colombian = !country || ruleForCountry(country)?.id === "colombia";
    if (colombian && digits.length === 10 && /^(3|60)/.test(digits)) digits = `57${digits}`;
  }
  return digits.length >= 8 ? digits : null;
}

export function whatsappUrl(phone: string | null | undefined, text: string, country?: string | null): string | null {
  const n = whatsappNumber(phone, country);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}

export function mailtoUrl(to: string | null | undefined, subject: string | null | undefined, body: string): string {
  const params = [subject ? `subject=${encodeURIComponent(subject)}` : null, `body=${encodeURIComponent(body)}`].filter(Boolean);
  return `mailto:${to ?? ""}?${params.join("&")}`;
}
