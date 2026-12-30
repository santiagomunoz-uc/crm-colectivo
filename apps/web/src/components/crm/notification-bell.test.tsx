import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AppNotification, NotificationsResponse } from "@/lib/types";

jest.mock("sonner", () => {
  const toast = Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() });
  return { toast };
});
jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return {
    ...actual,
    api: { notifications: jest.fn(), readNotification: jest.fn(), readAllNotifications: jest.fn() },
  };
});

import { toast } from "sonner";
import { api } from "@/lib/api";
import { DESKTOP_PREF_KEY, NOTIFICATIONS_POLL_MS, shouldToast, useNotifications } from "@/hooks/use-notifications";
import { badgeText, bellLabel, DESKTOP_TOGGLE_TEXT, EMPTY_TEXT, NotificationBell } from "./notification-bell";

const list = api.notifications as jest.Mock;
const readOne = api.readNotification as jest.Mock;
const readAll = api.readAllNotifications as jest.Mock;
const toastMock = toast as unknown as jest.Mock;

const note = (over: Partial<AppNotification> = {}): AppNotification => ({
  id: "n1",
  member_id: "m-sm",
  kind: "asignado",
  title: "Te asignaron un prospecto: Taller Andino",
  body: "Te lo asignó Juan Pablo Rondón.",
  link: "/prospectos/a1",
  account_id: "a1",
  read_at: null,
  created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  ...over,
});
const resp = (items: AppNotification[], unread = items.filter((n) => !n.read_at).length): NotificationsResponse => ({ items, unread });

function Harness({ onNavigate = jest.fn() }: { onNavigate?: (l: string) => void }) {
  const state = useNotifications(onNavigate);
  return <NotificationBell state={state} onNavigate={onNavigate} />;
}

const bell = () => screen.getByRole("button", { name: /^Notificaciones, \d+ sin leer$/ });

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  list.mockReset();
  readOne.mockReset().mockResolvedValue({});
  readAll.mockReset().mockResolvedValue({ updated: 0, unread: 0 });
  toastMock.mockReset();
  (toast.error as jest.Mock).mockReset();
  window.localStorage.clear();
});

describe("helpers", () => {
  it("contador con tope 9+ y etiqueta accesible", () => {
    expect(badgeText(1)).toBe("1");
    expect(badgeText(9)).toBe("9");
    expect(badgeText(10)).toBe("9+");
    expect(bellLabel(3)).toBe("Notificaciones, 3 sin leer");
  });

  it("shouldToast: ia_* recién creada con la página visible no se anuncia", () => {
    const now = Date.parse("2026-12-23T15:00:00Z");
    const recent = note({ kind: "ia_listo", created_at: "2026-12-23T14:59:55Z" });
    expect(shouldToast(recent, now, true)).toBe(false);
    expect(shouldToast(recent, now, false)).toBe(true);
    expect(shouldToast(note({ kind: "ia_error", created_at: "2026-12-23T14:59:00Z" }), now, true)).toBe(true);
    expect(shouldToast(note({ kind: "asignado", created_at: "2026-12-23T14:59:59Z" }), now, true)).toBe(true);
  });
});

describe("<NotificationBell /> con useNotifications", () => {
  it("muestra el contador como número y la etiqueta con los sin leer", async () => {
    list.mockResolvedValue(resp([note(), note({ id: "n2" }), note({ id: "n3", read_at: "2026-12-23T10:00:00Z" })]));
    render(<Harness />);
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notificaciones, 2 sin leer"));
    expect(screen.getByTestId("notification-badge")).toHaveTextContent("2");
  });

  it("más de 9 → 9+; sin sin leer no hay contador", async () => {
    list.mockResolvedValueOnce({ items: [], unread: 14 });
    const { unmount } = render(<Harness />);
    await waitFor(() => expect(screen.getByTestId("notification-badge")).toHaveTextContent("9+"));
    unmount();
    list.mockResolvedValueOnce(resp([]));
    render(<Harness />);
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notificaciones, 0 sin leer"));
    expect(screen.queryByTestId("notification-badge")).not.toBeInTheDocument();
  });

  it("lista: título, cuerpo, tipo, tiempo relativo y marca de sin leer (no solo color)", async () => {
    list.mockResolvedValue(
      resp([note(), note({ id: "n2", kind: "seguimiento", title: "Tienes 2 seguimientos para hoy", body: "A y B.", read_at: "2026-12-23T10:00:00Z" })]),
    );
    const user = userEvent.setup();
    render(<Harness />);
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notificaciones, 1 sin leer"));
    await user.click(bell());
    const items = await screen.findAllByTestId("notification-item");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Te asignaron un prospecto: Taller Andino");
    expect(items[0]).toHaveTextContent("Te lo asignó Juan Pablo Rondón.");
    expect(items[0]).toHaveTextContent("Asignación · hace 5 min");
    expect(items[0]).toHaveTextContent("sin leer");
    expect(within(items[0]).getByTestId("unread-dot")).toBeInTheDocument();
    expect(items[1]).toHaveTextContent("Seguimiento");
    expect(items[1]).not.toHaveTextContent("sin leer");
    expect(within(items[1]).queryByTestId("unread-dot")).not.toBeInTheDocument();
  });

  it("estado vacío", async () => {
    list.mockResolvedValue(resp([]));
    const user = userEvent.setup();
    render(<Harness />);
    await waitFor(() => expect(list).toHaveBeenCalled());
    await user.click(bell());
    expect(await screen.findByText(EMPTY_TEXT)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Marcar todas como leídas/ })).toBeDisabled();
  });

  it("clic en una: la marca leída, cierra y navega al enlace", async () => {
    list.mockResolvedValue(resp([note()]));
    const onNavigate = jest.fn();
    const user = userEvent.setup();
    render(<Harness onNavigate={onNavigate} />);
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notificaciones, 1 sin leer"));
    await user.click(bell());
    await user.click(await screen.findByTestId("notification-item"));
    expect(readOne).toHaveBeenCalledWith("n1");
    expect(onNavigate).toHaveBeenCalledWith("/prospectos/a1");
    expect(bell()).toHaveAccessibleName("Notificaciones, 0 sin leer");
  });

  it("marcar todas como leídas", async () => {
    list.mockResolvedValue(resp([note(), note({ id: "n2" })]));
    const user = userEvent.setup();
    render(<Harness />);
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notificaciones, 2 sin leer"));
    await user.click(bell());
    await user.click(await screen.findByRole("button", { name: /Marcar todas como leídas/ }));
    expect(readAll).toHaveBeenCalledTimes(1);
    expect(bell()).toHaveAccessibleName("Notificaciones, 0 sin leer");
    expect(screen.getAllByTestId("notification-item").every((el) => el.dataset.unread === "false")).toBe(true);
  });

  it("si marcar todas falla avisa y vuelve a consultar", async () => {
    list.mockResolvedValue(resp([note()]));
    readAll.mockRejectedValue(new Error("red"));
    const user = userEvent.setup();
    render(<Harness />);
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notificaciones, 1 sin leer"));
    await user.click(bell());
    const calls = list.mock.calls.length;
    await user.click(await screen.findByRole("button", { name: /Marcar todas como leídas/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(calls));
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notificaciones, 1 sin leer"));
  });
});

describe("sondeo y avisos", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-23T15:00:00Z"));
  });
  afterEach(() => jest.useRealTimers());

  async function tick(ms: number) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  }

  it("consulta al montar y cada 60 s; no con la pestaña oculta; sí al volver a ella", async () => {
    list.mockResolvedValue(resp([]));
    render(<Harness />);
    await tick(0);
    expect(list).toHaveBeenCalledTimes(1);
    await tick(NOTIFICATIONS_POLL_MS - 1);
    expect(list).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(list).toHaveBeenCalledTimes(2);

    const vis = jest.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await tick(NOTIFICATIONS_POLL_MS);
    expect(list).toHaveBeenCalledTimes(2);
    vis.mockReturnValue("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await tick(0);
    expect(list).toHaveBeenCalledTimes(3);
    vis.mockRestore();
  });

  it("aviso solo cuando el contador sube (no en la primera carga ni si baja o se mantiene)", async () => {
    list.mockResolvedValueOnce(resp([note()]));
    render(<Harness />);
    await tick(0);
    expect(toastMock).not.toHaveBeenCalled();

    list.mockResolvedValueOnce(resp([note()]));
    await tick(NOTIFICATIONS_POLL_MS);
    expect(toastMock).not.toHaveBeenCalled();

    const newer = note({ id: "n2", kind: "seguimiento", title: "Tienes 3 seguimientos para hoy", body: "A, B y C.", link: "/prospectos?due=1", created_at: "2026-12-23T15:00:30Z" });
    list.mockResolvedValueOnce(resp([newer, note()]));
    await tick(NOTIFICATIONS_POLL_MS);
    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(toastMock).toHaveBeenCalledWith(
      "Tienes 3 seguimientos para hoy",
      expect.objectContaining({ description: "A, B y C.", action: expect.objectContaining({ label: "Ver" }) }),
    );

    list.mockResolvedValueOnce(resp([newer]));
    await tick(NOTIFICATIONS_POLL_MS);
    expect(toastMock).toHaveBeenCalledTimes(1);
  });

  it("no anuncia una ia_* de hace menos de 10 s con la página visible (ya la mostró la pantalla)", async () => {
    list.mockResolvedValueOnce(resp([]));
    render(<Harness />);
    await tick(0);
    list.mockResolvedValueOnce(resp([note({ id: "j1", kind: "ia_listo", title: "La búsqueda con IA terminó", created_at: new Date(Date.now() + NOTIFICATIONS_POLL_MS - 3000).toISOString() })]));
    await tick(NOTIFICATIONS_POLL_MS);
    expect(toastMock).not.toHaveBeenCalled();
    expect(bell()).toHaveAccessibleName("Notificaciones, 1 sin leer");
  });

  it("un fallo de red no rompe: se reintenta en el siguiente ciclo", async () => {
    list.mockRejectedValueOnce(new Error("red")).mockResolvedValueOnce(resp([note()]));
    render(<Harness />);
    await tick(0);
    expect(bell()).toHaveAccessibleName("Notificaciones, 0 sin leer");
    await tick(NOTIFICATIONS_POLL_MS);
    expect(bell()).toHaveAccessibleName("Notificaciones, 1 sin leer");
  });
});

describe("avisos de escritorio", () => {
  type FakeNotificationCtor = jest.Mock & { permission: NotificationPermission; requestPermission: jest.Mock };
  let ctor: FakeNotificationCtor;
  const original = (window as unknown as { Notification?: unknown }).Notification;

  beforeEach(() => {
    ctor = Object.assign(jest.fn(), { permission: "default" as NotificationPermission, requestPermission: jest.fn() });
    (window as unknown as { Notification: unknown }).Notification = ctor;
  });
  afterEach(() => {
    (window as unknown as { Notification?: unknown }).Notification = original;
  });

  it("pide permiso solo al activar el interruptor y guarda la preferencia", async () => {
    ctor.requestPermission.mockImplementation(async () => {
      ctor.permission = "granted";
      return "granted";
    });
    list.mockResolvedValue(resp([]));
    const user = userEvent.setup();
    render(<Harness />);
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(ctor.requestPermission).not.toHaveBeenCalled();
    await user.click(bell());
    const toggle = await screen.findByRole("switch", { name: DESKTOP_TOGGLE_TEXT });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(ctor.requestPermission).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
    expect(window.localStorage.getItem(DESKTOP_PREF_KEY)).toBe("1");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(window.localStorage.getItem(DESKTOP_PREF_KEY)).toBeNull();
  });

  it("con permiso y la pestaña oculta sigue consultando y una notificación nueva sale también en el escritorio", async () => {
    ctor.permission = "granted";
    window.localStorage.setItem(DESKTOP_PREF_KEY, "1");
    jest.useFakeTimers();
    const vis = jest.spyOn(document, "visibilityState", "get");
    try {
      list.mockResolvedValueOnce(resp([]));
      render(<Harness />);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      vis.mockReturnValue("hidden");
      list.mockResolvedValueOnce(resp([note({ id: "n9", title: "Tienes 1 tarea para hoy o vencida", body: "Planos." })]));
      await act(async () => {
        await jest.advanceTimersByTimeAsync(NOTIFICATIONS_POLL_MS);
      });
      await flush();
      expect(list).toHaveBeenCalledTimes(2);
      expect(ctor).toHaveBeenCalledWith("Tienes 1 tarea para hoy o vencida", expect.objectContaining({ body: "Planos.", tag: "n9" }));
    } finally {
      vis.mockRestore();
      jest.useRealTimers();
    }
  });

  it("navegador sin API Notification → sin interruptor", async () => {
    delete (window as unknown as { Notification?: unknown }).Notification;
    list.mockResolvedValue(resp([]));
    const user = userEvent.setup();
    render(<Harness />);
    await waitFor(() => expect(list).toHaveBeenCalled());
    await user.click(bell());
    await screen.findByText(EMPTY_TEXT);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
});
