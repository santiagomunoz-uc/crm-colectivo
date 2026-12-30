import { render, screen } from "@testing-library/react";
import { LineChips, LineMultiSelect } from "./line-chips";

jest.mock("@/hooks/use-catalogs", () => {
  const { SERVICE_LINE_FALLBACK } = jest.requireActual("@/lib/labels");
  return { useServiceLines: () => ({ lines: SERVICE_LINE_FALLBACK, loading: false }) };
});

describe("LineChips", () => {
  it("default: fondo tintado y texto oscurecido (no el color base)", () => {
    render(<LineChips ids={[2]} />);
    const chip = screen.getByText("Automatización y software");
    expect(chip).toHaveStyle({ color: "#9E5227" });
    expect(chip.className).toContain("text-xs");
  });

  it("onDark: chip blanco/90 con texto navy, punto de color y sin color inline en la etiqueta", () => {
    render(<LineChips ids={[1, 4]} variant="onDark" />);
    const chip = screen.getByText("Diseño mecánico y CAD");
    expect(chip).toHaveAttribute("data-variant", "onDark");
    expect(chip.className).toContain("bg-white/90");
    expect(chip.className).toContain("text-navy");
    expect(chip.getAttribute("style")).toBeNull();
    const dot = chip.querySelector("span[aria-hidden]") as HTMLElement;
    expect(dot).toHaveStyle({ backgroundColor: "#2A7F86" });
  });

  it("sin líneas muestra un guion", () => {
    render(<LineChips ids={[]} variant="onDark" />);
    expect(screen.getByText("—")).toHaveClass("text-white/70");
  });
});

describe("LineMultiSelect activo", () => {
  it("usa relleno oscurecido para texto blanco", () => {
    render(<LineMultiSelect value={[2]} onChange={() => undefined} aria-label="Líneas" />);
    expect(screen.getByRole("button", { name: "Automatización y software" })).toHaveStyle({ backgroundColor: "#B4531F" });
  });
});
