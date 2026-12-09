// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioHeaderChrome } from "@/components/studio/studio-header-chrome";

afterEach(cleanup);

function renderHeader(
  overrides: Partial<ComponentProps<typeof StudioHeaderChrome>> = {},
) {
  const callbacks = {
    onGalleryModelFilterChange: vi.fn(),
    onActivateGalleryKindFilter: vi.fn(),
    onToggleFavoritesFilter: vi.fn(),
    onOpenStudio: vi.fn(),
    onOpenGraph: vi.fn(),
    onOpenProjects: vi.fn(),
    onOpenProjectWorkspace: vi.fn(),
    onOpenPresets: vi.fn(),
    onOpenLibrary: vi.fn(),
    onOpenSettings: vi.fn(),
  };
  render(
    <StudioHeaderChrome
      immersive
      apiHealthy
      galleryModelFilter="all"
      models={[]}
      favoritesOnly={false}
      galleryKindFilter="all"
      {...callbacks}
      {...overrides}
    />,
  );
  return callbacks;
}

describe("StudioHeaderChrome", () => {
  it("uses the same filter actions from the All media menu and returns keyboard focus", () => {
    const callbacks = renderHeader();
    const filters = within(
      screen.getByRole("navigation", { name: "Studio navigation" }),
    );
    const trigger = filters.getByRole("button", { name: "All media" });
    fireEvent.click(trigger);
    expect(
      filters.getByRole("button", { name: "All media", pressed: true }),
    ).toBeTruthy();
    const images = filters.getByRole("button", {
      name: "Images",
      pressed: false,
    });
    images.focus();
    fireEvent.keyDown(images, { key: "Escape" });
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    fireEvent.click(filters.getByRole("button", { name: "Videos" }));
    expect(
      callbacks.onActivateGalleryKindFilter,
    ).toHaveBeenCalledExactlyOnceWith("video");

    fireEvent.click(trigger);
    fireEvent.click(filters.getByRole("button", { name: "Favorites" }));
    expect(callbacks.onToggleFavoritesFilter).toHaveBeenCalledTimes(1);
  });

  it("groups the existing library actions without duplicating Projects", () => {
    const callbacks = renderHeader();
    const library = screen.getByRole("button", { name: "Library" });
    fireEvent.click(library);
    expect(screen.getAllByRole("button", { name: "Projects" })).toHaveLength(1);
    const presets = screen.getByRole("button", { name: "Media Presets" });
    expect(presets.hasAttribute("aria-pressed")).toBe(false);
    fireEvent.click(presets);
    fireEvent.click(library);
    fireEvent.click(screen.getByRole("button", { name: "Reference library" }));
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    const desktopGraph = screen.getByRole("button", { name: "Graph" });
    expect(desktopGraph.hasAttribute("disabled")).toBe(false);
    fireEvent.click(desktopGraph);
    expect(callbacks.onOpenPresets).toHaveBeenCalledTimes(1);
    expect(callbacks.onOpenLibrary).toHaveBeenCalledTimes(1);
    expect(callbacks.onOpenProjects).toHaveBeenCalledTimes(1);
    expect(callbacks.onOpenGraph).toHaveBeenCalledTimes(1);
  });

  it("shows the live balance and keeps project selection and exit scoped to the current project", () => {
    const callbacks = renderHeader({
      project: { project_id: "project-7", name: "A working project" },
      remainingCredits: 1066.6,
    });
    expect(screen.getByText("1,066.6 credits")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Open project A working project" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Exit project workspace" }),
    );
    expect(callbacks.onOpenProjectWorkspace.mock.calls).toEqual([
      ["project-7"],
      [null],
    ]);
  });
});

describe("mobile Studio navigation", () => {
  it.each([
    ["Open project A working project", "project-7"],
    ["Exit project workspace", null],
  ] as const)("preserves %s from the mobile sheet", (label, projectId) => {
    const callbacks = renderHeader({
      project: { project_id: "project-7", name: "A working project" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const sheet = within(screen.getByRole("dialog", { name: "Menu" }));
    expect(sheet.getByText("Current project")).toBeTruthy();
    expect(sheet.getByText("A working project")).toBeTruthy();
    expect(sheet.getByText("Exit project")).toBeTruthy();
    fireEvent.click(sheet.getByRole("button", { name: label }));
    expect(callbacks.onOpenProjectWorkspace).toHaveBeenCalledExactlyOnceWith(
      projectId,
    );
    expect(callbacks.onOpenStudio).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
  });

  it("keeps project controls absent from the global gallery menu", () => {
    renderHeader();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const sheet = within(screen.getByRole("dialog", { name: "Menu" }));
    expect(sheet.queryByText("Current project")).toBeNull();
    expect(
      sheet.queryByRole("button", { name: "Exit project workspace" }),
    ).toBeNull();
  });

  it.each([
    ["Studio", "onOpenStudio"],
    ["Projects", "onOpenProjects"],
    ["Reference library", "onOpenLibrary"],
    ["Media presets", "onOpenPresets"],
    ["Settings", "onOpenSettings"],
  ] as const)("opens %s directly and dismisses the sheet", (label, action) => {
    const callbacks = renderHeader({ remainingCredits: 176.6 });
    const trigger = screen.getByRole("button", {
      name: "Menu",
      expanded: false,
    });
    trigger.focus();
    fireEvent.click(trigger);
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(document.activeElement).toBe(sheet);
    expect(within(sheet).getByText("176.6 credits")).toBeTruthy();
    expect(
      within(sheet)
        .getByRole("button", { name: "Studio" })
        .getAttribute("aria-current"),
    ).toBe("page");
    fireEvent.click(within(sheet).getByRole("button", { name: label }));
    expect(callbacks[action]).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("shows Graph as Desktop only without navigating or closing the mobile sheet", () => {
    const callbacks = renderHeader();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    const graph = within(sheet).getByRole("button", {
      name: "Graph Desktop only",
    });
    expect(graph.hasAttribute("disabled")).toBe(true);
    expect(within(graph).getByText("Desktop only")).toBeTruthy();
    fireEvent.click(graph);
    expect(callbacks.onOpenGraph).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Menu" })).toBe(sheet);
    expect(
      screen.getByRole("button", { name: "Menu", expanded: true }),
    ).toBeTruthy();
  });

  it("contains keyboard focus and restores it after Escape, close and backdrop dismissal", () => {
    renderHeader();
    const trigger = screen.getByRole("button", { name: "Menu" });
    for (const dismiss of ["escape", "close", "backdrop"]) {
      trigger.focus();
      fireEvent.click(trigger);
      const sheet = screen.getByRole("dialog", { name: "Menu" });
      const close = within(sheet).getByRole("button", { name: "Close menu" });
      const settings = within(sheet).getByRole("button", { name: "Settings" });
      fireEvent.keyDown(sheet, { key: "Tab" });
      expect(document.activeElement).toBe(close);
      fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(settings);
      fireEvent.keyDown(settings, { key: "Tab" });
      expect(document.activeElement).toBe(close);
      if (dismiss === "escape") fireEvent.keyDown(close, { key: "Escape" });
      else if (dismiss === "close") fireEvent.click(close);
      else fireEvent.click(sheet.parentElement!);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    }
  });

  it("keeps gallery filters directly available and uses the existing actions", () => {
    const callbacks = renderHeader({ favoritesOnly: true });
    const filters = within(
      screen.getByRole("navigation", { name: "Gallery filters" }),
    );
    expect(
      filters.getByRole("button", { name: "Favorites", pressed: true }),
    ).toBeTruthy();
    for (const label of ["All", "Images", "Videos", "Favorites"]) {
      fireEvent.click(filters.getByRole("button", { name: label }));
    }
    expect(callbacks.onActivateGalleryKindFilter.mock.calls).toEqual([
      ["all"],
      ["image"],
      ["video"],
    ]);
    expect(callbacks.onToggleFavoritesFilter).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
