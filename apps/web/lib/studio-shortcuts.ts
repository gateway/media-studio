export type StudioShortcutAction =
  | "open-graph"
  | "open-projects"
  | "open-presets"
  | "open-settings"
  | "open-library"
  | "toggle-composer"
  | null;

const studioShortcutActions = new Map<string, NonNullable<StudioShortcutAction>>([
  ["g", "open-projects"],
  ["n", "open-graph"],
  ["p", "open-presets"],
  ["s", "open-settings"],
  ["i", "open-library"],
  ["c", "toggle-composer"],
]);

export function resolveStudioShortcutAction({
  key,
  hasModifier,
  typing,
  overlayOpen,
}: {
  key: string;
  hasModifier: boolean;
  typing: boolean;
  overlayOpen: boolean;
}): StudioShortcutAction {
  if (hasModifier || typing || overlayOpen) {
    return null;
  }
  return studioShortcutActions.get(key.toLowerCase()) ?? null;
}
