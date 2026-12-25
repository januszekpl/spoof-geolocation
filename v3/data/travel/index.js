/* global watchLocation, route */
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

function options() {
  return {
    start: {latitude: byId('startLat').valueAsNumber, longitude: byId('startLon').valueAsNumber},
    destination: {latitude: byId('endLat').valueAsNumber, longitude: byId('endLon').valueAsNumber},
    speedKmh: byId('speed').valueAsNumber,
    intervalMinutes: byId('interval').valueAsNumber
  };
}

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
  const elapsed = trip ? (trip.pausedAt ?? now) - trip.startedAt - trip.totalPausedMs : 0;
  const percent = completed ? 100 : trip ? Math.max(0, Math.min(99, Math.floor(100 * elapsed / trip.durationMs))) : 0;
  byId('progress').value = percent;
  byId('percent').textContent = percent + '%';
  const path = trip || preview;
  byId('distance').textContent = path ? `${path.distanceKm.toFixed(2)} km total` : 'Progress';
  byId('etaLabel').textContent = completed ? 'Arrived' : paused ? 'Travel time left' : 'Estimated arrival';
  let arrival = '—';
  if (paused) {
    arrival = countdown(trip.durationMs - elapsed);
  }
  else if (path) {
    const eta = trip ? trip.startedAt + trip.totalPausedMs + trip.durationMs : now + preview.durationMs;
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
  const {start, destination, speedKmh} = options();
  byId('speed').setCustomValidity(speedKmh === 0 ? 'Speed must be greater than zero.' : '');
  preview = null;
  if (form.matches(':valid')) {
    try {
      preview = route.create(start, destination, speedKmh);
    }
    catch (error) {
      byId('error').textContent = error.message;
      byId('error').hidden = false;
    }
  }
  controls();
}

watchLocation((saved, position) => {
  const trip = saved.travel;
  if (trip && trip.startedAt !== prefs?.travel?.startedAt) {
    byId('startLat').value = trip.start.latitude;
    byId('startLon').value = trip.start.longitude;
    byId('endLat').value = trip.destination.latitude;
    byId('endLon').value = trip.destination.longitude;
    byId('speed').value = trip.speedKmh;
    byId('speed').setCustomValidity('');
    byId('interval').value = trip.intervalMinutes;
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
  controls();
  try {
    const result = await chrome.runtime.sendMessage(request);
    if (!result?.ok) {
      throw new Error(result?.error || 'No response from the travel simulator.');
    }
  }
  catch (error) {
    byId('error').textContent = error.message;
    byId('error').hidden = false;
  }
  finally {
    busy = false;
    controls();
  }
}

byId('current').onclick = () => {
  byId('startLat').value = prefs.latitude;
  byId('startLon').value = prefs.longitude;
  edit();
};
form.oninput = edit;
form.onsubmit = event => {
  event.preventDefault();
  command('start');
};
for (const action of ['pause', 'resume', 'stop']) {
  byId(action).onclick = () => command(action);
}
setInterval(tick, 1000);
