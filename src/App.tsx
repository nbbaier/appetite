import { lazy, Suspense, useDeferredValue } from "react";
import {
  Navigate,
  Route,
  BrowserRouter as Router,
  Routes,
} from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { NotificationProvider } from "./contexts/NotificationContext";
import { AI_ENABLED } from "./lib/features";
import LandingPage from "./pages/LandingPage";

const loadAssistant = () =>
  import("./pages/Assistant").then((m) => ({ default: m.Assistant }));
const loadDashboard = () =>
  import("./pages/Dashboard").then((m) => ({ default: m.Dashboard }));
const loadLeftovers = () =>
  import("./pages/Leftovers").then((m) => ({ default: m.Leftovers }));
const loadPantry = () =>
  import("./pages/Pantry").then((m) => ({ default: m.Pantry }));
const loadRecipes = () =>
  import("./pages/Recipes").then((m) => ({ default: m.Recipes }));
const loadSettings = () =>
  import("./pages/Settings").then((m) => ({ default: m.Settings }));
const loadShopping = () =>
  import("./pages/Shopping").then((m) => ({ default: m.Shopping }));

const Assistant = lazy(loadAssistant);
const Dashboard = lazy(loadDashboard);
const Leftovers = lazy(loadLeftovers);
const Pantry = lazy(loadPantry);
const Recipes = lazy(loadRecipes);
const Settings = lazy(loadSettings);
const Shopping = lazy(loadShopping);

const PAGE_LOADERS: Record<string, () => Promise<unknown>> = {
  ...(AI_ENABLED && { "/assistant": loadAssistant }),
  "/leftovers": loadLeftovers,
  "/pantry": loadPantry,
  "/recipes": loadRecipes,
  "/settings": loadSettings,
  "/shopping": loadShopping,
};

// Keeps notifications below the top bar (h-14, sm:h-16), so that its buttons can
// be used. Sonner uses the mobile offset up to 600 px and the other one above.
// A page with a sticky bar sets --page-bar-height, see index.css.
const TOAST_OFFSET = { top: "calc(76px + var(--page-bar-height, 0px))" };
const TOAST_MOBILE_OFFSET = { top: "calc(68px + var(--page-bar-height, 0px))" };

const ProtectedLayout = lazy(() => {
  // The page only renders once the layout has loaded. Start both downloads now
  // so the page chunk does not wait for the layout chunk. Other paths (such as
  // /signin) lead to the dashboard. A failed page import surfaces when it renders.
  const loadPage = PAGE_LOADERS[window.location.pathname] ?? loadDashboard;
  loadPage().catch(() => undefined);
  return import("./components/layout/ProtectedLayout").then((m) => ({
    default: m.ProtectedLayout,
  }));
});
const Signup = lazy(() => import("./pages/Signup"));
const Signin = lazy(() => import("./pages/Signin"));

function LoadingScreen() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background">
      <div className="text-center">
        <div className="mx-auto size-8 animate-spin rounded-full border-primary border-b-2" />
        <p className="mt-2 text-muted-foreground">Loading...</p>
      </div>
    </div>
  );
}

function AppRoutes() {
  const { user, loading, isSupabaseConnected } = useAuth();
  // Keep the initial loading screen visible while the first lazy route resolves.
  const showLoading = useDeferredValue(loading);
  if (showLoading) {
    return <LoadingScreen />;
  }

  const signedIn = user && isSupabaseConnected;
  return (
    <Routes>
      <Route element={<Signup />} path="/signup" />
      <Route element={<Signin />} path="/signin" />
      {!signedIn && <Route element={<LandingPage />} path="/" />}
      <Route
        element={signedIn ? <ProtectedLayout /> : <Signin preserveLocation />}
      >
        {signedIn && <Route element={<Dashboard />} index />}
        {AI_ENABLED && <Route element={<Assistant />} path="/assistant" />}
        <Route element={<Pantry />} path="/pantry" />
        <Route element={<Recipes />} path="/recipes" />
        <Route element={<Shopping />} path="/shopping" />
        <Route element={<Leftovers />} path="/leftovers" />
        <Route element={<Settings />} path="/settings" />
      </Route>
      <Route element={<Navigate replace to="/" />} path="*" />
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <NotificationProvider>
        <Router>
          <Toaster
            mobileOffset={TOAST_MOBILE_OFFSET}
            offset={TOAST_OFFSET}
            position="top-right"
            richColors
          />
          <Suspense fallback={<LoadingScreen />}>
            <AppRoutes />
          </Suspense>
        </Router>
      </NotificationProvider>
    </AuthProvider>
  );
}

export default App;
