import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { userPreferencesService } from "../lib/database";
import type { UserPreferences } from "../types";
import { useAuth } from "./AuthContext";

interface SettingsContextType {
  /** The settings could not be loaded, so null does not mean there are none. */
  loadFailed: boolean;
  loading: boolean;
  refreshSettings: () => Promise<void>;
  settings: UserPreferences | null;
  updateSettings: (updates: Partial<UserPreferences>) => Promise<void>;
}

const SettingsContext = createContext<SettingsContextType | undefined>(
  undefined
);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const [settings, setSettings] = useState<UserPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const fetchSettings = useCallback(async () => {
    if (!user) {
      return;
    }
    setLoading(true);
    try {
      const prefs = await userPreferencesService.getPreferences(user.id);
      setSettings(prefs);
      setLoadFailed(false);
    } catch {
      // Logged by the service. Other pages carry on with the default thresholds.
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      fetchSettings();
    }
  }, [user, fetchSettings]);

  const updateSettings = useCallback(
    async (updates: Partial<UserPreferences>) => {
      if (!user) {
        return;
      }
      setLoading(true);
      try {
        const updated = await userPreferencesService.updatePreferences(
          user.id,
          updates
        );
        setSettings(updated);
      } finally {
        setLoading(false);
      }
    },
    [user]
  );

  const refreshSettings = useCallback(async () => {
    await fetchSettings();
  }, [fetchSettings]);

  return (
    <SettingsContext.Provider
      value={{
        settings,
        loading,
        loadFailed,
        updateSettings,
        refreshSettings,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }
  return ctx;
}
