// Tells the game about the desktop app that it runs in, as `globalThis.easelApp`. A web build has none.
const { contextBridge } = require('electron');

const NAME = '--easel-app=';
const text = process.argv.find((argument) => argument.startsWith(NAME)).slice(NAME.length);
contextBridge.exposeInMainWorld('easelApp', JSON.parse(decodeURIComponent(text)));
