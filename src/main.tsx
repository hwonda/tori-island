import { createRoot } from "react-dom/client";
import "./theme";
import { App } from "./ui/App";
import "./ui/theme.css";

createRoot(document.getElementById("ui")!).render(<App />);
