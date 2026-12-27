import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import "@/styles/components/buttons.css";
import "@/styles/components/media.css";
import "@/styles/components/badges.css";
import "@/styles/components/chips-tabs.css";
import "@/styles/components/forms.css";
import "@/styles/components/overlays.css";
import "@/styles/components/states.css";
import "./edition.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(<App />);
