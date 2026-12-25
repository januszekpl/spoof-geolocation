const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The two isolated scripts share only a DOM event target.
function page(data) {
  const document = {documentElement: new EventTarget(), readyState: 'complete'};
  const navigator = {permissions: {query() {}}};
  const chrome = {
    storage: {local: {get: async defaults => ({...defaults, ...data})}},
    runtime: {
      sendMessage(message, callback) {
        if (message.method === 'open-prompt') {
          this.lastError = 'User declined';
          callback();
        }
      }
    }
  };
  for (const file of ['protected.js', 'unprotected.js']) {
    const source = fs.readFileSync(path.join(__dirname, '../v3/data', file), 'utf8');
    const context = {document, location: {href: 'https://example.org/'}, Event, CustomEvent};
    context.window = context;
    context.top = context;
    vm.runInNewContext(source, {...context, ...(file === 'protected.js' ? {chrome} : {navigator})});
  }
  return {
    root: document.documentElement,
    read: () => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject))
  };
}

test('new page requests use the latest position, including 0 and -1, without disclosing the route', async () => {
  const data = {randomize: 0.1, travel: {status: 'running', destination: {latitude: 10, longitude: 20}}};
  const {root, read} = page(data);
  root.addEventListener('sp-response-geo-data', e => assert.equal('travel' in e.detail, false));
  for (const position of [{latitude: 0, longitude: -1}, {latitude: -1, longitude: -1},
    {latitude: 12.345678, longitude: 23.456789}]) {
    Object.assign(data, position);
    data.travel.position = position;
    const {coords} = await read();
    assert.equal(coords.latitude, position.latitude);
    assert.equal(coords.longitude, position.longitude);
  }
});

test('reset and disabled sharing still withhold the position', async () => {
  await assert.rejects(page({latitude: -1, longitude: -1}).read(), /Position unavailable/);
  await assert.rejects(page({latitude: 50, longitude: 20, enabled: false}).read(), /Position unavailable/);
});
