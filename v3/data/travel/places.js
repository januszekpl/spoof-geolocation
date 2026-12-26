'use strict';

// The generator and the extension must apply exactly the same normalization.
const places = (() => {
  function normalize(value) {
    return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replaceAll('ł', 'l').replaceAll('ß', 'ss').replaceAll('ø', 'o')
      .replaceAll('æ', 'ae').replaceAll('œ', 'oe').replaceAll('đ', 'd')
      .replace(/[’'ʼ]/g, '').replace(/[.\s–—-]+/g, ' ').trim();
  }

  const bucket = key => /^[a-z]/.test(key) ? key[0] : 'other';

  async function load(name) {
    const response = await fetch(`geonames/${name}.json.gz`);
    if (!response.ok) {
      throw new Error('Local GeoNames index unavailable');
    }
    return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
  }

  function create(read = load) {
    const cache = new Map();
    function part(id) {
      if (!cache.has(id)) {
        const pending = read(id).then(rows => {
          if (id !== 'regions') {
            for (const row of rows) {
              // Plain names need no duplicate search key on disk.
              row[6] ??= row[0].toLowerCase();
            }
          }
          return rows;
        });
        cache.set(id, pending);
        pending.catch(() => cache.delete(id));
      }
      const current = cache.get(id);
      cache.delete(id);
      cache.set(id, current);
      if (cache.size > 4) {
        cache.delete(cache.keys().next().value);
      }
      return current;
    }

    return async function search(value, limit = 10, {exactOnly = false} = {}) {
      const [key, ...filters] = normalize(value).split(',').map(s => s.trim());
      if (!key) {
        return [];
      }
      const [regions, rows] = await Promise.all([part('regions'), part(bucket(key))]);
      let low = 0;
      let high = rows.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (rows[mid][6] < key) {
          low = mid + 1;
        }
        else {
          high = mid;
        }
      }
      const matches = [];
      for (let i = low; i < rows.length && rows[i][6].startsWith(key); i++) {
        const [name, regionId, lat, lon, population, alias, match] = rows[i];
        if (exactOnly && match !== key) break;
        const [region, country, code] = regions[regionId];
        if (filters.length && !filters.every(f => normalize(region + ' ' + country + ' ' + code).includes(f))) {
          continue;
        }
        const exact = key === match;
        const rank = (exact && (code === 'PL' || key.length > 3) ? 0 : 4) +
          (code === 'PL' ? 0 : 2) + (alias && !exact ? 1 : 0);
        matches.push({name, region, country, code, latitude: lat / 1e5, longitude: lon / 1e5, rank, population});
      }
      matches.sort((a, b) => a.rank - b.rank || b.population - a.population || a.name.length - b.name.length);
      const results = [];
      const overflow = [];
      for (const match of matches) {
        const same = r => r.latitude === match.latitude && r.longitude === match.longitude && r.name === match.name;
        if (results.some(same) || overflow.some(same)) continue;
        // Leave a few slots for international matches on broad Polish prefixes.
        if (match.code === 'PL' && match.rank >= 4 && results.length >= Math.ceil(limit * 0.7)) {
          if (overflow.length < limit - results.length) overflow.push(match);
          continue;
        }
        results.push(match);
        if (results.length >= limit) break;
      }
      return results.concat(overflow).slice(0, limit);
    };
  }
  return {create, normalize, bucket};
})();

if (typeof module !== 'undefined') {
  module.exports = places;
}
