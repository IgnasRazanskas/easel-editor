import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IpcChannel, type EaselBridge, type MenuCommand, type OpenedFile } from '../shared/ipc';

const bridge: EaselBridge = {
  openScene: () => ipcRenderer.invoke(IpcChannel.OpenScene) as Promise<OpenedFile | null>,
  saveScene: (path, contents) =>
    ipcRenderer.invoke(IpcChannel.SaveScene, path, contents) as Promise<void>,
  saveSceneAs: (suggestedName, contents) =>
    ipcRenderer.invoke(IpcChannel.SaveSceneAs, suggestedName, contents) as Promise<string | null>,
  setDocumentState: (state) => ipcRenderer.send(IpcChannel.SetDocumentState, state),
  setAltMenuSuppressed: (suppressed) =>
    ipcRenderer.send(IpcChannel.SetAltMenuSuppressed, suppressed === true),
  confirmDiscard: () => ipcRenderer.invoke(IpcChannel.ConfirmDiscard) as Promise<boolean>,
  onMenuCommand: (listener) => {
    const handler = (_event: IpcRendererEvent, command: MenuCommand): void => listener(command);
    ipcRenderer.on(IpcChannel.MenuCommand, handler);
    return () => ipcRenderer.removeListener(IpcChannel.MenuCommand, handler);
  },
};

contextBridge.exposeInMainWorld('easel', bridge);
