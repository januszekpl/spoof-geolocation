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

  return {create, bearing, position};
})();

if (typeof module !== 'undefined') {
  module.exports = route;
}
