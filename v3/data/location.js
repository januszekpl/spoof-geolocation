// Both extension windows display the saved fix, never the device's real location.
function watchLocation(render) {
  const defaults = {active: true, enabled: true, latitude: null, longitude: null, travel: null};
  const refresh = async () => {
    const prefs = await chrome.storage.local.get(defaults);
    const {latitude, longitude, travel} = prefs;
    const reset = latitude === -1 && longitude === -1 &&
      !(travel?.position.latitude === -1 && travel?.position.longitude === -1);
    const position = !reset && Number.isFinite(latitude) && Number.isFinite(longitude) ?
      `${latitude.toFixed(6)}, ${longitude.toFixed(6)}` : null;
    render(prefs, position);
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(defaults).some(key => changes[key])) {
      refresh();
    }
  });
  refresh();
}
