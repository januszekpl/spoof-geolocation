/* global placeAutocomplete */
'use strict';

function pointEditor(onEdit) {
  const body = document.getElementById('points');
  const template = document.getElementById('point');
  const closeSuggestions = placeAutocomplete(body, onEdit);

  function makeRow(value = {}, endpoint) {
    const row = template.content.firstElementChild.cloneNode(true);
    row.querySelector('.name').value = value.name || '';
    row.querySelector('.lat').value = value.latitude ?? '';
    row.querySelector('.lon').value = value.longitude ?? '';
    row.querySelector('.stop').value = value.stopMinutes ?? 0;
    if (endpoint) {
      row.querySelector('.actions').replaceChildren();
      row.querySelector('.lat').id = endpoint + 'Lat';
      row.querySelector('.lon').id = endpoint + 'Lon';
      row.querySelector('.lat').placeholder = endpoint === 'start' ? '52.229676' : '50.064650';
      row.querySelector('.lon').placeholder = endpoint === 'start' ? '21.012229' : '19.944980';
    }
    return row;
  }

  function numberRows() {
    const last = body.rows.length - 1;
    Array.from(body.rows).forEach((row, i) => {
      const label = i === 0 ? 'Start' : i === last ? 'End' : 'Via ' + i;
      row.querySelector('th').textContent = label;
      for (const input of row.querySelectorAll('input')) {
        const header = body.closest('table').tHead.rows[0].cells[input.parentElement.cellIndex];
        input.setAttribute('aria-label', label + ' ' + header.textContent);
      }
      for (const button of row.querySelectorAll('button')) {
        button.setAttribute('aria-label', button.title + ' waypoint ' + i);
        button.disabled = (button.dataset.action === 'up' && i === 1) ||
          (button.dataset.action === 'down' && i === last - 1);
      }
    });
  }

  function populate({start, destination, waypoints = []}) {
    closeSuggestions();
    body.replaceChildren(makeRow(start, 'start'), ...waypoints.map(p => makeRow(p)), makeRow(destination, 'end'));
    numberRows();
    body.closest('.points').scrollTop = 0;
  }

  function read() {
    const points = Array.from(body.rows, row => ({
      name: row.querySelector('.name').value.trim(),
      latitude: row.querySelector('.lat').valueAsNumber,
      longitude: row.querySelector('.lon').valueAsNumber,
      stopMinutes: row.querySelector('.stop').valueAsNumber
    }));
    return {start: points[0], destination: points.at(-1), waypoints: points.slice(1, -1)};
  }

  document.getElementById('add').onclick = () => {
    const row = makeRow();
    body.lastElementChild.before(row);
    numberRows();
    row.querySelector('.name').focus();
    onEdit();
  };
  body.onclick = event => {
    const button = event.target.closest('button');
    if (!button) {
      return;
    }
    const row = button.closest('tr');
    const action = button.dataset.action;
    if (action === 'remove') {
      row.remove();
    }
    else {
      if (action === 'up') {
        row.previousElementSibling.before(row);
      }
      else {
        row.nextElementSibling.after(row);
      }
      row.scrollIntoView({block: 'nearest'});
    }
    numberRows();
    onEdit();
  };
  populate({});
  return {populate, read};
}
