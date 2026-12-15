import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IpcChannel, type EaselBridge, type OpenedFile, type OpenProject } from '../shared/ipc';

/** Listens to a channel. Returns a function that stops listening. */
function subscribe<T>(channel: string, listener: (message: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, message: T): void => listener(message);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const bridge: EaselBridge = {
  getProject: () => ipcRenderer.invoke(IpcChannel.GetProject) as Promise<OpenProject | null>,
  onProjectChanged: (listener) => subscribe(IpcChannel.ProjectChanged, listener),
  openScene: () => ipcRenderer.invoke(IpcChannel.OpenScene) as Promise<OpenedFile | null>,
  saveScene: (path, contents) =>
    ipcRenderer.invoke(IpcChannel.SaveScene, path, contents) as Promise<void>,
  saveSceneAs: (suggestedName, contents) =>
    ipcRenderer.invoke(IpcChannel.SaveSceneAs, suggestedName, contents) as Promise<string | null>,
  setDocumentState: (state) => ipcRenderer.send(IpcChannel.SetDocumentState, state),
  setAltMenuSuppressed: (suppressed) =>
    ipcRenderer.send(IpcChannel.SetAltMenuSuppressed, suppressed === true),
  confirmDiscard: () => ipcRenderer.invoke(IpcChannel.ConfirmDiscard) as Promise<boolean>,
  onMenuCommand: (listener) => subscribe(IpcChannel.MenuCommand, listener),
};

contextBridge.exposeInMainWorld('easel', bridge);
