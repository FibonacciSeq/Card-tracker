import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { queryClient } from "./api/queryClient";
import { App } from "./App";
import { AuthProvider } from "./auth/AuthProvider";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { installGlobalErrorHandlers } from "./lib/logger";
import { LocaleProvider } from "./state/locale";
import { PreferencesProvider } from "./state/preferences";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

installGlobalErrorHandlers();

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <PreferencesProvider>
            <LocaleProvider>
              <ErrorBoundary>
                <App />
              </ErrorBoundary>
            </LocaleProvider>
          </PreferencesProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
