'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('api', {
  providers: () => call('providers'),
  overview: p => call('overview', p),
  save: (p, name) => call('save', p, name),
  dedupePlan: p => call('dedupe-plan', p),
  dedupe: p => call('dedupe', p),
  use: (p, name) => call('use', p, name),
  sync: p => call('sync', p),
  rename: (p, a, b) => call('rename', p, a, b),
  remove: (p, name) => call('remove', p, name),
  launch: (p, name, parallel) => call('launch', p, name, !!parallel),
  loginStart: (p, opts) => call('login-start', p, opts),
  healthCheck: (p, name) => call('health-check', p, name),
  appInfo: () => call('app-info'),
  cliInfo: p => call('cli-info', p),
  diagnostics: () => call('diagnostics'),
  copyText: text => call('copy-text', text),
  saveText: (text, lang) => call('save-text', text, lang),
  loginStatus: (p, id) => call('login-status', p, id),
  loginSave: (p, id, name, relogin) => call('login-save', p, id, name, relogin),
  loginCancel: (p, id) => call('login-cancel', p, id),
  uiExport: lang => call('ui-export', lang),
  uiImportPick: lang => call('ui-import-pick', lang),
  uiImportApply: (id, setStatusLine) => call('ui-import-apply', id, setStatusLine),
});
