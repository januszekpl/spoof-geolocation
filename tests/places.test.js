const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {gunzipSync} = require('node:zlib');
const {normalize, bucket, create} = require('../v3/data/travel/places.js');

const directory = path.resolve(__dirname, '../v3/data/travel/geonames');
async function load(id) {
  const file = path.join(directory, id + '.json.gz');
  return JSON.parse(gunzipSync(fs.readFileSync(file)));
}
const search = create(load);

test('normalization handles Polish letters, decomposed accents and separators', () => {
  assert.equal(normalize(' ĄĆĘŁŃÓŚŹŻ '), 'acelnoszz');
  assert.equal(normalize('Ło\u0301dz\u0301'), 'lodz');
  assert.equal(normalize('Bielsko–Biała'), normalize('BIELSKO   BIALA'));
});

test('Polish results use the expected local names, regions and coordinates', async () => {
  for (const query of ['lod', 'Łódź', 'LoDz', ' LODZ ']) {
    const [city] = await search(query);
    assert.equal(city.name, 'Łódź');
    assert.equal(city.country, 'Polska');
    assert.equal(city.region, 'Łódzkie');
    assert.ok(Math.abs(city.latitude - 51.77) < 0.05);
    assert.ok(Math.abs(city.longitude - 19.47) < 0.05);
  }
  assert.equal((await search('Warsaw'))[0].name, 'Warszawa');
  assert.equal((await search('WROCLAW'))[0].name, 'Wrocław');
  assert.equal((await search('Zolkiewka'))[0].name, 'Żółkiewka');
});

test('a region, county or country after a comma narrows ambiguous results', async () => {
  const [village] = await search('Nowa Wies, ostrolecki');
  assert.equal(village.name, 'Nowa Wieś');
  assert.match(village.region, /ostrołęcki/i);
  const [other] = await search('Nowa Wies, olszewo borki');
  assert.match(other.region, /Olszewo-Borki/);
  assert.notEqual(other.longitude, (await search('Nowa Wies, rzekun'))[0].longitude);
  assert.match((await search('lodz, wielkopolskie'))[0].region, /Wielkopolskie/);
  assert.equal((await search('London, Canada'))[0].code, 'CA');
});

test('worldwide prefixes, alternate spellings and non-Latin names', async () => {
  for (const [query, code] of [
    ['new york', 'US'], ['Londyn', 'GB'], ['Sao Paulo', 'BR'], ['Nairobi', 'KE'],
    ['Sydney', 'AU'], ['Tokyo', 'JP'], ['東京', 'JP'], ['Munchen', 'DE']
  ]) {
    const [place] = await search(query);
    assert.equal(place.code, code, query);
    assert.ok(place.country && place.region);
  }
});

test('short prefixes prioritize Poland without hiding popular international cities', async () => {
  const rows = await search('lo');
  assert.equal(rows[0].code, 'PL');
  assert.ok(rows.some(x => x.name === 'London' && x.code === 'GB'));
  assert.equal(rows.length, 10);
  assert.equal(new Set(rows.map(r => [r.name, r.latitude, r.longitude].join())).size, rows.length);
  assert.equal((await search('lo', 3)).length, 3);
  assert.deepEqual(await search('zzzzzzzzzzzzzzzzzz'), []);
});

test('lookups are lazy and concurrent queries share each decompressed shard', async () => {
  const reads = [];
  const lookup = create(async id => {
    reads.push(id);
    return load(id);
  });
  assert.deepEqual(await lookup('   '), []);
  assert.deepEqual(reads, []);
  await Promise.all([lookup('lod'), lookup('Łódź'), lookup('London')]);
  assert.deepEqual(reads, ['regions', 'l']);
  await lookup('Gdańsk');
  assert.deepEqual(reads, ['regions', 'l', 'g']);
});

test('all compressed partitions are sorted and contain valid region and position references', async () => {
  const regions = await load('regions');
  const countries = new Set();
  let total = 0, polish = 0;
  for (const id of [...'abcdefghijklmnopqrstuvwxyz', 'other']) {
    let previous = '';
    for (const [name, region, lat, lon, , alias, index] of await load(id)) {
      const key = index || name.toLowerCase();
      assert.ok(key >= previous && bucket(key) === id);
      previous = key;
      assert.ok(Number.isInteger(lat) && Math.abs(lat) <= 9000000);
      assert.ok(Number.isInteger(lon) && Math.abs(lon) <= 18000000);
      assert.ok(regions[region]?.[1]);
      if (!alias) {
        assert.equal(normalize(name), key);
        const code = regions[region][2];
        countries.add(code);
        if (code === 'PL') polish++;
        total++;
      }
    }
  }
  assert.ok(total > 250000);
  assert.ok(polish > 45000);
  assert.ok(countries.size >= 240);
});
