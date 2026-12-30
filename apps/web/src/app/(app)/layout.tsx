import { AppShell } from "@/components/crm/app-shell";
import { NavTracker } from "./url-state";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      <NavTracker />
      {children}
    </AppShell>
  );
}
