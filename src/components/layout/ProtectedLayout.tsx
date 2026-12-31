import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { PantryProvider } from "../../contexts/PantryContext";
import { SettingsProvider } from "../../contexts/SettingsContext";
import { clearCache } from "../../lib/database";
import { Layout } from "./Layout";

export function ProtectedLayout() {
  const userId = useAuth().user?.id;

  // Cached data belongs to one user. Drop it when they sign out or another user
  // signs in, because the cache lives as long as the tab. (Naming userId here
  // reruns the cleanup when it changes.)
  useEffect(() => (userId ? () => clearCache() : undefined), [userId]);

  return (
    <SettingsProvider>
      <PantryProvider>
        <Layout>
          <Outlet />
        </Layout>
      </PantryProvider>
    </SettingsProvider>
  );
}
