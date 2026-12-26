'use strict';

const routeText = (() => {
  function parse(text) {
    const lines = text.split(/\r\n?|\n/).map((value, i) => ({line: i + 1, query: value.trim()}))
      .filter(row => row.query);
    if (lines.length < 2) throw new Error('Enter at least two places, one per line.');
    return lines;
  }

  async function resolve(lines, {create, normalize, bucket}) {
    const search = create();
    // Visit each compressed partition once, but return the original order and duplicates.
    const keys = lines.map(row => normalize(row.query));
    const matches = new Map();
    for (const key of [...new Set(keys)].sort((a, b) => bucket(a).localeCompare(bucket(b)))) {
      matches.set(key, await search(key, Infinity, {exactOnly: true}));
    }
    return lines.map((row, i) => {
      const choices = matches.get(keys[i]);
      return {...row, choices, selected: choices.length === 1 ? 0 : -1};
    });
  }

  function build(rows, stopMinutes) {
    if (rows.length < 2 || rows.some(row => !row.choices[row.selected])) {
      throw new Error('Resolve every place before confirming.');
    }
    if (!Number.isFinite(stopMinutes) || stopMinutes < 0 || !Number.isSafeInteger(Math.round(stopMinutes * 60000))) {
      throw new Error('Enter a valid non-negative stop time.');
    }
    const points = rows.map(row => {
      const {name, latitude, longitude} = row.choices[row.selected];
      return {name, latitude, longitude, stopMinutes};
    });
    return {start: points[0], waypoints: points.slice(1, -1), destination: points.at(-1)};
  }

  function format({start, waypoints = [], destination}) {
    const names = [start, ...waypoints, destination].map(p => p.name?.trim() || '');
    return {text: names.join('\n'), missing: names.filter(name => !name).length};
  }

  return {parse, resolve, build, format};
})();

if (typeof module !== 'undefined') {
  module.exports = routeText;
}
