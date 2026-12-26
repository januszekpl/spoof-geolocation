/* global places */
'use strict';

importScripts('places.js');
const search = places.create();
self.onmessage = async ({data: {id, query}}) => {
  try {
    self.postMessage({id, results: await search(query)});
  }
  catch (error) {
    console.error(error);
    self.postMessage({id, error: true});
  }
};
