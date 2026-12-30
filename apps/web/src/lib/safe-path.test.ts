import { safeInternalPath } from "./safe-path";

describe("safeInternalPath", () => {
  it.each(["/cuenta/clave?recuperar=1", "/prospectos"])("acepta %s", (p) => expect(safeInternalPath(p, "/")).toBe(p));
  it.each([null, "", "https://malo.com", "//malo.com", "/\\malo.com", "cuenta"])("rechaza %p", (p) =>
    expect(safeInternalPath(p, "/x")).toBe("/x"),
  );
});
