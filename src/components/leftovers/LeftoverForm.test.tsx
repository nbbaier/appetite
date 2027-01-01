import type { User } from "@supabase/supabase-js";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import * as AuthContext from "../../contexts/AuthContext";
import { AuthProvider } from "../../contexts/AuthContext";
import { recipeService } from "../../lib/database";
import { LeftoverForm } from "./LeftoverForm";

const mockUser: User = {
  id: "test-user",
  app_metadata: {},
  user_metadata: {},
  aud: "authenticated",
  created_at: "2024-01-01",
};

// Mock useAuth to always return a user
vi.spyOn(AuthContext, "useAuth").mockReturnValue({
  user: mockUser,
} as ReturnType<typeof AuthContext.useAuth>);

function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider isSupabaseConnectedOverride={true}>{children}</AuthProvider>
  );
}

describe("LeftoverForm", () => {
  it("renders all input fields", () => {
    render(<LeftoverForm onCancel={vi.fn()} onSubmit={vi.fn()} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByLabelText("Leftover Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Quantity")).toBeInTheDocument();
    expect(screen.getByLabelText("Unit")).toBeInTheDocument();
  });

  it("calls onSubmit with form data", () => {
    const onSubmit = vi.fn();
    render(<LeftoverForm onCancel={vi.fn()} onSubmit={onSubmit} />, {
      wrapper: Wrapper,
    });
    fireEvent.change(screen.getByLabelText("Leftover Name"), {
      target: { value: "Soup" },
    });
    fireEvent.change(screen.getByLabelText("Quantity"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("Unit"), {
      target: { value: "cups" },
    });
    fireEvent.submit(screen.getByRole("form"));
    expect(onSubmit).toHaveBeenCalled();
  });

  it("moves the focus to the chosen recipe, or back if none was chosen", async () => {
    vi.spyOn(recipeService, "getAll").mockResolvedValue([
      { id: "r1", title: "Pilaf" },
    ] as never);
    const onSubmit = vi.fn();
    render(<LeftoverForm onCancel={vi.fn()} onSubmit={onSubmit} />, {
      wrapper: Wrapper,
    });
    const opener = screen.getByRole("button", { name: "Select Recipe" });
    opener.focus();
    fireEvent.click(opener);
    await screen.findByRole("dialog", { name: "Select Recipe" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(opener).toHaveFocus());

    fireEvent.click(opener);
    fireEvent.click(await screen.findByRole("button", { name: /Pilaf/ }));
    const remove = screen.getByRole("button", { name: "Remove source recipe" });
    await waitFor(() => expect(remove).toHaveFocus());
    expect(screen.getByLabelText("Leftover Name")).toHaveValue(
      "Pilaf (Leftovers)"
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
