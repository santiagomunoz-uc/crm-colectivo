"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { BriefcaseBusiness, FileText, LayoutDashboard, LogOut, Menu, Radar, Settings, Target, Users, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { NotificationBell } from "@/components/crm/notification-bell";
import { useCurrentMember } from "@/hooks/use-catalogs";
import { useNotifications } from "@/hooks/use-notifications";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Tablero", icon: LayoutDashboard },
  { href: "/prospeccion", label: "Prospección", icon: Radar },
  { href: "/prospectos", label: "Prospectos", icon: Target },
  { href: "/proyectos", label: "Proyectos", icon: BriefcaseBusiness },
  { href: "/equipo", label: "Equipo", icon: Users },
  { href: "/plantillas", label: "Plantillas", icon: FileText },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function Brand() {
  return (
    <div className="flex items-center gap-2 px-3 py-4">
      <span className="flex size-8 items-center justify-center rounded-md bg-brand text-sm font-bold text-navy" aria-hidden>CI</span>
      <div className="leading-tight">
        <p className="text-sm font-semibold text-white">Colectivo</p>
        <p className="text-xs text-white/70">Ingeniería Aplicada · CRM</p>
      </div>
    </div>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Principal" className="flex flex-col gap-0.5 px-2">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors pointer-coarse:min-h-11 focus-visible:outline-sidebar-ring",
              active ? "bg-navy-light font-medium text-white" : "text-white/70 hover:bg-navy-light/60 hover:text-white",
            )}
          >
            <Icon className={cn("size-4", active && "text-brand")} aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function UserBox() {
  const router = useRouter();
  const { member, email } = useCurrentMember();
  async function logout() {
    await getSupabaseBrowserClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }
  return (
    <div className="mt-auto border-t border-white/10 p-3">
      <div className="flex items-center gap-2">
        {member ? <MemberAvatar member={member} size="md" className="ring-navy" /> : null}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-xs font-medium text-white">{member?.full_name ?? email ?? "Sesión activa"}</p>
          {member && <p className="truncate text-xs text-white/70">{member.role}</p>}
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          className="text-white/70 hover:bg-navy-light hover:text-white focus-visible:ring-sidebar-ring focus-visible:ring-offset-navy"
          render={<Link href="/cuenta" />}
          nativeButton={false}
          title="Mi cuenta"
          aria-label="Mi cuenta"
        >
          <Settings />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          className="text-white/70 hover:bg-navy-light hover:text-white focus-visible:ring-sidebar-ring focus-visible:ring-offset-navy"
          onClick={logout}
          title="Cerrar sesión"
          aria-label="Cerrar sesión"
        >
          <LogOut />
        </Button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const current = NAV.find((n) => isActive(pathname, n.href)) ?? (isActive(pathname, "/cuenta") ? { label: "Mi cuenta" } : undefined);
  const go = useCallback((link: string) => router.push(link), [router]);
  // Un solo sondeo para las dos campanas (barra lateral en escritorio, encabezado en celular).
  const notifications = useNotifications(go);

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-white px-3 py-2 text-sm font-medium text-navy shadow focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Saltar al contenido
      </a>
      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col bg-navy md:flex">
        <div className="flex items-center justify-between pr-2">
          <Brand />
          <NotificationBell state={notifications} onNavigate={go} align="start" />
        </div>
        <NavLinks />
        <UserBox />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 items-center gap-2 bg-navy px-3 text-white md:hidden">
          <Button
            size="icon-sm"
            variant="ghost"
            className="text-white hover:bg-navy-light hover:text-white focus-visible:ring-sidebar-ring focus-visible:ring-offset-navy"
            onClick={() => setOpen(true)}
            aria-label="Abrir menú"
          >
            <Menu />
          </Button>
          <span className="flex-1 text-sm font-semibold">{current?.label ?? "CRM"}</span>
          <NotificationBell state={notifications} onNavigate={go} align="end" />
        </header>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" className="w-64 border-0 bg-navy p-0 text-white" showCloseButton={false}>
            <SheetTitle className="sr-only">Menú</SheetTitle>
            <div className="flex h-full flex-col">
              <div className="flex items-start justify-between pr-2">
                <Brand />
                <SheetClose
                  render={
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="mt-4 text-white hover:bg-navy-light hover:text-white focus-visible:ring-sidebar-ring focus-visible:ring-offset-navy"
                      aria-label="Cerrar menú"
                    />
                  }
                >
                  <X aria-hidden />
                </SheetClose>
              </div>
              <NavLinks onNavigate={() => setOpen(false)} />
              <UserBox />
            </div>
          </SheetContent>
        </Sheet>

        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1400px] flex-1 p-3 outline-none sm:p-5">
          {children}
        </main>
      </div>
    </div>
  );
}
