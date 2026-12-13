// The part of Electron's API main.mts uses (the system's electron on x270 has no npm types here).
declare module "electron" {
  type Event = { preventDefault(): void };
  export class BrowserWindow {
    constructor(options: Record<string, unknown>);
    setMenuBarVisibility(visible: boolean): void;
    loadURL(url: string): Promise<void>;
    webContents: {
      setWindowOpenHandler(handler: (details: { url: string }) => { action: "deny" | "allow" }): void;
      on(event: "will-navigate", listener: (e: Event, url: string) => void): void;
    };
  }
  export const app: {
    setName(name: string): void;
    whenReady(): Promise<void>;
    on(event: "window-all-closed", listener: () => void): void;
    exit(code: number): void;
    quit(): void;
  };
  export const nativeTheme: { themeSource: "system" | "light" | "dark" };
  export const shell: { openExternal(url: string): Promise<void> };
}
