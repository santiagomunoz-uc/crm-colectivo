import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, SelectField } from "./field";
import { LineMultiSelect } from "./line-chips";

jest.mock("@/hooks/use-catalogs", () => {
  const { SERVICE_LINE_FALLBACK } = jest.requireActual("@/lib/labels");
  return { useServiceLines: () => ({ lines: SERVICE_LINE_FALLBACK, loading: false }) };
});

describe("Field: enlace automático label → control", () => {
  it("Input, Textarea y SelectField quedan con nombre accesible sin pasar ids", () => {
    render(
      <>
        <Field label="Nombre">
          <Input />
        </Field>
        <Field label="Notas">
          <Textarea />
        </Field>
        <Field label="Tipo">
          <SelectField value="a" onChange={() => undefined} options={[{ value: "a", label: "A" }]} />
        </Field>
      </>,
    );
    expect(screen.getByRole("textbox", { name: "Nombre" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Notas" }).tagName).toBe("TEXTAREA");
    expect(screen.getByRole("combobox", { name: "Tipo" })).toBeInTheDocument();
  });

  it("un htmlFor explícito sigue funcionando y el id del control gana", () => {
    render(
      <Field label="Correo" htmlFor="mi-correo">
        <Input id="mi-correo" />
      </Field>,
    );
    expect(screen.getByLabelText("Correo")).toHaveAttribute("id", "mi-correo");
  });

  it("clic en el label enfoca el control", async () => {
    render(
      <Field label="Ciudad">
        <Input />
      </Field>,
    );
    await userEvent.setup().click(screen.getByText("Ciudad"));
    expect(screen.getByRole("textbox", { name: "Ciudad" })).toHaveFocus();
  });

  it("hint queda en aria-describedby", () => {
    render(
      <Field label="Tarifa" hint="Mínimo 42.000 COP/h">
        <Input />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Tarifa" });
    expect(input).toHaveAccessibleDescription("Mínimo 42.000 COP/h");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("error marca aria-invalid, se anuncia y describe al control", () => {
    render(
      <Field label="Tarifa" error="Mínimo 42.000 COP/h">
        <Input />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Tarifa" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Mínimo 42.000 COP/h");
    expect(screen.getByRole("alert")).toHaveTextContent("Mínimo 42.000 COP/h");
  });

  it("dos Field no comparten id", () => {
    render(
      <>
        <Field label="A">
          <Input />
        </Field>
        <Field label="B">
          <Input />
        </Field>
      </>,
    );
    expect(screen.getByLabelText("A").id).not.toBe(screen.getByLabelText("B").id);
  });

  it("LineMultiSelect es un grupo etiquetado por el Field", () => {
    render(
      <Field label="Líneas de servicio">
        <LineMultiSelect value={[2]} onChange={() => undefined} />
      </Field>,
    );
    const group = screen.getByRole("group", { name: "Líneas de servicio" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Automatización y software" })).toHaveAttribute("aria-pressed", "true");
  });

  it("LineMultiSelect acepta aria-label fuera de un Field", () => {
    render(<LineMultiSelect value={[]} onChange={() => undefined} aria-label="Líneas" />);
    expect(screen.getByRole("group", { name: "Líneas" })).toBeInTheDocument();
  });
});
