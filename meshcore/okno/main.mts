// The window of `mesh okno` (okno.mts starts it with the page's address in MESH_OKNO_URL): Electron, as T3 is.
// The name is the window class Hyprland matches (karchi-mesh-chat, KarchiOS rules.lua) and mesh auto looks for.
// Links in messages open in the browser; the window itself never leaves the page.
import { BrowserWindow, app, nativeTheme, shell } from "electron";

app.setName("karchi-mesh-chat");
nativeTheme.themeSource = "light"; // as T3 on x270; the system theme may be dark
const url = process.env.MESH_OKNO_URL;
if (!url) { console.error("mesh okno: spúšťa ma `mesh okno`"); app.exit(1); }

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1240, height: 780, minWidth: 420, minHeight: 360,
    title: "T3 cez mesh",
    backgroundColor: "#f3f6f3",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/.test(target)) void shell.openExternal(target);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, target) => { if (!target.startsWith(url!)) e.preventDefault(); });
  void win.loadURL(url!);
});
app.on("window-all-closed", () => app.quit());
