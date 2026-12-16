const { contextBridge, ipcRenderer } = require("electron")

const STATE_CHANNEL = "opencode-subagent-grid:state"
const READY_CHANNEL = "opencode-subagent-grid:ready"

contextBridge.exposeInMainWorld("subagentGrid", {
  onState(callback) {
    const listener = (_event, state) => callback(state)
    ipcRenderer.on(STATE_CHANNEL, listener)
    return () => ipcRenderer.removeListener(STATE_CHANNEL, listener)
  },
  ready() {
    ipcRenderer.send(READY_CHANNEL)
  },
})
