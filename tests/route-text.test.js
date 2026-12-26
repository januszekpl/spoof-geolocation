const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {gunzipSync} = require('node:zlib');
const places = require('../v3/data/travel/places.js');
const list = require('../v3/data/travel/route-text.js');
const route = require('../v3/route.js');

const database = {
  ...places,
  create: () => places.create(async id => {
    const file = path.join(__dirname, '../v3/data/travel/geonames', id + '.json.gz');
    return JSON.parse(gunzipSync(fs.readFileSync(file)));
  })
};

test('import trims blank lines, preserves original line numbers, order and repeated visits', () => {
  assert.deepEqual(list.parse('  Warszawa \r\n\r\nŁódź \n Warszawa\r'), [
    {line: 1, query: 'Warszawa'}, {line: 3, query: 'Łódź'}, {line: 4, query: 'Warszawa'}
  ]);
  for (const text of ['', ' \r\n ', '\nŁódź\n']) assert.throws(() => list.parse(text), /at least two/);
});

test('a bulk lookup groups reads by index partition and restores the pasted order', async () => {
  const reads = [];
  const rows = await list.resolve(list.parse('Warszawa\nGdansk\nKatowice\n東京\nWroclaw\n GDAŃSK'), {
    ...places,
    create: () => places.create(async id => {
      reads.push(id);
      return [];
    })
  });
  assert.equal(reads.filter(id => id === 'w').length, 1);
  assert.equal(reads.filter(id => id === 'g').length, 1);
  assert.deepEqual(rows.map(row => row.query), ['Warszawa', 'Gdansk', 'Katowice', '東京', 'Wroclaw', 'GDAŃSK']);
});

test('a preview resolves names and aliases offline and converts them to a valid multipoint plan', async () => {
  const rows = await list.resolve(list.parse('Warszawa\nloDZ, lodzkie\nWroclaw\n東京\nWarszawa'), database);
  const result = list.build(rows, 1.5);
  assert.equal(result.start.name, 'Warszawa');
  assert.equal(result.destination.name, 'Warszawa');
  assert.deepEqual(result.waypoints.map(point => point.name), ['Łódź', 'Wrocław', 'Tokyo']);
  assert.ok(Math.abs(result.waypoints[0].latitude - 51.77) < 0.05);
  assert.ok(Math.abs(result.waypoints[0].longitude - 19.47) < 0.05);
  const plan = route.plan({...result, speedKmh: 80, loop: true});
  assert.equal(plan.durationMs - plan.legs.reduce((sum, leg) => sum + leg.durationMs, 0), 5 * 90000);
  assert.equal(list.format(result).text, 'Warszawa\nŁódź\nWrocław\nTokyo\nWarszawa');
});

test('unmatched entries and incomplete prefixes cannot be silently imported', async () => {
  const rows = await list.resolve(list.parse('Warszawa\nWroc\nzzzzzzzzzzzzzz\nGdansk'), database);
  assert.deepEqual(rows.map(r => r.selected), [0, -1, -1, 0]);
  assert.deepEqual(rows[1].choices, []);
  assert.throws(() => list.build(rows, 0), /Resolve/);
});

test('ambiguous matches are not truncated or decided by population and duplicates can be resolved separately', async () => {
  const rows = await list.resolve(list.parse('Nowa Wies\nNowa Wies'), database);
  assert.ok(rows[0].choices.length > 10);
  assert.equal(rows[0].selected, -1);
  rows[0].selected = 0;
  assert.throws(() => list.build(rows, 0), /Resolve/);
  rows[1].selected = 11;
  const trip = list.build(rows, 0);
  assert.deepEqual(trip.waypoints, []);
  assert.notDeepEqual(trip.start, trip.destination);
  assert.equal(trip.destination.latitude, rows[1].choices[11].latitude);
});

test('two-point imports support fractional stops and reject invalid stop times', async () => {
  const rows = await list.resolve(list.parse('Gdańsk\nLondon, Canada'), database);
  const trip = list.build(rows, 0.5);
  assert.deepEqual(trip.waypoints, []);
  assert.equal(trip.start.stopMinutes, 0.5);
  assert.equal(trip.destination.stopMinutes, 0.5);
  assert.equal(rows[1].choices[0].code, 'CA');
  for (const bad of [NaN, -1, Infinity, '1', 1e20]) assert.throws(() => list.build(rows, bad), /stop time/);
});

test('export preserves unnamed positions and includes only names, even in loop mode', () => {
  const trip = {start: {name: ' Łódź '}, waypoints: [{latitude: 1}, {name: 'Gdańsk'}],
    destination: {name: 'Łódź'}, loop: true};
  assert.deepEqual(list.format(trip), {text: 'Łódź\n\nGdańsk\nŁódź', missing: 1});
});
