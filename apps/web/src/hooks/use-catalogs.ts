"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { MEMBER_COLOR_FALLBACK, SERVICE_LINE_FALLBACK } from "@/lib/labels";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Member, MessageTemplate, ServiceLine } from "@/lib/types";

// Caché de módulo para catálogos que casi no cambian (integrantes, líneas, plantillas).
const cache = new Map<string, Promise<unknown>>();

function cached<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) {
    p = fetcher().catch((e) => {
      cache.delete(key);
      throw e;
    });
    cache.set(key, p);
  }
  return p;
}

/** Olvida un catálogo en caché (p. ej. "templates" tras crear/editar/borrar) para que la próxima vista lo pida de nuevo. */
export function invalidateCatalog(key: "members" | "service-lines" | "templates") {
  cache.delete(key);
}

function useCached<T>(key: string, fetcher: () => Promise<T>, fallback: T) {
  const [data, setData] = useState<T>(fallback);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    cached(key, fetcher)
      .then((d) => alive && setData(d))
      .catch(() => {
        /* los errores se notifican en las vistas principales */
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data, loading };
}

const EMPTY_MEMBERS: Member[] = [];
const EMPTY_TEMPLATES: MessageTemplate[] = [];

export function useMembers() {
  const { data, loading } = useCached("members", api.members, EMPTY_MEMBERS);
  return { members: data, loading };
}

export function useServiceLines() {
  const { data, loading } = useCached<ServiceLine[]>("service-lines", api.serviceLines, SERVICE_LINE_FALLBACK);
  return { lines: data, loading };
}

export function useTemplates() {
  const { data, loading } = useCached("templates", api.templates, EMPTY_TEMPLATES);
  return { templates: data, loading };
}

export function memberById(members: Member[], id: string | null | undefined): Member | undefined {
  if (!id) return undefined;
  return members.find((m) => m.id === id);
}

export function memberColor(member: Pick<Member, "code" | "color"> | null | undefined): string {
  if (!member) return "#8A8F99";
  return member.color || MEMBER_COLOR_FALLBACK[member.code] || "#8A8F99";
}

/** Integrante vinculado al usuario autenticado (members.auth_user_id). */
export function useCurrentMember() {
  const { members } = useMembers();
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    getSupabaseBrowserClient()
      .auth.getUser()
      .then(({ data }) => {
        setUserId(data.user?.id ?? null);
        setEmail(data.user?.email ?? null);
      })
      .catch(() => undefined);
  }, []);
  const member = members.find((m) => m.auth_user_id && m.auth_user_id === userId);
  return { member, userId, email };
}
