import {
  BookOpen,
  ChefHat,
  Home,
  MessageCircle,
  Package,
  Settings,
  ShoppingCart,
  Utensils,
  X,
} from "lucide-react";
import React from "react";
import { NavLink } from "react-router-dom";
import { AI_ENABLED } from "../../lib/features";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

const navigation = [
  { name: "Dashboard", href: "/", icon: Home },
  { name: "Pantry", href: "/pantry", icon: Package },
  { name: "Recipes", href: "/recipes", icon: BookOpen },
  { name: "Shopping List", href: "/shopping", icon: ShoppingCart },
  { name: "Leftovers", href: "/leftovers", icon: Utensils },
  ...(AI_ENABLED
    ? [{ name: "AI Assistant", href: "/assistant", icon: MessageCircle }]
    : []),
  { name: "Settings", href: "/settings", icon: Settings },
];

interface SidebarProps {
  onClose?: () => void;
  /** True while the sidebar is showing as the mobile drawer. */
  open?: boolean;
}

export function Sidebar({ onClose, open = false }: SidebarProps) {
  // Focus is trapped only while the drawer is open. On wide screens the
  // sidebar is part of the page, and Tab has to be able to leave it.
  const sidebarRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    const sidebar = sidebarRef.current;
    if (!sidebar) {
      return;
    }

    const focusableSelectors = [
      "a[href]",
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      '[tabindex]:not([tabindex="-1"])',
    ];
    const getFocusable = () =>
      sidebar.querySelectorAll<HTMLElement>(focusableSelectors.join(", "));

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") {
        return;
      }
      const focusable = Array.from(getFocusable());
      if (focusable.length === 0) {
        return;
      }
      const first = focusable[0];
      const last = focusable.at(-1);
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        }
      } else if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    sidebar.addEventListener("keydown", handleKeyDown);
    // Focus the first focusable element when opened
    setTimeout(() => {
      const focusable = getFocusable();
      if (focusable.length) {
        focusable[0].focus();
      }
    }, 0);
    return () => {
      sidebar.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <nav
      aria-label="Sidebar navigation"
      className="flex h-full w-64 flex-col border-border border-r bg-background"
      ref={sidebarRef}
    >
      {/* Sidebar Header with Branding */}
      <div className="flex h-14 items-center justify-between border-border border-b bg-emerald-50 p-4 sm:h-16">
        <div className="flex items-center space-x-2 sm:space-x-3">
          <div className="flex size-8 items-center justify-center rounded-xl bg-emerald-600 shadow-lg sm:size-10">
            <ChefHat className="size-4 text-white sm:size-5" />
          </div>
          <h2 className="text-balance font-bold text-emerald-700 text-lg sm:text-xl">
            Appetite
          </h2>
        </div>
        {/* Mobile close button */}
        {onClose && (
          <Button
            aria-label="Close menu"
            className="lg:hidden"
            onClick={onClose}
            size="icon"
            variant="ghost"
          >
            <X className="size-5" />
          </Button>
        )}
      </div>

      {/* Navigation */}
      <nav aria-label="Main navigation" className="flex-1 space-y-1 p-4">
        {navigation.map((item) => (
          <NavLink
            className={({ isActive }) =>
              cn(
                "group flex items-center rounded-lg px-3 py-2.5 font-medium text-sm transition-colors duration-200",
                isActive
                  ? "border border-emerald-200 bg-emerald-100 text-emerald-700 shadow-sm"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              )
            }
            key={item.name}
            onClick={onClose} // Close sidebar on mobile when clicking nav item
            to={item.href}
          >
            <item.icon className="mr-3 size-5 flex-shrink-0" />
            {item.name}
          </NavLink>
        ))}
      </nav>

      {/* Footer Branding */}
      <div className="border-border border-t bg-muted/30 p-4">
        <div className="text-center">
          <p className="mb-1 text-muted-foreground text-xs">Made with ❤️</p>
          <div className="flex items-center justify-center space-x-1 text-muted-foreground text-xs">
            <span>Version 1.0</span>
            <span>•</span>
            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-700">
              Beta
            </span>
          </div>
          <img
            alt="Bolt Badge"
            className="mx-auto mt-3 h-7"
            height={360}
            src="/bolt-badge/black_circle_360x360/black_circle_360x360.svg"
            width={360}
          />
        </div>
      </div>
    </nav>
  );
}
