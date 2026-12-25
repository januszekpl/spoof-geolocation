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
    const phase = route.phase(trip, elapsed);
    // A boundary alarm often arrives a few milliseconds late. Publish the exact
    // waypoint on that tick without moving the schedule or replaying missed legs.
    const leg = trip.legs?.[phase.legIndex];
    const departure = leg && trip.startedAt + trip.totalPausedMs + phase.lap * trip.durationMs + leg.departure;
    const position = leg && trip.nextUpdateAt === departure && now - departure < 1000 ?
      leg.start : phase.position;
    if (phase.completed) {
      trip.status = 'completed';
      trip.pausedAt = null;
    }

    // Keep the cadence anchored to the start, even if Chrome wakes up late.
    const interval = trip.intervalMinutes * 60000;
    const next = Math.min(phase.boundary, (Math.floor(elapsed / interval) + 1) * interval);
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

  async function start(options) {
    const path = route.plan(options);
    const {active} = await storage.get({active: true});
    if (!active) {
      throw new Error('Enable the extension before starting a trip');
    }
    const now = Date.now();
    return save({
      ...path, status: 'running', startedAt: now, pausedAt: null, totalPausedMs: 0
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
