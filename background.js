/* Data Engineer Toolkit - service worker: right-click "Open in toolkit". */
'use strict';
importScripts('lib/tools.js');

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'de-open', title: 'Open “%s” in Data Engineer Toolkit', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'de-tab', title: 'Open Data Engineer Toolkit', contexts: ['action'] });
  });
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === 'de-open' && info.selectionText) {
    const text = info.selectionText.trim();
    await chrome.storage.local.set({ pending: { text, tool: self.Tools.detect(text) || 'decode', at: Date.now() } });
  }
  await chrome.tabs.create({ url: chrome.runtime.getURL('pages/toolkit.html') });
});
