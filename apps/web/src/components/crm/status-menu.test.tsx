import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import { MoveMenu } from "./status-menu";

const STATUSES = ["a", "b"] as const;
const LABELS = { a: "Uno", b: "Dos" };
const COLORS = { a: "#2A7F86", b: "#4E8A3A" };

describe("MoveMenu", () => {
  it("nombre accesible con el nombre del elemento y ref al disparador", () => {
    const ref = createRef<HTMLButtonElement>();
    render(<MoveMenu ref={ref} current="a" statuses={STATUSES} labels={LABELS} colors={COLORS} onMove={jest.fn()} itemName="Taller Ruiz" />);
    const trigger = screen.getByRole("button", { name: "Mover “Taller Ruiz” a otro estado" });
    expect(ref.current).toBe(trigger);
  });

  it("sin nombre usa la etiqueta genérica", () => {
    render(<MoveMenu current="a" statuses={STATUSES} labels={LABELS} colors={COLORS} onMove={jest.fn()} />);
    expect(screen.getByRole("button", { name: "Mover a otro estado" })).toBeInTheDocument();
  });
});
