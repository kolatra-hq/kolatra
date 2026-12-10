import { Buffer } from "buffer";
import process from "process";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { AppProvider } from "./hooks/useAppContext";
import "./index.css";

// Mesh / CSL expect Node globals in the browser bundle.
const g = globalThis as typeof globalThis & {
  Buffer?: typeof Buffer;
  process?: typeof process;
};
g.Buffer = g.Buffer ?? Buffer;
g.process = g.process ?? process;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
);
