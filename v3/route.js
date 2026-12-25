'use strict';

const route = (() => {
  const radians = Math.PI / 180;
  const radiusKm = 6371.0088;

  function point({latitude, longitude}) {
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
        !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
      throw new RangeError('Invalid latitude or longitude');
    }
    return {latitude, longitude};
  }

  function create(from, to, speedKmh) {
    const start = point(from);
    const destination = point(to);
    if (!Number.isFinite(speedKmh) || speedKmh <= 0) {
      throw new RangeError('Speed must be positive (km/h)');
    }

    const a = start.latitude * radians;
    const b = destination.latitude * radians;
    const delta = (destination.longitude - start.longitude) * radians;
    const haversine = Math.sin((b - a) / 2) ** 2 +
      Math.cos(a) * Math.cos(b) * Math.sin(delta / 2) ** 2;
    const angle = 2 * Math.asin(Math.sqrt(Math.min(1, haversine)));
    const distanceKm = angle < 1e-14 ? 0 : radiusKm * angle;
    const durationMs = Math.ceil(distanceKm / speedKmh * 3600000);
    if (!Number.isSafeInteger(durationMs)) {
      throw new RangeError('Trip duration is too long');
    }
    return {start, destination, speedKmh, distanceKm, durationMs};
  }

  function bearing({start, destination}) {
    const a = start.latitude * radians;
    const b = destination.latitude * radians;
    const delta = (destination.longitude - start.longitude) * radians;
    const east = Math.sin(delta) * Math.cos(b);
    const north = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(delta);
    // Antipodal points have no unique shortest path. Choose an eastward departure.
    if (Math.hypot(east, north) < 1e-14) {
      return 90;
    }
    return (Math.atan2(east, north) / radians + 360) % 360;
  }

  function position(trip, elapsedMs) {
    const {start, destination, distanceKm, durationMs} = trip;
    if (elapsedMs >= durationMs) {
      return destination;
    }
    if (elapsedMs <= 0) {
      return start;
    }

    // Rotate along the great circle in the local east/north basis at the start.
    const a = start.latitude * radians;
    const heading = bearing(trip) * radians;
    const arc = distanceKm / radiusKm * (elapsedMs / durationMs);
    const east = Math.sin(heading) * Math.sin(arc);
    const north = Math.cos(heading) * Math.sin(arc);
    const x = Math.cos(a) * Math.cos(arc) - Math.sin(a) * north;
    const z = Math.sin(a) * Math.cos(arc) + Math.cos(a) * north;
    return {
      latitude: Math.atan2(z, Math.hypot(x, east)) / radians,
      longitude: (start.longitude + Math.atan2(east, x) / radians + 540) % 360 - 180
    };
  }

  function stopPoint(value) {
    const {stopMinutes = 0, name = ''} = value;
    if (!Number.isFinite(stopMinutes) || stopMinutes < 0 ||
        !Number.isSafeInteger(Math.round(stopMinutes * 60000))) {
      throw new RangeError('Stop times must be non-negative numbers in minutes');
    }
    return {...point(value), name: name.trim(), stopMinutes};
  }

  // Compile one pass, including the return leg for loops. Times are relative to departure.
  function plan({start, destination, waypoints = [], loop = false, speedKmh, intervalMinutes = 30}) {
    if (!Number.isFinite(intervalMinutes) || intervalMinutes < 0.5 ||
        !Number.isFinite(intervalMinutes * 60000)) {
      throw new RangeError('Interval must be at least 0.5 minutes');
    }
    if (!Array.isArray(waypoints) || typeof loop !== 'boolean') {
      throw new TypeError('Invalid route settings');
    }
    const points = [start, ...waypoints, destination].map(stopPoint);
    const legs = [];
    let distanceKm = 0;
    let durationMs = 0;
    for (const [index, from] of points.entries()) {
      durationMs += Math.round(from.stopMinutes * 60000);
      const to = points[index + 1] || (loop && points[0]);
      if (to) {
        const leg = create(from, to, speedKmh);
        const departure = durationMs;
        durationMs += leg.durationMs;
        distanceKm += leg.distanceKm;
        legs.push({...leg, departure, arrival: durationMs});
      }
    }
    if (!Number.isSafeInteger(durationMs) || (loop && !durationMs)) {
      throw new RangeError('Route duration is too long or the loop has no duration');
    }
    return {
      start: points[0], destination: points.at(-1), waypoints: points.slice(1, -1),
      speedKmh, intervalMinutes, loop, legs, distanceKm, durationMs
    };
  }

  // Resolve any elapsed time directly, even after several missed alarms or laps.
  function phase(trip, elapsed) {
    const {durationMs, loop} = trip;
    const lap = loop ? Math.floor(elapsed / durationMs) : 0;
    const offset = lap * durationMs;
    const time = elapsed - offset;
    const state = {lap, time, completed: !loop && time >= durationMs};
    // Older persisted two-point trips have no compiled legs.
    const legs = trip.legs || [{...trip, departure: 0, arrival: durationMs}];
    for (const [index, leg] of legs.entries()) {
      if (time < leg.departure) {
        return {...state, stopIndex: index, position: leg.start, boundary: offset + leg.departure};
      }
      if (time < leg.arrival) {
        return {...state, legIndex: index, position: position(leg, time - leg.departure),
          boundary: offset + leg.arrival};
      }
    }
    return {...state, stopIndex: legs.length, position: point(trip.destination), boundary: durationMs};
  }

  return {create, bearing, position, plan, phase};
})();

if (typeof module !== 'undefined') {
  module.exports = route;
}
