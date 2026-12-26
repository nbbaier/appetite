import { lazy, Suspense, useDeferredValue } from "react";
import {
  Navigate,
  Route,
  BrowserRouter as Router,
  Routes,
} from "react-router-dom";
import { Toaster } from "sonner";
import { ProtectedLayout } from "./components/layout/ProtectedLayout";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { NotificationProvider } from "./contexts/NotificationContext";
import LandingPage from "./pages/LandingPage";

const Assistant = lazy(() =>
  import("./pages/Assistant").then((m) => ({ default: m.Assistant }))
);
const Dashboard = lazy(() =>
  import("./pages/Dashboard").then((m) => ({ default: m.Dashboard }))
);
const Leftovers = lazy(() =>
  import("./pages/Leftovers").then((m) => ({ default: m.Leftovers }))
);
const Pantry = lazy(() =>
  import("./pages/Pantry").then((m) => ({ default: m.Pantry }))
);
const Recipes = lazy(() =>
  import("./pages/Recipes").then((m) => ({ default: m.Recipes }))
);
const Settings = lazy(() =>
  import("./pages/Settings").then((m) => ({ default: m.Settings }))
);
const Shopping = lazy(() =>
  import("./pages/Shopping").then((m) => ({ default: m.Shopping }))
);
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
        <Route element={<Assistant />} path="/assistant" />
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
          <Toaster position="top-right" richColors />
          <Suspense fallback={<LoadingScreen />}>
            <AppRoutes />
          </Suspense>
        </Router>
      </NotificationProvider>
    </AuthProvider>
  );
}

export default App;
