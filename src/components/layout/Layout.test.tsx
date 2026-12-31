import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { Layout } from "./Layout";

vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => ({ signOut: vi.fn(), user: { email: "cook@example.test" } }),
}));

const drawer = () =>
  screen.getByLabelText("Sidebar navigation").parentElement as HTMLElement;

function renderLayout() {
  render(
    <MemoryRouter>
      <Layout>Page</Layout>
    </MemoryRouter>
  );
}

it("keeps the mobile sidebar closed until the menu is opened", () => {
  renderLayout();
  expect(drawer()).toHaveClass("invisible", "-translate-x-full");

  fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
  expect(drawer()).toHaveClass("translate-x-0");
  expect(drawer()).not.toHaveClass("invisible");
});

it.each(["Close menu", "Close sidebar"])("closes with %s", (label) => {
  renderLayout();
  fireEvent.click(screen.getByLabelText("Open menu"));
  fireEvent.click(screen.getByLabelText(label));
  expect(drawer()).toHaveClass("invisible", "-translate-x-full");
});

it("closes after choosing a page", () => {
  renderLayout();
  fireEvent.click(screen.getByLabelText("Open menu"));
  fireEvent.click(screen.getByText("Pantry"));
  expect(drawer()).toHaveClass("invisible", "-translate-x-full");
});

it("lets Tab leave the sidebar while the drawer is closed", () => {
  renderLayout();
  const settings = screen.getByRole("link", { name: "Settings" });
  settings.focus();
  // fireEvent returns false when a handler called preventDefault.
  expect(fireEvent.keyDown(settings, { key: "Tab" })).toBe(true);
});

it("keeps Tab inside the drawer while it is open", () => {
  renderLayout();
  fireEvent.click(screen.getByLabelText("Open menu"));
  const settings = screen.getByRole("link", { name: "Settings" });
  settings.focus();
  expect(fireEvent.keyDown(settings, { key: "Tab" })).toBe(false);
  expect(screen.getByLabelText("Close menu")).toHaveFocus();
});
