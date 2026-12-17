import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Toaster } from "sonner";
import App from "./App";
import { AuthProvider } from "./lib/auth";
import { DormProvider } from "./lib/dorm";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <DormProvider>
          <App />
          <Toaster richColors position="top-center" />
        </DormProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>
);
