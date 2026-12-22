import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.jsx";
import "./styles.css";

let saved = null;
try { saved = localStorage.getItem("ephemeris-theme"); } catch { /* storage blocked: stay light */ }
document.documentElement.dataset.theme = saved === "dark" ? "dark" : "light";

createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);
