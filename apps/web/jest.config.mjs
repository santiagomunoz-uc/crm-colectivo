// Jest para la web (next/jest: SWC, alias "@/…", CSS y next/font simulados).
// Zona horaria fija de Bogotá para que las pruebas de fechas ("hoy", "vencido") sean deterministas.
process.env.TZ = "America/Bogota";

import nextJest from "next/jest.js";

const createJestConfig = nextJest({ dir: "./" });

/** @type {import('jest').Config} */
const config = {
  testEnvironment: "jsdom",
  setupFiles: ["<rootDir>/jest.env.cjs"],
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
  },
  testMatch: ["<rootDir>/src/**/*.test.{ts,tsx}"],
  // Margen para suites pesadas (userEvent + Base UI) cuando la máquina está cargada.
  testTimeout: 15000,
  // Nota: "?" en lugar de los paréntesis/corchetes de "(app)" y "[id]" (son sintaxis de glob).
  collectCoverageFrom: [
    "src/lib/**/*.{ts,tsx}",
    "src/app/login/**/*.{ts,tsx}",
    "src/app/registro/**/*.{ts,tsx}",
    "src/app/?app?/page.tsx",
    "src/app/?app?/prospectos/page.tsx",
    "src/app/?app?/prospectos/[[]id[]]/message-panel.tsx",
    "src/app/?app?/prospectos/[[]id[]]/ai-message.tsx",
    "src/app/?app?/plantillas/template-dialog.tsx",
    "src/app/?app?/proyectos/page.tsx",
    "src/app/?app?/equipo/page.tsx",
    "src/app/?app?/plantillas/page.tsx",
    "!src/**/*.test.{ts,tsx}",
    "!src/test/**",
  ],
  coverageReporters: ["text-summary", "text", "lcov"],
};

export default createJestConfig(config);
