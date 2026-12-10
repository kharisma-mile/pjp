import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { bootMileContext } from "./lib/mile-context";

// Resolve the MileApp org from a custom-module token (if any) before the store picks its storage key.
void bootMileContext().finally(() => createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
));
