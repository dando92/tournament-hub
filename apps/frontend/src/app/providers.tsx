import { ReactNode } from "react";
import { toast } from "react-toastify";
import axios from "axios";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/features/auth/model/AuthContext";
import { PermissionProvider } from "@/features/auth/model/PermissionContext";
import { PageNoticeProvider } from "@/shared/context/PageNoticeContext";
import { apiUrl } from "@/shared/runtime-config";

// Set at module scope, not in an effect: every *.api.ts module calls a bare
// axios, so the defaults must be in place before the first render.
axios.defaults.baseURL = apiUrl();

axios.interceptors.request.use((config) => {
  const token = localStorage.getItem("access_token");
  if (token) {
    config.headers["Authorization"] = `Bearer ${token}`;
  }
  return config;
});

// The API refuses every write without a valid session, so a token that expired
// mid-event has to say so. Nothing navigates: an unsaved draft stays on screen.
axios.interceptors.response.use(undefined, (error) => {
  if (error?.response?.status === 401 && localStorage.getItem("access_token") && !String(error.config?.url).startsWith("auth/")) {
    toast.error("Your session has expired. Sign in again in another tab, then retry.", { toastId: "session-expired", autoClose: false });
  }
  return Promise.reject(error);
});

// Remote state is refetched when something says it changed — a mutation or a
// realtime signal — never on window focus or a timer.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Infinity,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
    },
  },
});

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <PermissionProvider>
            <PageNoticeProvider>{children}</PageNoticeProvider>
          </PermissionProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
