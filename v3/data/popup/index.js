/* global watchLocation */
const isFF = navigator.userAgent.includes('Firefox');

const state = active => {
  if (active) {
    self.power.classList.add('on');
    self.power.classList.remove('off');
  }
  else {
    self.power.classList.add('off');
    self.power.classList.remove('on');
  }
};

watchLocation(({active, enabled}, position) => {
  state(active);
  self.enabled.checked = enabled;
  self.geo.textContent = position ? `[${position}]` : 'Will be asked';
});

self.power.onclick = () => {
  const active = self.power.classList.contains('on') === false;
  chrome.storage.local.set({
    active
  });
  state(active);
};

self.refresh.onclick = async () => {
  const [tab] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true
  });
  if (tab) {
    chrome.tabs.reload(tab.id);
  }
};

self.reset.onclick = async () => {
  if (isFF) { // Firefox issue
    document.body.style.width = '500px';
  }

  if (confirm('Are you sure you want to reset the current geolocation?')) {
    await chrome.storage.local.set({
      latitude: -1,
      longitude: -1
    });
    self.geo.textContent = 'Will be asked';
  }

  if (isFF) {
    document.body.style.width = '200px';
  }
};

self.enabled.onchange = e => chrome.storage.local.set({
  enabled: e.target.checked
});

document.getElementById('travel').onclick = async () => {
  const url = chrome.runtime.getURL('data/travel/index.html');
  const [existing] = await chrome.runtime.getContexts?.({documentUrls: [url]}) || [];
  if (existing) {
    await chrome.windows.update(existing.windowId, {focused: true});
    await chrome.tabs.update(existing.tabId, {active: true});
  }
  else {
    await chrome.windows.create({url, type: 'popup', width: 510, height: 620});
  }
  window.close();
};
