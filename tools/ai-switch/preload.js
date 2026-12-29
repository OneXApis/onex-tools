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
  remove: (p, name, lang) => call('remove', p, name, lang),
  launch: (p, name, parallel) => call('launch', p, name, !!parallel),
  loginStart: p => call('login-start', p),
  loginStatus: (p, id) => call('login-status', p, id),
  loginSave: (p, id, name) => call('login-save', p, id, name),
  loginCancel: (p, id) => call('login-cancel', p, id),
  uiExport: lang => call('ui-export', lang),
  uiImport: lang => call('ui-import', lang),
});
