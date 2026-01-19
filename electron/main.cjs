// /electron/main.cjs
const { app, BrowserWindow } = require("electron");
const path = require("path");

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    backgroundColor: "#0a0a0a",
    show: false,
    webPreferences: {
      // Keep it simple for now:
      // (Later we can add preload + security tightening)
      contextIsolation: true
    }
  });

  // Show when ready (prevents white flash)
  mainWindow.once("ready-to-show", () => mainWindow.show());

  // DEV: load Vite server. PROD: load built index.html
  if (!app.isPackaged) {
    mainWindow.loadURL("http://localhost:5173");
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    // When packaged, Vite build output is in /dist
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});