import { Outlet } from "react-router-dom";
import { PantryProvider } from "../../contexts/PantryContext";
import { SettingsProvider } from "../../contexts/SettingsContext";
import { Layout } from "./Layout";

export function ProtectedLayout() {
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
