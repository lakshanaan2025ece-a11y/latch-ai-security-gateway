import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserApp } from "../apps/browser/BrowserApp";

describe("Browser preview", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps site security unassessed and supports address navigation and history", () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Backend unavailable")));
    render(<BrowserApp windowId="browser-test" />);

    expect(screen.getByRole("heading", { name: "A quieter place to browse." })).toBeInTheDocument();
    expect(screen.getByText("NOT ASSESSED")).toBeInTheDocument();

    const address = screen.getByRole("textbox", { name: "Search or enter a website address" });
    fireEvent.change(address, { target: { value: "example.com" } });
    fireEvent.submit(address.closest("form")!);

    expect(screen.getByRole("heading", { name: "example.com" })).toBeInTheDocument();
    expect(screen.getByText("Site security: Not assessed")).toBeInTheDocument();
    expect(address).toHaveValue("https://example.com/");

    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(screen.getByRole("heading", { name: "A quieter place to browse." })).toBeInTheDocument();
  });
});
