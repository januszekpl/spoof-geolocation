/* global route */
'use strict';

const travel = (() => {
  const alarmName = 'travel-update';
  const storage = chrome.storage.local;

  // Serialize commands, worker startup and alarm events, including a late alarm after Stop.
  let pending = Promise.resolve();
  function run(task) {
    const result = pending.then(task);
    pending = result.catch(() => {});
    return result;
  }

  async function stop() {
    await storage.remove('travel');
    await chrome.alarms.clear(alarmName);
  }

  async function save(trip, now) {
    const elapsed = Math.max(0, now - trip.startedAt - trip.totalPausedMs);
    const position = route.position(trip, elapsed);
    if (elapsed >= trip.durationMs) {
      trip.status = 'completed';
      trip.pausedAt = null;
    }

    // Keep the cadence anchored to the start, even if Chrome wakes up late.
    const interval = trip.intervalMinutes * 60000;
    const next = Math.min(trip.durationMs, (Math.floor(elapsed / interval) + 1) * interval);
    trip.nextUpdateAt = trip.status === 'running' ? trip.startedAt + trip.totalPausedMs + next : null;
    trip.position = position;
    trip.lastUpdatedAt = now;
    await storage.set({travel: trip, ...position});
    if (trip.nextUpdateAt !== null) {
      await chrome.alarms.create(alarmName, {when: trip.nextUpdateAt});
    }
    else {
      await chrome.alarms.clear(alarmName);
    }
    return trip;
  }

  async function start({start, destination, speedKmh, intervalMinutes = 30}) {
    if (!Number.isFinite(intervalMinutes) || intervalMinutes < 0.5 ||
        !Number.isFinite(intervalMinutes * 60000)) {
      throw new RangeError('Interval must be at least 0.5 minutes');
    }
    const path = route.create(start, destination, speedKmh);
    const {active} = await storage.get({active: true});
    if (!active) {
      throw new Error('Enable the extension before starting a trip');
    }
    const now = Date.now();
    return save({
      ...path, intervalMinutes, status: 'running', startedAt: now, pausedAt: null, totalPausedMs: 0
    }, now);
  }

  async function update(command) {
    const {travel: trip, active, latitude, longitude} = await storage.get({
      travel: null, active: true, latitude: null, longitude: null
    });
    if (!trip) {
      return;
    }
    // A manual selection or Reset supersedes the last position written by the simulator.
    if (latitude !== trip.position.latitude || longitude !== trip.position.longitude) {
      return stop();
    }
    const now = Date.now();
    if (trip.status === 'paused' && command === 'resume' && active) {
      trip.totalPausedMs += now - trip.pausedAt;
      trip.pausedAt = null;
      trip.status = 'running';
      return save(trip, now);
    }
    if (trip.status !== 'running') {
      return trip;
    }
    if (!active || command === 'pause') {
      trip.status = 'paused';
      trip.pausedAt = now;
      return save(trip, now);
    }
    if (now >= trip.nextUpdateAt) {
      return save(trip, now);
    }
    // A restart can clear the alarm. Waking the worker early must not move the marker.
    const alarm = await chrome.alarms.get(alarmName);
    if (!alarm || alarm.scheduledTime !== trip.nextUpdateAt) {
      await chrome.alarms.create(alarmName, {when: trip.nextUpdateAt});
    }
    return trip;
  }

  return {
    alarmName,
    start: options => run(() => start(options)),
    stop: () => run(stop),
    pause: () => run(() => update('pause')),
    resume: () => run(() => update('resume')),
    restore: () => run(() => update())
  };
})();
