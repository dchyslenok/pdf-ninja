import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";

// Design system, loaded in cascade order: tokens → base → components → menu.
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/menu.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
