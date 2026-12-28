import { Navigate, Route, Routes } from "react-router-dom";
import { RequireAuth } from "./auth/RequireAuth";
import { Layout } from "./components/Layout";
import { PictureZoomProvider } from "./components/PictureZoomProvider";
import { HoldsPage } from "./pages/HoldsPage";
import { LoginPage } from "./pages/LoginPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { RequestsPage } from "./pages/RequestsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { StockPage } from "./pages/StockPage";
import { TodayPage } from "./pages/TodayPage";

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route
          element={
            <PictureZoomProvider>
              <Layout />
            </PictureZoomProvider>
          }
        >
          <Route index element={<TodayPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="stock" element={<StockPage />} />
          <Route path="reservations" element={<HoldsPage />} />
          <Route path="requests" element={<RequestsPage />} />
          <Route path="team" element={<Navigate to="/settings?topic=team" replace />} />
          <Route path="activity" element={<Navigate to="/settings?topic=activity" replace />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
