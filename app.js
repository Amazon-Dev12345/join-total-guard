'use strict';

const { parseCSV, analyze, decimal, exceptions } = window.JoinGuard;
const byId = id => document.getElementById(id);
const node = (tag, text, cls) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (cls) element.className = cls;
  return element;
};
const button = (text, action) => {
  const b = node('button', text);
  b.type = 'button';
  b.onclick = action;
  return b;
};
const number = n => n.toLocaleString('en-US');
const count = (n, term) => number(n) + ' ' + term + (n === 1 ? '' : 's');
const matchCount = n => n === 1 ? '1 match' : number(n) + ' matches';
const display = (row, table) => row.fields[table.label] || '(empty)';
const magnitude = n => n < 0n ? -n : n;
const pageSize = 10;
let left, right, config, report, selected, filter, page;
const fmt = n => decimal(n, report.places, true);
const signed = n => (n > 0n ? '+' : '') + fmt(n);

function reset() {
  const shipments = parseCSV(`shipment_id,store,week,product,units
S101,North,12,A,120
S102,South,12,B,100
S103,North,13,A,80`, 'shipments.csv');
  const updates = parseCSV(`update_id,store,week,product,status
U1,North,12,A,packed
U2,North,12,A,dispatched
U3,South,12,B,dispatched`, 'updates.csv');
  show(shipments, updates, { pairs: [[1, 1], [2, 2], [3, 3]], amount: 4, blanks: 'skip' }, true);
}

function show(a, b, options, example) {
  const result = analyze(a, b, options);
  left = a;
  right = b;
  config = options;
  report = result;
  byId('example').hidden = !example;
  byId('sources').replaceChildren(node('strong', a.name), node('span', '←'), node('strong', b.name));
  const names = options.pairs.map(([i, j]) => a.headers[i] === b.headers[j] ?
    a.headers[i] : a.headers[i] + ' = ' + b.headers[j]);
  byId('keyNames').textContent = 'On ' + names.join(' + ');
  byId('label').textContent = a.headers[a.label];
  byId('preview').open = false;
  byId('previewTables').replaceChildren(...[a, b].map(table => {
    const box = node('div');
    box.append(node('h3', table.name + ' · first ' + count(Math.min(5, table.rows.length), 'row')),
      sourceTable(table, table.rows.slice(0, 5)));
    return box;
  }));
  const { before, after, change, counts, size } = report;
  byId('before').textContent = fmt(before);
  byId('after').textContent = fmt(after);
  byId('change').textContent = signed(change);
  const unit = a.headers[options.amount];
  byId('beforeRows').textContent = unit + ' · ' + count(a.rows.length, 'row');
  byId('afterRows').textContent = unit + ' · ' + count(size, 'row');
  let percent = '';
  if (before > 0n) {
    const tenths = (magnitude(change) * 1000n + before / 2n) / before;
    percent = (change > 0n ? '+' : change < 0n ? '−' : '') +
      (!tenths && change ? '<0.1' : decimal(tenths, 1).replace(/\.0$/, '')) + '% · ';
  }
  byId('percent').textContent = percent + count(size - a.rows.length, 'extra row');
  const bar = before >= 0n && after > 0n && change >= 0n;
  byId('chart').classList.toggle('hide', !bar);
  byId('base').setAttribute('width', bar ? String(before * 1000n / after) : '0');
  byId('export').disabled = !counts.multiple && !counts.unmatched;
  const repeated = report.rows.find(r => r.status === 'multiple');
  const message = byId('insight');
  message.replaceChildren();
  if (!repeated) message.textContent = 'No left row repeats. Unmatched rows keep their original amount.';
  else if (!change) message.textContent = count(counts.multiple, 'left row') +
    ' with multiple matches, even though the net change is zero.';
  else if (counts.multiple === 1) {
    const jump = button(display(repeated.row, a), () => choose(repeated));
    message.append(jump, ' matches ' + count(repeated.matches.length, 'right row') +
      '. The join counts ' + fmt(repeated.before) + ' ' + unit +
      (repeated.matches.length === 2 ? ' twice.' : ' ' + number(repeated.matches.length) + ' times.'));
  } else {
    message.textContent = count(counts.multiple, 'left row') + ' repeat. Select a row to trace its contribution.';
  }
  filter = 'all';
  page = Math.floor(report.rows.indexOf(repeated) / pageSize);
  if (page < 0) page = 0;
  selected = repeated || report.rows[0];
  render();
}

function sourceTable(table, rows, columns = table.headers.map((_, i) => i)) {
  const box = node('div', undefined, 'scroll');
  const grid = node('table', undefined, 'raw');
  const head = grid.createTHead().insertRow();
  head.append(node('th', 'Line'), ...columns.map(i => node('th', table.headers[i])));
  const body = grid.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    tr.append(node('td', row.line), ...columns.map(i => node('td', row.fields[i])));
  }
  box.append(grid);
  return box;
}

function paginate(total, offset, limit, navigate) {
  const controls = node('div', undefined, 'pager');
  if (total <= limit) return controls;
  const prev = button('Previous', () => navigate(offset - 1));
  prev.disabled = offset === 0;
  const next = button('Next', () => navigate(offset + 1));
  next.disabled = (offset + 1) * limit >= total;
  controls.append(prev, (offset + 1) + ' / ' + Math.ceil(total / limit), next);
  return controls;
}

function choose(item) {
  selected = item;
  filter = 'all';
  page = Math.floor(report.rows.indexOf(item) / pageSize);
  render();
  byId('detail').focus();
}

function render() {
  const counts = { all: report.rows.length, ...report.counts };
  byId('filters').replaceChildren(...Object.entries(counts).map(([name, n]) => {
    const b = button(name[0].toUpperCase() + name.slice(1) + ' ' + number(n), () => {
      filter = name;
      page = 0;
      selected = null;
      render();
      byId('filters').querySelector('[aria-pressed=true]').focus();
    });
    b.disabled = !n;
    b.setAttribute('aria-pressed', filter === name);
    return b;
  }));
  const rows = filter === 'all' ? report.rows : report.rows.filter(item => item.status === filter);
  const current = rows.slice(page * pageSize, (page + 1) * pageSize);
  selected ||= current[0];
  const body = byId('results');
  body.replaceChildren();
  for (const item of current) {
    const tr = body.insertRow();
    const select = () => {
      selected = item;
      for (const row of body.rows) row.querySelector('button').setAttribute('aria-pressed', row === tr);
      evidence();
      if (window.matchMedia('(max-width: 860px)').matches) byId('detail').focus();
    };
    const id = button(display(item.row, left), select);
    id.setAttribute('aria-pressed', item === selected);
    id.title = 'Show evidence for line ' + item.row.line;
    tr.onclick = e => { if (!id.contains(e.target)) select(); };
    tr.insertCell().append(id, node('small', 'Line ' + item.row.line));
    const n = item.matches.length;
    tr.insertCell().append(node('span', n ? matchCount(n) : 'No match', item.status));
    tr.append(node('td', fmt(item.before)), node('td', fmt(item.after)),
      node('td', signed(item.change), item.change ? 'accent' : ''));
  }
  byId('paging').replaceChildren(paginate(rows.length, page, pageSize, n => {
    page = n;
    selected = null;
    render();
  }));
  evidence();
}

function mismatchNote(panel, item) {
  const hint = report.explain(item);
  if (!hint) return;
  const box = node('div', undefined, 'mismatch');
  if (hint.empty) {
    const names = hint.empty.map(i => '“' + left.headers[i] + '”').join(', ');
    box.append(node('strong', 'Empty key excluded'),
      node('p', names + ' ' + (hint.empty.length === 1 ? 'is' : 'are') +
        ' empty. Your blank-key setting prevents this row from matching.'));
  } else {
    box.append(node('strong', count(hint.total, 'similar right row')),
      node('p', 'Only letter case or surrounding whitespace differs. These rows do not count as matches.'));
    for (const example of hint.examples) {
      const line = node('div');
      line.append(node('b', 'Line ' + example.row.line));
      for (const [a, b] of example.differences) {
        const labels = left.headers[a] === right.headers[b] ? left.headers[a] :
          left.headers[a] + ' / ' + right.headers[b];
        const diff = node('div');
        diff.append(labels + ' · ', node('code', JSON.stringify(item.row.fields[a])),
          ' vs ', node('code', JSON.stringify(example.row.fields[b])));
        line.append(diff);
      }
      box.append(line);
    }
    if (hint.total > hint.examples.length) box.append(node('p', 'Showing the first three similar rows.'));
  }
  panel.append(box);
}

function evidence(offset = 0) {
  const panel = byId('detail');
  panel.replaceChildren();
  if (!selected) {
    panel.append(node('p', 'No left rows to check.'));
    return;
  }
  const { row, matches, before, after, change } = selected;
  const heading = node('div', undefined, 'heading');
  heading.append(node('h2', display(row, left)), node('span', signed(change) + ' ' +
    left.headers[config.amount], change ? 'accent' : ''));
  const keys = node('div', undefined, 'keys');
  for (const [i] of config.pairs) {
    const key = node('div');
    const value = row.fields[i];
    const shown = value !== value.trim() || /[\t\r\n]/.test(value) ? JSON.stringify(value) : value;
    key.append(node('small', left.headers[i]), node('b', shown || '(empty)'));
    keys.append(key);
  }
  panel.append(heading, node('small', left.name + ' · line ' + row.line), keys,
    node('h3', right.name + ' · ' + matchCount(matches.length)));
  if (matches.length) {
    const cols = right.headers.map((_, i) => i).filter(i => i === right.label || !report.keys[1].includes(i));
    panel.append(sourceTable(right, matches.slice(offset * 5, offset * 5 + 5), cols),
      paginate(matches.length, offset, 5, evidence));
  } else {
    panel.append(node('p', 'A left join keeps this row once.'));
    mismatchNote(panel, selected);
  }
  panel.append(node('div', fmt(before) + ' × ' + Math.max(matches.length, 1) + ' = ' + fmt(after), 'equation'));
}

const modal = byId('settings');
let draft, version = 0;
function fill(select, table, column) {
  select.replaceChildren(...table.headers.map((name, i) => new Option(name, String(i))));
  select.value = String(column);
}

function addPair(i, j) {
  const pair = node('div', undefined, 'pair');
  const a = node('select'), b = node('select');
  fill(a, draft.left, i);
  fill(b, draft.right, j);
  a.setAttribute('aria-label', 'Left key');
  b.setAttribute('aria-label', 'Right key');
  const remove = button('×', () => pair.remove());
  remove.setAttribute('aria-label', 'Remove pair');
  pair.append(a, '=', b, remove);
  byId('pairs').append(pair);
}

function configure(existing) {
  const { left: a, right: b } = draft;
  const ready = Boolean(a && b);
  byId('options').hidden = !ready;
  byId('run').disabled = !ready;
  byId('error').textContent = '';
  if (!ready) return;
  const guess = a.headers.findIndex(v => /^(units|total|amount|sales|quantity|price|cost)$/i.test(v));
  fill(byId('amount'), a, existing ? config.amount : guess >= 0 ? guess : a.headers.length - 1);
  byId('blanks').value = existing ? config.blanks : '';
  byId('pairs').replaceChildren();
  const common = a.headers.findIndex((v, i) => i !== guess && b.headers.includes(v));
  if (existing) config.pairs.forEach(([i, j]) => addPair(i, j));
  else addPair(Math.max(0, common), Math.max(0, b.headers.indexOf(a.headers[common])));
}

function setup(existing) {
  version++;
  byId('form').reset();
  draft = existing ? { left, right, example: !byId('example').hidden } : {};
  for (const side of ['left', 'right']) {
    const info = byId(side + 'Info');
    let generation = 0;
    info.textContent = existing ? draft[side].name + ' · ' + count(draft[side].rows.length, 'row') : '';
    byId(side + 'File').onchange = async event => {
      const file = event.target.files[0];
      if (!file) return;
      const attempt = ++generation;
      const session = version;
      draft[side] = null;
      draft.example = false;
      info.textContent = 'Reading…';
      configure(false);
      try {
        if (file.size > 10 * 1024 * 1024) throw Error('Use a file up to 10 MiB.');
        const bytes = await file.arrayBuffer();
        if (session !== version || attempt !== generation) return;
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        const data = parseCSV(text, file.name);
        draft[side] = data;
        info.textContent = count(data.rows.length, 'row') + ' · ' + count(data.headers.length, 'column');
        configure(false);
      } catch (e) {
        if (session === version && attempt === generation)
          info.textContent = e instanceof TypeError ? 'Use UTF-8 encoded CSV.' : e.message;
      }
    };
  }
  configure(existing);
  modal.showModal();
}

byId('open').onclick = () => setup(false);
byId('edit').onclick = () => setup(true);
byId('cancel').onclick = () => modal.close();
modal.onclose = () => {
  if (modal.open) return;
  version++;
  draft = null;
  byId('form').reset();
  for (const id of ['leftInfo', 'rightInfo', 'pairs', 'amount', 'error'])
    byId(id).replaceChildren();
};
byId('reset').onclick = reset;
byId('add').onclick = () => {
  const last = byId('pairs').lastElementChild;
  const columns = last ? Array.from(last.querySelectorAll('select'), s => +s.value + 1) : [0, 0];
  addPair(columns[0] % draft.left.headers.length, columns[1] % draft.right.headers.length);
};
byId('form').onsubmit = event => {
  event.preventDefault();
  const pairs = Array.from(byId('pairs').children, pair =>
    Array.from(pair.querySelectorAll('select'), s => Number(s.value)));
  try {
    show(draft.left, draft.right, { pairs, amount: Number(byId('amount').value), blanks: byId('blanks').value }, draft.example);
    modal.close();
  } catch (e) {
    byId('error').textContent = e.message;
  }
};
byId('export').onclick = () => {
  try {
    const blob = new Blob([exceptions(report, left)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = node('a');
    link.href = url;
    link.download = 'join-exceptions.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (e) {
    alert(e.message);
  }
};
reset();
