/* global watchLocation, route, pointEditor, routeLibrary, routeTransfer */
'use strict';

const byId = id => document.getElementById(id);
const form = byId('trip');
const fields = byId('settings');
const displayTime = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'medium'});
let prefs;
let hasPosition = false;
let busy = false;
let edited = false;
let preview;
const points = pointEditor(edit);
routeTransfer(points, edit);

function options() {
  return {
    ...points.read(),
    loop: byId('loop').checked,
    speedKmh: byId('speed').valueAsNumber,
    intervalMinutes: byId('interval').valueAsNumber
  };
}

function populate(config) {
  points.populate(config);
  byId('loop').checked = Boolean(config.loop);
  byId('speed').value = config.speedKmh;
  byId('speed').setCustomValidity('');
  byId('interval').value = config.intervalMinutes;
}

function showError(error) {
  byId('feedback').hidden = true;
  byId('error').textContent = error.message;
  byId('error').hidden = false;
}

routeLibrary(() => {
  const config = options();
  route.plan(config);
  return config;
}, config => {
  populate(config);
  edit();
}, showError).catch(showError);

function countdown(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, '0')).join(':');
}

// Only the visual clock advances here. Coordinates always come from storage.
function tick() {
  const trip = edited ? null : prefs?.travel;
  const now = Date.now();
  const paused = trip?.status === 'paused';
  const completed = trip?.status === 'completed';
  const elapsed = trip ? Math.max(0, (trip.pausedAt ?? now) - trip.startedAt - trip.totalPausedMs) : 0;
  const phase = trip && route.phase(trip, elapsed);
  const percent = completed ? 100 : trip ? Math.min(99, Math.floor(100 * phase.time / trip.durationMs)) : 0;
  byId('progress').value = percent;
  byId('percent').textContent = percent + '%';
  const path = trip || preview;
  byId('distance').textContent = path ? `${path.distanceKm.toFixed(2)} km ${path.loop ? 'per lap' : 'total'}` : 'Progress';
  const detail = byId('phase');
  detail.hidden = !trip || phase.completed;
  if (!detail.hidden) {
    const stops = [trip.start, ...(trip.waypoints || []), trip.destination];
    const name = i => stops[i].name || (i === 0 ? 'Start' : i === stops.length - 1 ? 'End' : 'Via ' + i);
    const lap = trip.loop ? `Lap ${phase.lap + 1} · ` : '';
    const i = phase.legIndex;
    detail.textContent = lap + (i === undefined ?
      `Stop at ${name(phase.stopIndex)} · ${countdown(phase.boundary - elapsed)} left` :
      `Leg ${i + 1}/${trip.legs?.length || 1} · ${name(i)} → ${name((i + 1) % stops.length)}`);
  }
  byId('etaLabel').textContent = completed ? 'Finished' : paused ? 'Time left' :
    path?.loop ? 'Lap ends' : path?.destination.stopMinutes ? 'Trip ends' : 'Estimated arrival';
  let arrival = '—';
  if (paused) {
    arrival = countdown(trip.durationMs - phase.time);
  }
  else if (path) {
    const eta = trip ? trip.startedAt + trip.totalPausedMs + (phase.lap + 1) * trip.durationMs : now + preview.durationMs;
    if (Number.isFinite(new Date(eta).getTime())) {
      arrival = displayTime.format(eta);
    }
  }
  byId('eta').textContent = arrival;
  byId('next').textContent = trip?.nextUpdateAt ? countdown(trip.nextUpdateAt - now) : '—';
}

function controls() {
  const status = edited ? 'idle' : prefs.travel?.status || 'idle';
  const running = status === 'running';
  const paused = status === 'paused';
  byId('status').textContent = status[0].toUpperCase() + status.slice(1);
  byId('status').dataset.state = status;
  fields.disabled = busy || running || paused;
  byId('library').disabled = fields.disabled;
  byId('current').disabled = !hasPosition;
  byId('start').disabled = fields.disabled || !prefs.active;
  byId('pause').disabled = busy || !running;
  byId('resume').disabled = busy || !paused || !prefs.active;
  byId('stop').disabled = busy || (!running && !paused);
  const notice = byId('notice');
  notice.textContent = !prefs.active ? 'Turn on Spoof Geolocation to start or resume a trip.' :
    !prefs.enabled ? 'Location sharing is off. Sites cannot read the simulated position.' : '';
  notice.hidden = !notice.textContent;
  tick();
}

function edit() {
  edited = true;
  byId('error').hidden = true;
  byId('feedback').hidden = true;
  const config = options();
  byId('speed').setCustomValidity(config.speedKmh === 0 ? 'Speed must be greater than zero.' : '');
  preview = null;
  if (form.matches(':valid')) {
    try {
      preview = route.plan(config);
    }
    catch (error) {
      showError(error);
    }
  }
  controls();
}

watchLocation((saved, position) => {
  const trip = saved.travel;
  if (trip && trip.startedAt !== prefs?.travel?.startedAt) {
    populate(trip);
    edited = false;
    preview = null;
  }
  prefs = saved;
  hasPosition = Boolean(position);
  byId('position').textContent = position || 'Not set';
  controls();
});

async function command(action) {
  if (busy || byId(action).disabled) {
    return;
  }
  const request = {method: 'travel', command: action};
  if (action === 'start') {
    request.options = options();
  }
  busy = true;
  byId('error').hidden = true;
  byId('feedback').hidden = true;
  controls();
  try {
    const result = await chrome.runtime.sendMessage(request);
    if (!result?.ok) {
      throw new Error(result?.error || 'No response from the travel simulator.');
    }
  }
  catch (error) {
    showError(error);
  }
  finally {
    busy = false;
    controls();
  }
}

byId('current').onclick = () => {
  byId('points').querySelector('.name').value = '';
  byId('startLat').value = prefs.latitude;
  byId('startLon').value = prefs.longitude;
  edit();
};
form.oninput = event => {
  if (event.target !== byId('routes')) {
    edit();
  }
};
form.onsubmit = event => {
  event.preventDefault();
  command('start');
};
for (const action of ['pause', 'resume', 'stop']) {
  byId(action).onclick = () => command(action);
}
setInterval(tick, 1000);
