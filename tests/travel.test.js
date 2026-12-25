const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {setImmediate: flush} = require('node:timers/promises');

const options = {
  start: {latitude: 52.229676, longitude: 21.012229},
  destination: {latitude: 50.064650, longitude: 19.944980},
  speedKmh: 80
};

// Load the actual classic worker scripts with a controllable clock and Chrome APIs.
function worker(data = {}, now = 1000000) {
  const alarms = new Map();
  const unused = {addListener() {}};
  const changes = [];
  let onAlarm, onMessage;
  const chrome = {
    runtime: {
      id: 'test',
      getURL: file => 'chrome-extension://test/' + file,
      onMessage: {addListener: listener => onMessage = listener},
      onInstalled: unused, onStartup: unused
    },
    action: {onClicked: unused},
    contextMenus: {onClicked: unused, update: async () => {}},
    commands: {onCommand: unused},
    storage: {
      local: {
        async get(defaults) {
          return structuredClone({...defaults, ...data});
        },
        async set(values) {
          Object.assign(data, structuredClone(values));
        },
        async remove(key) {
          delete data[key];
        }
      },
      onChanged: {addListener: listener => changes.push(listener)}
    },
    alarms: {
      onAlarm: {addListener: listener => onAlarm = listener},
      async create(name, {when}) {
        alarms.set(name, {name, scheduledTime: when});
      },
      async get(name) {
        return alarms.get(name);
      },
      async clear(name) {
        return alarms.delete(name);
      }
    }
  };
  const context = vm.createContext({chrome, console, navigator: {webdriver: true}, Date: {now: () => now}});
  context.self = context;
  context.importScripts = (...files) => {
    for (const file of files) {
      vm.runInContext(fs.readFileSync(path.join(__dirname, '../v3', file), 'utf8'), context, {filename: file});
    }
  };
  context.importScripts('worker.js');
  return {
    travel: context.travel, data, alarms,
    send(command, options, url = chrome.runtime.getURL('data/travel/index.html')) {
      return new Promise(resolve => {
        const pending = onMessage({method: 'travel', command, options}, {id: 'test', url}, resolve);
        if (!pending) {
          resolve();
        }
      });
    },
    advance(ms) {
      now += ms;
    },
    async fire() {
      alarms.delete('travel-update');
      onAlarm({name: 'travel-update'});
      await flush();
    },
    async manual(position) {
      Object.assign(data, position);
      for (const listener of changes) {
        listener({latitude: {newValue: data.latitude}, longitude: {newValue: data.longitude}}, 'local');
      }
      await flush();
    }
  };
}

test('the travel window can control the same trip as the console', async () => {
  const w = worker();
  assert.ok((await w.send('start', {...options, intervalMinutes: 0.5})).ok);
  assert.equal(w.data.travel.intervalMinutes, 0.5);
  assert.ok((await w.send('pause')).ok);
  assert.equal(w.data.travel.status, 'paused');
  assert.ok((await w.send('resume')).ok);
  assert.equal(w.data.travel.status, 'running');
  assert.ok((await w.send('stop')).ok);
  assert.equal(w.data.travel, undefined);
  assert.equal(w.alarms.size, 0);
});

test('travel commands reject unrelated senders, invalid parameters and unknown actions', async () => {
  const w = worker();
  assert.equal(await w.send('start', options, 'https://example.org/'), undefined);
  assert.match((await w.send('start', {...options, speedKmh: 0})).error, /Speed/);
  assert.match((await w.send('restore')).error, /Unknown/);
  assert.equal(w.data.travel, undefined);
  assert.equal(w.alarms.size, 0);
});

test('default interval is 30 minutes and starting preserves user preferences', async () => {
  const prefs = {enabled: false, history: [[1, 2, 'Home']], bypass: ['example.org']};
  const {travel, data, alarms} = worker(structuredClone(prefs));
  const trip = await travel.start(options);
  assert.equal(alarms.get('travel-update').scheduledTime, trip.startedAt + 1800000);
  const {travel: saved, ...rest} = data;
  assert.equal(saved.status, 'running');
  assert.deepEqual(rest, {...prefs, ...options.start});
});

test('delayed alarm catches up and the next alarm stays on schedule', async () => {
  const w = worker();
  const trip = await w.travel.start({...options, intervalMinutes: 0.5});
  w.advance(75000);
  await w.fire();
  assert.ok(w.data.latitude < options.start.latitude);
  assert.equal(w.alarms.size, 1);
  assert.equal(w.alarms.get('travel-update').scheduledTime, trip.startedAt + 90000);
  assert.equal(w.data.travel.lastUpdatedAt, trip.startedAt + 75000);
});

test('arrival before first interval lands exactly at destination and clears alarm', async () => {
  const w = worker();
  const trip = await w.travel.start({...options, destination: {latitude: 52.24, longitude: 21.01}});
  assert.equal(w.alarms.get('travel-update').scheduledTime, trip.startedAt + trip.durationMs);
  w.advance(trip.durationMs);
  await w.fire();
  assert.equal(w.data.travel.status, 'completed');
  assert.equal(w.data.latitude, 52.24);
  assert.equal(w.data.longitude, 21.01);
  assert.equal(w.alarms.size, 0);
});

test('pause excludes time spent paused and stop survives a stale alarm', async () => {
  const w = worker();
  const trip = await w.travel.start({...options, intervalMinutes: 1});
  w.advance(15000);
  await w.travel.pause();
  assert.equal(w.alarms.size, 0);
  const paused = w.data.latitude;
  w.advance(600000);
  await w.travel.resume();
  assert.equal(w.data.latitude, paused);
  assert.equal(w.data.travel.nextUpdateAt, trip.startedAt + 660000);
  await w.travel.stop();
  w.advance(900000);
  await w.fire();
  assert.equal(w.data.travel, undefined);
  assert.equal(w.data.latitude, paused);
  assert.equal(w.alarms.size, 0);
});

test('worker restart restores missing alarm and accounts for elapsed time', async () => {
  const w = worker();
  const trip = await w.travel.start(options);
  const early = worker(structuredClone(w.data), trip.startedAt + 1000);
  const late = worker(structuredClone(w.data), trip.startedAt + 3600000);
  await flush();
  assert.equal(early.alarms.get('travel-update').scheduledTime, trip.nextUpdateAt);
  assert.equal(early.data.latitude, options.start.latitude);
  assert.ok(late.data.latitude < options.start.latitude);
  assert.equal(late.data.travel.nextUpdateAt, trip.startedAt + 5400000);
});

test('manual reset wins over an active trip', async () => {
  const w = worker();
  await w.travel.start(options);
  await w.manual({latitude: -1, longitude: -1});
  assert.equal(w.alarms.size, 0);
  assert.deepEqual(w.data, {latitude: -1, longitude: -1});
});

test('switching off pauses the trip and prevents a new start until enabled', async () => {
  const w = worker();
  await w.travel.start(options);
  w.data.active = false;
  await w.travel.restore();
  assert.equal(w.data.travel.status, 'paused');
  assert.equal(w.alarms.size, 0);
  await assert.rejects(w.travel.start(options), /Enable the extension/);
  w.data.active = true;
  await w.travel.restore();
  assert.equal(w.data.travel.status, 'paused');
  await w.travel.resume();
  assert.equal(w.alarms.size, 1);
});

test('zero distance completes immediately, replacing the previous alarm', async () => {
  const w = worker();
  await w.travel.start(options);
  await w.travel.start({...options, destination: options.start});
  assert.equal(w.alarms.size, 0);
  assert.equal(w.data.travel.status, 'completed');
  assert.deepEqual(w.data.travel.position, options.start);
});

test('invalid input does not replace an active trip and concurrent commands are ordered', async () => {
  const w = worker();
  await w.travel.start(options);
  for (const intervalMinutes of [0, -1, 0.1, NaN, Infinity, '1']) {
    await assert.rejects(w.travel.start({...options, intervalMinutes}), /Interval/);
  }
  assert.equal(w.data.travel.intervalMinutes, 30);
  await Promise.all([w.travel.start(options), w.travel.stop()]);
  assert.equal(w.alarms.size, 0);
  assert.equal(w.data.travel, undefined);
});

const shortRoute = {
  start: {latitude: 50, longitude: 10},
  waypoints: [{latitude: 50.01, longitude: 10, name: 'Middle', stopMinutes: 1}],
  destination: {latitude: 50.02, longitude: 10},
  speedKmh: 90
};

test('alarms visit each waypoint between regular updates, including a pause during a stop', async () => {
  const w = worker();
  const trip = await w.travel.start(shortRoute);
  const [first, last] = trip.legs;
  assert.equal(trip.nextUpdateAt, trip.startedAt + first.arrival);
  w.advance(first.arrival);
  await w.fire();
  assert.deepEqual(w.data.travel.position, {latitude: 50.01, longitude: 10});
  assert.equal(w.data.travel.nextUpdateAt, trip.startedAt + last.departure);
  w.advance(10000);
  await w.travel.pause();
  w.advance(90000);
  await w.travel.resume();
  assert.equal(w.data.travel.nextUpdateAt, trip.startedAt + last.departure + 90000);
  w.advance(50000);
  await w.fire();
  assert.equal(w.data.travel.nextUpdateAt, trip.startedAt + last.arrival + 90000);
  w.advance(last.durationMs);
  await w.fire();
  assert.equal(w.data.travel.status, 'completed');
  assert.deepEqual(w.data.travel.position, shortRoute.destination);
  assert.equal(w.alarms.size, 0);
});

test('a slightly late alarm still publishes the exact waypoint with no stop', async () => {
  const w = worker();
  const trip = await w.travel.start({...shortRoute, waypoints: [{latitude: 50.01, longitude: 10}]});
  w.advance(trip.legs[0].arrival + 23);
  await w.fire();
  assert.equal(w.data.latitude, 50.01);
  assert.equal(w.data.travel.nextUpdateAt, trip.startedAt + trip.durationMs);
});

test('a loop survives a worker restart after several laps and stops on command', async () => {
  const w = worker();
  const trip = await w.travel.start({...shortRoute, loop: true});
  const lapStart = trip.startedAt + trip.durationMs * 5;
  const restarted = worker(structuredClone(w.data), lapStart + trip.legs[0].arrival + 1000);
  await flush();
  assert.equal(restarted.data.travel.status, 'running');
  assert.equal(restarted.data.latitude, 50.01);
  assert.equal(restarted.data.travel.nextUpdateAt, lapStart + trip.legs[1].departure);
  await restarted.travel.stop();
  assert.equal(restarted.alarms.size, 0);
});
