// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const auth = vi.hoisted(() => ({
  status: "signed_out" as "signed_out" | "owner",
  signIn: vi.fn(),
}));

vi.mock("../src/context/AuthContext", () => ({
  useAuth: () => auth,
}));

import { LoginPage } from "../src/components/auth/LoginPage";

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={["/login"]}>
      <LoginPage />
    </MemoryRouter>,
  );
}

describe("LoginPage interaction", () => {
  beforeEach(() => {
    auth.status = "signed_out";
    auth.signIn.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders exactly one password field and no email field", () => {
    renderLogin();
    const inputs = document.querySelectorAll("input");
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toHaveAttribute("type", "password");
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("toggles password visibility", () => {
    renderLogin();
    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: /show password/i }));
    expect(input).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: /hide password/i }));
    expect(input).toHaveAttribute("type", "password");
  });

  it("submits the password and shows a loading state", async () => {
    let resolveSignIn: () => void = () => undefined;
    auth.signIn.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveSignIn = resolve;
        }),
    );

    renderLogin();
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "a long owner password" },
    });
    fireEvent.click(screen.getByRole("button", { name: /enter workspace/i }));

    expect(auth.signIn).toHaveBeenCalledWith("a long owner password");
    expect(screen.getByRole("button", { name: /signing in/i })).toBeDisabled();

    resolveSignIn();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /enter workspace/i })).toBeEnabled(),
    );
  });

  it("shows a clear error and clears the password on failure", async () => {
    auth.signIn.mockRejectedValue(new Error("Incorrect password."));

    renderLogin();
    const input = screen.getByLabelText("Password");
    fireEvent.change(input, { target: { value: "wrong password" } });
    fireEvent.click(screen.getByRole("button", { name: /enter workspace/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect password.");
    expect(input).toHaveValue("");
  });

  it("does not call the server when the password is empty", () => {
    renderLogin();
    fireEvent.click(screen.getByRole("button", { name: /enter workspace/i }));
    expect(auth.signIn).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Password")).toBeRequired();
  });
});
