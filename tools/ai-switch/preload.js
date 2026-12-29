'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('api', {
  providers: () => call('providers'),
  overview: p => call('overview', p),
  save: (p, name) => call('save', p, name),
  use: (p, name) => call('use', p, name),
  sync: p => call('sync', p),
  rename: (p, a, b) => call('rename', p, a, b),
  remove: (p, name) => call('remove', p, name),
  launch: (p, name, parallel) => call('launch', p, name, !!parallel),
  uiExport: () => call('ui-export'),
  uiImport: () => call('ui-import'),
});
