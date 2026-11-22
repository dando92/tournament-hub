export type PoolPanelView = "matches" | "standings";

const STORAGE_KEY = "pool_panel_view";

export function readPoolPanelView(): PoolPanelView {
  try {
    return localStorage.getItem(STORAGE_KEY) === "standings" ? "standings" : "matches";
  } catch {
    return "matches";
  }
}

export function writePoolPanelView(view: PoolPanelView): void {
  try {
    localStorage.setItem(STORAGE_KEY, view);
  } catch {
    // Storage can be unavailable; the choice is a convenience, not state.
  }
}
