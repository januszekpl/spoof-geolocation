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
