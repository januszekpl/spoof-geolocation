'use strict';

// Run with Node.js 22+ from any directory. Supply a directory of original downloads
// as the only argument to rebuild without network access.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const {gzipSync} = require('node:zlib');
const {normalize, bucket} = require('../v3/data/travel/places.js');

const source = 'https://download.geonames.org/export/dump/';
const out = path.resolve(__dirname, '../v3/data/travel/geonames');
const local = process.argv[2];
const dir = local || fs.mkdtempSync(path.join(os.tmpdir(), 'geonames-'));

function read(file) {
  const input = path.resolve(dir, file);
  if (!local) {
    execFileSync('curl', ['-fsSL', '--retry', '2', source + file, '-o', input], {stdio: 'inherit'});
  }
  if (!file.endsWith('.zip')) {
    return fs.readFileSync(input, 'utf8');
  }
  const member = file.replace('.zip', '.txt');
  const windows = process.platform === 'win32';
  return execFileSync(windows ? 'tar.exe' : 'unzip', [windows ? '-xOf' : '-p', input, member],
    {maxBuffer: 256 * 1024 * 1024, encoding: 'utf8'});
}

function dictionary(file, field) {
  const map = new Map();
  for (const line of read(file).split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const row = line.split('\t');
    map.set(row[0], row[field]);
  }
  return map;
}

function generate() {
  const countries = dictionary('countryInfo.txt', 4);
  const admin = dictionary('admin1CodesASCII.txt', 1);
  const districts = dictionary('admin2Codes.txt', 1);
  const provinces = ['Dolnośląskie', 'Kujawsko-Pomorskie', 'Łódzkie', 'Lubelskie', 'Lubuskie',
    'Małopolskie', 'Mazowieckie', 'Opolskie', 'Podkarpackie', 'Podlaskie', 'Pomorskie',
    'Śląskie', 'Świętokrzyskie', 'Warmińsko-Mazurskie', 'Wielkopolskie', 'Zachodniopomorskie'];
  provinces.forEach((name, i) => admin.set('PL.' + (72 + i), name));
  countries.set('PL', 'Polska');

  const regions = [];
  const ids = new Map();
  const shards = new Map();
  const seen = new Set();
  const codes = new Set();
  const municipalities = new Map();
  const localNames = new Map();
  let polish = 0;
  for (const file of ['PL.zip', 'cities500.zip']) {
    const lines = read(file).split('\n');
    if (file === 'PL.zip') {
      for (const line of lines) {
        const [, name, , , , , type, feature, , , , county, municipality] = line.split('\t');
        if (feature === 'ADM3') municipalities.set(municipality, name);
        if (type === 'P') {
          const local = county + ':' + normalize(name);
          localNames.set(local, (localNames.get(local) || 0) + 1);
        }
      }
    }
    for (const line of lines) {
      const [id, original, ascii, alt, lat, lon, type, feature, code, , adm1, adm2, adm3, , pop] = line.split('\t');
      if (type !== 'P' || ['PPLQ', 'PPLH', 'PPLW'].includes(feature) || seen.has(id)) continue;
      seen.add(id);
      codes.add(code);
      if (code === 'PL') polish++;
      const area = code + '.' + adm1;
      let region = admin.get(area) || '';
      const district = districts.get(area + '.' + adm2);
      const name = code === 'PL' && district && (id === '756135' || normalize(district) === normalize(original)) ?
        district : original;
      if (code === 'PL' && district && district !== name) {
        region += ' · ' + district;
      }
      if (code === 'PL' && localNames.get(adm2 + ':' + normalize(name)) > 1 && municipalities.has(adm3)) {
        region += ' · ' + municipalities.get(adm3);
      }
      const regionKey = code + ':' + region;
      if (!ids.has(regionKey)) {
        ids.set(regionKey, regions.length);
        regions.push([region, countries.get(code) || code, code]);
      }
      const primary = normalize(name);
      const keys = new Set([primary, normalize(original), normalize(ascii)]);
      // Include international spellings and native scripts for major cities.
      if (+pop >= 100000 || feature === 'PPLC') {
        for (const alias of alt.split(',')) {
          if (alias.length >= 2 && alias.length <= 80 && !/^[A-Z]{3}$/.test(alias)) keys.add(normalize(alias));
        }
      }
      for (const key of keys) {
        if (!key) continue;
        const part = bucket(key);
        if (!shards.has(part)) shards.set(part, []);
        const row = [name, ids.get(regionKey), Math.round(lat * 1e5), Math.round(lon * 1e5), +pop];
        if (key !== name.toLowerCase() || key !== primary) row.push(key !== primary ? 1 : 0, key);
        shards.get(part).push({key, row});
      }
    }
  }
  if (codes.size < 200 || polish < 40000 || seen.size < 200000) {
    throw new Error('Unexpectedly small GeoNames extract');
  }
  fs.mkdirSync(out, {recursive: true});
  let bytes = 0;
  function write(name, data) {
    const compressed = gzipSync(JSON.stringify(data), {level: 9});
    fs.writeFileSync(path.join(out, name + '.json.gz'), compressed);
    bytes += compressed.length;
  }
  write('regions', regions);
  for (const [part, rows] of shards) {
    rows.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    write(part, rows.map(item => item.row));
  }
  console.log({places: seen.size, polish, countriesAndTerritories: codes.size, bytes});
}

try {
  generate();
}
finally {
  if (!local) {
    for (const file of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, file));
    fs.rmdirSync(dir);
  }
}
