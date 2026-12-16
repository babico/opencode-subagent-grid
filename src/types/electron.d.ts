declare module "electron" {
  export interface WebContents {
    readonly id: number
    send(channel: string, ...args: unknown[]): void
    executeJavaScript(code: string): Promise<any>
    on(event: string, listener: (...args: any[]) => void): this
    once(event: string, listener: (...args: any[]) => void): this
    setWindowOpenHandler(handler: (details: any) => { action: "deny" | "allow" }): void
  }

  export interface BrowserWindowConstructorOptions {
    width?: number
    height?: number
    minWidth?: number
    minHeight?: number
    title?: string
    show?: boolean
    backgroundColor?: string
    webPreferences?: {
      preload?: string
      contextIsolation?: boolean
      sandbox?: boolean
      nodeIntegration?: boolean
      webSecurity?: boolean
      webviewTag?: boolean
      allowRunningInsecureContent?: boolean
      spellcheck?: boolean
    }
  }

  export class BrowserWindow {
    constructor(options?: BrowserWindowConstructorOptions)
    readonly id: number
    readonly webContents: WebContents
    loadFile(filePath: string): Promise<void>
    once(event: string, listener: (...args: any[]) => void): this
    on(event: string, listener: (...args: any[]) => void): this
    show(): void
    focus(): void
    isDestroyed(): boolean
    destroy(): void
  }

  export interface IpcMainEvent {
    readonly sender: WebContents
  }

  export interface IpcMain {
    on(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void): this
    removeListener(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void): this
  }

  export const ipcMain: IpcMain

  export const app: {
    getPath(name: string): string
  }

  export const contextBridge: {
    exposeInMainWorld(key: string, api: unknown): void
  }

  export const ipcRenderer: {
    on(channel: string, listener: (event: unknown, ...args: any[]) => void): void
    removeListener(channel: string, listener: (event: unknown, ...args: any[]) => void): void
    send(channel: string, ...args: unknown[]): void
  }
}

declare const __dirname: string
