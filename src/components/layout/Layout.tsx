import React, { useState } from "react";
import { cn } from "../../lib/utils";
import { Header } from "./Header";
import { Sidebar } from "./Sidebar";

interface LayoutProps {
  children: React.ReactNode;
}

function LayoutRaw({ children }: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="flex h-dvh bg-muted/20">
      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <button
          aria-label="Close sidebar"
          className="fixed inset-0 z-overlay bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          type="button"
        />
      )}

      {/* Sidebar */}
      <div
        className={cn(
          "fixed inset-y-0 left-0 z-modal w-64 transform pb-[env(safe-area-inset-bottom)] duration-200 ease-out lg:visible lg:relative lg:translate-x-0",
          // Closed links are invisible too, so that Tab skips them. Only closing
          // animates visibility: the sidebar takes focus as soon as it opens.
          sidebarOpen
            ? "translate-x-0 transition-transform"
            : "invisible -translate-x-full transition-[transform,visibility]"
        )}
      >
        <Sidebar onClose={() => setSidebarOpen(false)} open={sidebarOpen} />
      </div>

      {/* Main content */}
      <div className="flex flex-1 flex-col overflow-hidden lg:ml-0">
        <Header onMenuClick={() => setSidebarOpen(true)} />
        <main className="flex-1 overflow-auto pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8 lg:py-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

export const Layout = React.memo(LayoutRaw);
