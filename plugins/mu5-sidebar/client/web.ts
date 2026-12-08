import { Linking, Platform } from "react-native";

// Typechecked without the DOM library. Declare only what this module uses.
declare const window: {
  history: { pushState(state: unknown, title: string, url: string): void };
  dispatchEvent(event: unknown): boolean;
};
declare const PopStateEvent: new (type: string, init?: { state?: unknown }) => unknown;

/**
 * Navigates the Paseo app to one of its own routes. The plugin SDK has no API for app routes such
 * as project settings, so on web/desktop this pushes the URL and lets the router react to popstate;
 * on native it opens the app's deep link.
 */
export async function openAppRoute(path: string): Promise<void> {
  if (Platform.OS === "web") {
    window.history.pushState({}, "", path);
    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
    return;
  }
  await Linking.openURL(`paseo://${path.replace(/^\//, "")}`);
}

export function projectSettingsRoute(serverId: string, projectId: string): string {
  return `/settings/hosts/${encodeURIComponent(serverId)}/projects/${encodeURIComponent(projectId)}`;
}
