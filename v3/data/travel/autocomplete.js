'use strict';

// One floating list for the entire table, including rows added or replaced later.
function placeAutocomplete(body, onEdit) {
  const list = document.getElementById('suggestions');
  let worker, timer, field;
  let results = [];
  let active = -1;
  let request = 0;

  function close() {
    clearTimeout(timer);
    request++;
    field?.setAttribute('aria-expanded', 'false');
    field?.removeAttribute('aria-activedescendant');
    field = null;
    results = [];
    active = -1;
    list.hidden = true;
    list.replaceChildren();
  }

  function position() {
    const box = field.getBoundingClientRect();
    const above = box.top > innerHeight - box.bottom;
    list.style.maxHeight = Math.max(50, (above ? box.top : innerHeight - box.bottom) - 12) + 'px';
    list.style.left = Math.max(6, Math.min(box.left, innerWidth - list.offsetWidth - 6)) + 'px';
    list.style.top = (above ? box.top - list.offsetHeight - 4 : box.bottom + 4) + 'px';
  }

  function show({id, results: rows, error}) {
    if (id !== request || !field || field !== document.activeElement || field.matches(':disabled')) return;
    results = rows || [];
    list.replaceChildren();
    if (!results.length) {
      const notice = document.createElement('li');
      notice.setAttribute('role', 'status');
      notice.textContent = error ? 'Search unavailable. Enter coordinates manually.' :
        'No matches. You can still enter coordinates manually.';
      list.append(notice);
    }
    results.forEach(({name, region, country, latitude, longitude}, i) => {
      const row = document.createElement('li');
      row.id = 'place-' + i;
      row.dataset.index = i;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      const title = document.createElement('b');
      title.textContent = name;
      const area = document.createElement('span');
      area.textContent = [region, country].filter(Boolean).join(', ');
      row.title = latitude + ', ' + longitude;
      row.append(title, area);
      list.append(row);
    });
    field.setAttribute('aria-expanded', 'true');
    list.hidden = false;
    list.scrollTop = 0;
    position();
  }

  function lookup(input) {
    close();
    const query = input.value.trim();
    if (query.length < 2) return;
    field = input;
    const id = request;
    timer = setTimeout(() => {
      if (!worker) {
        worker = new Worker('place-worker.js');
        worker.onmessage = event => show(event.data);
        worker.onerror = () => {
          worker.terminate();
          worker = null;
          show({id: request, error: true});
        };
      }
      worker.postMessage({id, query});
    }, 75);
  }

  function select(index) {
    const place = results[index];
    if (!place || !field?.isConnected || field.matches(':disabled')) return;
    const row = field.closest('tr');
    field.value = place.name;
    row.querySelector('.lat').value = place.latitude;
    row.querySelector('.lon').value = place.longitude;
    close();
    onEdit();
  }

  body.addEventListener('input', event => {
    if (event.target.matches('.name') && !event.isComposing) lookup(event.target);
  });
  body.addEventListener('compositionend', event => {
    if (event.target.matches('.name')) lookup(event.target);
  });
  body.addEventListener('focusout', event => {
    if (event.target === field) close();
  });
  body.addEventListener('keydown', event => {
    if (event.isComposing || !event.target.matches('.name')) return;
    if (event.key === 'Escape' && field) {
      event.preventDefault();
      close();
    }
    else if (event.key === 'Enter' && field) {
      event.preventDefault();
      if (results.length) select(Math.max(0, active));
      else close();
    }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!field) return lookup(event.target);
      if (!results.length) return;
      list.children[active]?.setAttribute('aria-selected', 'false');
      active = event.key === 'ArrowDown' ? (active + 1) % results.length :
        active <= 0 ? results.length - 1 : active - 1;
      const option = list.children[active];
      option.setAttribute('aria-selected', 'true');
      field.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({block: 'nearest'});
    }
  });
  list.addEventListener('mousedown', event => event.preventDefault());
  list.addEventListener('click', event => {
    const option = event.target.closest('[role=option]');
    if (option) select(Number(option.dataset.index));
  });
  body.closest('.points').addEventListener('scroll', close);
  window.addEventListener('scroll', close);
  window.addEventListener('resize', close);
  return close;
}
