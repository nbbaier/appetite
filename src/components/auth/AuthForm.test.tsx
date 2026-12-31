import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { AuthForm } from "./AuthForm";

const signIn = vi.fn();
const signUp = vi.fn();
vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => ({ signIn, signUp, isSupabaseConnected: true }),
}));

function renderForm(initialMode: "signin" | "signup") {
  render(
    <MemoryRouter>
      <AuthForm initialMode={initialMode} />
    </MemoryRouter>
  );
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("explains why sign-up was not sent", async () => {
  renderForm("signup");
  type("Full Name", "T");
  type("Email", "cook@example.test");
  type("Password", "abc");
  type("Confirm Password", "abd");
  fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

  expect(
    await screen.findByText("Password must be at least 8 characters")
  ).toBeInTheDocument();
  expect(screen.getByText("Passwords don't match")).toBeInTheDocument();
  expect(
    screen.getByText("Full name must be at least 2 characters")
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Password")).toBeInvalid();
  expect(signUp).not.toHaveBeenCalled();
});

it("explains why sign-in was not sent", async () => {
  renderForm("signin");
  type("Email", "cook@example.test");
  type("Password", "123");
  fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

  expect(
    await screen.findByText("Password must be at least 6 characters")
  ).toBeInTheDocument();
  expect(signIn).not.toHaveBeenCalled();
});
