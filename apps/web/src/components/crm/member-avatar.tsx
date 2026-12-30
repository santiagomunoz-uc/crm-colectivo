import { cn } from "@/lib/utils";
import { memberColor } from "@/hooks/use-catalogs";
import { fillColorFor } from "@/lib/labels";
import type { Member } from "@/lib/types";

export function MemberAvatar({
  member,
  size = "sm",
  className,
  showName = false,
}: {
  member: Pick<Member, "code" | "color" | "full_name"> | null | undefined;
  size?: "xs" | "sm" | "md";
  className?: string;
  showName?: boolean;
}) {
  const dims = size === "xs" ? "size-6 text-xs" : size === "md" ? "size-9 text-xs" : "size-7 text-xs";
  const avatar = (
    <span
      // Con showName el nombre ya está visible al lado: el avatar es decorativo.
      role={showName ? undefined : "img"}
      aria-label={showName ? undefined : (member?.full_name ?? "Sin asignar")}
      aria-hidden={showName || undefined}
      title={member?.full_name ?? "Sin asignar"}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-2 ring-white",
        dims,
        !member && "bg-muted text-muted-foreground ring-0 border border-dashed border-muted-foreground/40",
        className,
      )}
      style={member ? { backgroundColor: fillColorFor(memberColor(member)) } : undefined}
    >
      <span aria-hidden>{member ? member.code : "—"}</span>
    </span>
  );
  if (!showName) return avatar;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {avatar}
      <span className="truncate">{member?.full_name ?? "Sin asignar"}</span>
    </span>
  );
}
