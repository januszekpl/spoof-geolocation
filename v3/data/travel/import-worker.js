/* global places, routeText */
'use strict';

importScripts('places.js', 'route-text.js');
self.onmessage = async event => {
  try {
    self.postMessage({rows: await routeText.resolve(event.data, places)});
  }
  catch (error) {
    console.error(error);
    self.postMessage({error: 'Could not read the local GeoNames database. Please retry.'});
  }
};
