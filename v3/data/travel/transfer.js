/* global routeText */
'use strict';

function routeTransfer(editor, onEdit) {
  const get = id => document.getElementById(id);
  const dialog = get('importDialog');
  const input = get('importText');
  const preview = get('importPreview');
  const summary = get('importSummary');
  const confirm = get('confirmImport');
  const stop = get('defaultStop');
  const choices = new Map();
  let rows = [];
  let worker;

  function reset() {
    worker?.terminate();
    worker = null;
    rows = [];
    preview.replaceChildren();
    preview.hidden = true;
    get('lookup').disabled = false;
    confirm.disabled = true;
    summary.classList.remove('problem');
    summary.textContent = 'Review the results before replacing the current points.';
  }

  function fail(message) {
    reset();
    summary.textContent = message;
    summary.classList.add('problem');
  }

  function updateSummary() {
    const missing = rows.filter(row => !row.choices.length).length;
    const ambiguous = rows.filter(row => row.choices.length > 1 && row.selected < 0).length;
    confirm.disabled = missing + ambiguous > 0;
    const instructions = [];
    if (ambiguous) instructions.push(`${ambiguous} ambiguous. Choose matches below.`);
    if (missing) instructions.push(`${missing} not found. Edit the list and click Import again.`);
    summary.textContent = confirm.disabled ? instructions.join(' ') :
      `${rows.length} points ready. Confirm to replace the current points and keep the travel settings.`;
  }

  function editLine(line) {
    const lines = input.value.split('\n');
    const offset = lines.slice(0, line - 1).reduce((total, text) => total + text.length + 1, 0);
    input.focus();
    input.setSelectionRange(offset, offset + lines[line - 1].length);
  }

  const locationName = place => [place.name, place.region, place.country].filter(Boolean).join(', ');
  const coordinates = place => `${place.latitude}, ${place.longitude}`;

  function renderRow(row, index) {
    const item = document.createElement('li');
    const label = document.createElement('div');
    const role = document.createElement('strong');
    role.textContent = index === 0 ? 'Start' : index === rows.length - 1 ? 'Destination' : 'Via ' + index;
    label.append(role, row.query);
    const result = document.createElement('div');
    item.append(label, result);
    if (!row.choices.length) {
      item.className = 'missing';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.textContent = 'Edit line ' + row.line;
      edit.onclick = () => editLine(row.line);
      result.append('No match', edit);
      return item;
    }

    const position = document.createElement('small');
    if (row.choices.length === 1) {
      result.textContent = locationName(row.choices[0]);
      position.textContent = coordinates(row.choices[0]);
    }
    else {
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Choose a match for line ' + row.line + ' · ' + row.query);
      select.add(new Option(`Ambiguous · ${row.choices.length} matches — choose one`, '-1'));
      row.choices.forEach((place, i) => select.add(new Option(locationName(place) + ' · ' + coordinates(place), i)));
      // Retain explicit choices when another line is corrected.
      const key = row.line + ':' + row.query;
      select.value = choices.get(key) ?? '-1';
      function choose() {
        row.selected = Number(select.value);
        choices.set(key, select.value);
        item.classList.toggle('unresolved', row.selected < 0);
        const place = row.choices[row.selected];
        position.textContent = place ? coordinates(place) : 'Select the intended place to continue.';
      }
      choose();
      select.onchange = () => {
        choose();
        updateSummary();
      };
      result.append(select);
    }
    result.append(position);
    return item;
  }

  get('bulkImport').onclick = () => {
    reset();
    choices.clear();
    dialog.showModal();
  };
  input.oninput = reset;
  get('cancelImport').onclick = () => dialog.close();
  dialog.onclose = reset;
  get('importForm').onsubmit = event => {
    event.preventDefault();
    reset();
    try {
      const lines = routeText.parse(input.value);
      get('lookup').disabled = true;
      summary.textContent = 'Looking up places in the offline GeoNames database…';
      const lookup = new Worker('import-worker.js');
      worker = lookup;
      lookup.onerror = () => {
        if (worker === lookup) fail('Could not start the offline lookup. Please retry.');
      };
      lookup.onmessage = ({data}) => {
        if (worker !== lookup) return;
        lookup.terminate();
        worker = null;
        if (data.error) return fail(data.error);
        rows = data.rows;
        preview.replaceChildren(...rows.map(renderRow));
        preview.hidden = false;
        preview.scrollTop = 0;
        get('lookup').disabled = false;
        updateSummary();
      };
      lookup.postMessage(lines);
    }
    catch (error) {
      fail(error.message);
    }
  };

  confirm.onclick = () => {
    if (!stop.reportValidity()) return;
    if (get('settings').disabled) return fail('Stop the active trip before importing.');
    try {
      const route = routeText.build(rows, stop.valueAsNumber);
      editor.populate(route);
      const saved = get('routes');
      saved.value = '';
      saved.dispatchEvent(new Event('change'));
      onEdit();
      dialog.close();
    }
    catch (error) {
      fail(error.message);
    }
  };

  const output = get('exportText');
  const status = get('exportSummary');
  get('exportNames').onclick = () => {
    const {text, missing} = routeText.format(editor.read());
    output.value = text;
    status.textContent = missing ? `Unnamed points appear as blank lines (${missing}). Import skips blank lines.` :
      'Names only. Coordinates, stops and travel settings are omitted.';
    get('copyNames').disabled = get('downloadNames').disabled = !text.trim();
    get('exportDialog').showModal();
    output.select();
  };
  get('copyNames').onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      status.textContent = 'Copied to clipboard.';
    }
    catch {
      output.select();
      status.textContent = 'Copy the selected text using your keyboard.';
    }
  };
  get('downloadNames').onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([output.value], {type: 'text/plain;charset=utf-8'}));
    link.download = 'route.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
}
