'use strict';

// Approximate city centres, ordered for a tour rather than by population.
const poland = {
  name: 'Polska · 10 największych miast',
  options: {
    speedKmh: 80, intervalMinutes: 30, loop: false,
    start: {name: 'Warszawa', latitude: 52.229676, longitude: 21.012229, stopMinutes: 0},
    waypoints: [
      {name: 'Łódź', latitude: 51.759248, longitude: 19.455983, stopMinutes: 15},
      {name: 'Wrocław', latitude: 51.107885, longitude: 17.038538, stopMinutes: 15},
      {name: 'Poznań', latitude: 52.406374, longitude: 16.925168, stopMinutes: 15},
      {name: 'Szczecin', latitude: 53.428544, longitude: 14.552812, stopMinutes: 15},
      {name: 'Bydgoszcz', latitude: 53.123482, longitude: 18.008438, stopMinutes: 15},
      {name: 'Gdańsk', latitude: 54.352025, longitude: 18.646638, stopMinutes: 15},
      {name: 'Białystok', latitude: 53.132489, longitude: 23.16884, stopMinutes: 15},
      {name: 'Lublin', latitude: 51.246452, longitude: 22.568445, stopMinutes: 15}
    ],
    destination: {name: 'Kraków', latitude: 50.06465, longitude: 19.94498, stopMinutes: 0}
  }
};

async function routeLibrary(read, load, onError) {
  const get = id => document.getElementById(id);
  const select = get('routes');
  const dialog = get('saveDialog');
  const storage = chrome.storage.local;
  const {travelRoutes = [poland]} = await storage.get('travelRoutes');
  let routes = travelRoutes;

  function render(selected = '') {
    select.replaceChildren(new Option('Saved routes', ''), ...routes.map(r => new Option(r.name, r.name)));
    select.value = selected;
    select.onchange();
  }
  select.onchange = () => {
    get('load').disabled = get('delete').disabled = !select.value;
  };
  render();

  async function persist(updated, message, selected) {
    try {
      await storage.set({travelRoutes: updated});
      routes = updated;
      render(selected);
      get('feedback').textContent = message;
      get('feedback').hidden = false;
    }
    catch (error) {
      onError(error);
    }
  }

  get('load').onclick = () => {
    const entry = routes.find(r => r.name === select.value);
    load(entry.options);
  };
  get('save').onclick = () => {
    if (get('trip').reportValidity()) {
      try {
        read();
        get('routeName').value = select.value;
        dialog.showModal();
        get('routeName').select();
      }
      catch (error) {
        onError(error);
      }
    }
  };
  get('cancel').onclick = () => dialog.close();
  get('saveForm').onsubmit = event => {
    event.preventDefault();
    const name = get('routeName').value.trim();
    const updated = routes.slice();
    const index = updated.findIndex(r => r.name === name);
    if (index >= 0 && !confirm(`Replace “${name}”?`)) {
      return;
    }
    dialog.close();
    updated[index < 0 ? updated.length : index] = {name, options: read()};
    persist(updated, `Saved “${name}”.`, name);
  };
  get('delete').onclick = () => {
    const name = select.value;
    if (confirm(`Delete “${name}” from saved routes?`)) {
      persist(routes.filter(r => r.name !== name), `Deleted “${name}”.`);
    }
  };
}
