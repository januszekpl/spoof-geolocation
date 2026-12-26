const test = require('node:test');
const assert = require('node:assert/strict');
const route = require('../v3/route.js');

const point = (latitude, longitude) => ({latitude, longitude});
const origin = point(0, 0);
const close = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);

test('Warsaw to Krakow: distance, duration and initial bearing', () => {
  const trip = route.create(point(52.229676, 21.012229), point(50.064650, 19.944980), 80);
  close(trip.distanceKm, 252, 0.1);
  close(trip.durationMs / 60000, 189, 0.1);
  close(route.bearing(trip), 197.6, 0.1);
});

test('progress is proportional to time and clamped at both ends', () => {
  const trip = route.create(origin, point(0, 90), 100);
  close(trip.distanceKm, 10007.557, 0.001);
  assert.deepEqual(route.position(trip, -1), origin);
  close(route.position(trip, trip.durationMs / 4).longitude, 22.5);
  assert.deepEqual(route.position(trip, trip.durationMs + 1), trip.destination);
  const fast = route.create(origin, trip.destination, 200);
  close(fast.durationMs, trip.durationMs / 2, 1);
});

test('great circle bends towards the pole at high latitudes', () => {
  const trip = route.create(point(60, -45), point(60, 45), 90);
  const middle = route.position(trip, trip.durationMs / 2);
  close(middle.latitude, 67.7923457, 1e-6);
  close(middle.longitude, 0);
});

test('crosses the antimeridian by the short arc in both directions', () => {
  for (const sign of [-1, 1]) {
    const trip = route.create(point(0, sign * 179), point(0, -sign * 179), 50);
    close(trip.distanceKm, 222.39, 0.01);
    close(Math.abs(route.position(trip, trip.durationMs / 2).longitude), 180);
  }
});

test('coincident points including the same pole have zero duration', () => {
  for (const [from, to] of [[origin, origin], [point(90, 0), point(90, -100)]]) {
    const trip = route.create(from, to, 10);
    assert.equal(trip.durationMs, 0);
    assert.deepEqual(route.position(trip, 0), to);
  }
});

test('antipodes have a finite deterministic midpoint', () => {
  const trip = route.create(origin, point(0, 180), 50);
  const mid = route.position(trip, trip.durationMs / 2);
  close(mid.latitude, 0);
  close(mid.longitude, 90);
});

test('validates both endpoints and speed without coercion', () => {
  for (const p of [point(90.1, 0), point(0, -181), point('0', 0), point(NaN, 1), {}]) {
    assert.throws(() => route.create(p, origin, 1), RangeError);
    assert.throws(() => route.create(origin, p, 1), RangeError);
  }
  for (const speed of [0, -1, Infinity, NaN, '50', undefined]) {
    assert.throws(() => route.create(origin, origin, speed), RangeError);
  }
});

const tour = {
  start: {...origin, stopMinutes: 1},
  waypoints: [{...point(0, 1), name: 'East', stopMinutes: 2}],
  destination: {...point(1, 1), stopMinutes: 3},
  speedKmh: 100
};

test('a plan accounts for stops at the start, waypoints and destination exactly once', () => {
  const plan = route.plan(tour);
  const [first, second] = plan.legs;
  assert.equal(first.departure, 60000);
  assert.equal(second.departure - first.arrival, 120000);
  assert.equal(plan.durationMs - second.arrival, 180000);
  close(plan.distanceKm, first.distanceKm + second.distanceKm);
  assert.equal(route.phase(plan, 59999).stopIndex, 0);
  assert.equal(route.phase(plan, 60000).legIndex, 0);
  assert.equal(route.phase(plan, first.arrival).stopIndex, 1);
  assert.deepEqual(route.phase(plan, second.departure - 1).position, point(0, 1));
  close(route.phase(plan, second.departure + second.durationMs / 2).position.latitude, 0.5);
  assert.equal(route.phase(plan, second.arrival).stopIndex, 2);
  assert.equal(route.phase(plan, plan.durationMs - 1).completed, false);
  assert.equal(route.phase(plan, plan.durationMs).completed, true);
});

test('loops include the return leg and resume at the start after multiple laps', () => {
  const plan = route.plan({...tour, loop: true});
  const back = plan.legs.at(-1);
  assert.deepEqual(back.destination, origin);
  assert.equal(back.departure, route.plan(tour).durationMs);
  const state = route.phase(plan, 12 * plan.durationMs);
  assert.equal(state.lap, 12);
  assert.equal(state.completed, false);
  assert.equal(state.stopIndex, 0);
  assert.equal(state.boundary, 12 * plan.durationMs + 60000);
  assert.deepEqual(state.position, origin);
});

test('duplicate points allow stops and zero-length legs are skipped', () => {
  const plan = route.plan({...tour, waypoints: [origin, {...origin, stopMinutes: 1}, origin]});
  assert.equal(route.phase(plan, 60000).stopIndex, 2);
  assert.equal(route.phase(plan, 120000).legIndex, 3);
});

test('invalid waypoints, stops and zero-duration loops are rejected', () => {
  for (const via of [point(0, 181), {...origin, stopMinutes: -1}, {...origin, stopMinutes: Infinity}]) {
    assert.throws(() => route.plan({...tour, waypoints: [via]}), RangeError);
  }
  assert.throws(() => route.plan({start: origin, destination: origin, speedKmh: 1, loop: true}), RangeError);
});

test('legacy two-point state and new plans produce identical positions', () => {
  const old = route.create(origin, point(-20, 40), 40);
  const plan = route.plan(old);
  for (const time of [0, 1000000, old.durationMs, old.durationMs + 100]) {
    assert.deepEqual(route.phase(plan, time).position, route.position(old, time));
    assert.deepEqual(route.phase(old, time).position, route.position(old, time));
  }
});
