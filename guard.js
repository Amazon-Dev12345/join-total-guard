(function () {
  'use strict';

  // Lines are 1-based physical lines in the file, including the header.
  function parseCSV(source, name = 'CSV') {
    const text = source.replace(/^\uFEFF/, '');
    let fields = [], value = '', quoted = false, closed = false;
    let line = 1, start = 1, cells = 0, headers;
    const rows = [];
    function finishField() {
      if (++cells > 1000000 || fields.length >= 256)
        throw Error('Use at most 256 columns and one million cells per file.');
      fields.push(value);
      value = '';
      closed = false;
    }
    function finishRow() {
      if (!fields.length && !closed && !value) return; // Empty physical line.
      finishField();
      if (!headers) {
        headers = fields;
        if (headers.some(h => !h.trim()) || new Set(headers).size !== headers.length)
          throw Error('Use nonempty, distinct column names in the first row.');
      } else {
        if (fields.length !== headers.length)
          throw Error(`Line ${start} has ${fields.length} fields. Expected ${headers.length}.`);
        if (rows.length >= 100000) throw Error('Use at most 100,000 data rows per file.');
        rows.push({ line: start, fields });
      }
      fields = [];
    }
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '\r' || c === '\n') {
        const crlf = c === '\r' && text[i + 1] === '\n';
        if (quoted) value += crlf ? '\r\n' : c;
        else finishRow();
        if (crlf) i++;
        line++;
        if (!quoted) start = line;
      } else if (quoted) {
        if (c !== '"') value += c;
        else if (text[i + 1] === '"') { value += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (c === ',') finishField();
      else if (c === '"' && !value && !closed) quoted = true;
      else if (closed || c === '"') throw Error(`Unexpected character near a quote on line ${line}.`);
      else value += c;
    }
    if (quoted) throw Error(`Unclosed quote in the row starting on line ${start}.`);
    finishRow();
    if (!headers) throw Error('Choose a CSV with a header row.');
    const id = headers.findIndex(h => /(^|[ _-])id$/i.test(h));
    return { name, headers, rows, label: Math.max(0, id) };
  }

  function amounts(left, column) {
    let places = 0;
    const bad = [];
    const parts = left.rows.map(row => {
      const value = row.fields[column].trim();
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ||
          value.replace(/\D/g, '').length > 100) {
        bad.push(row.line);
        return;
      }
      const [whole, fraction = ''] = value.split('.');
      places = Math.max(places, fraction.length);
      return { whole, fraction };
    });
    if (bad.length) {
      const lines = bad.slice(0, 5).join(', ') + (bad.length > 5 ? ', …' : '');
      throw Error(`Invalid amount in “${left.headers[column]}” on line${bad.length > 1 ? 's' : ''} ${lines}. Use plain numbers with up to 100 digits, e.g. -12.50.`);
    }
    // A single power-of-ten scale keeps sums and multiplication exact.
    const values = parts.map(({ whole, fraction }) =>
      BigInt(whole + fraction.padEnd(places, '0')));
    return { places, values };
  }

  function decimal(value, places, group = false) {
    const digits = (value < 0n ? -value : value).toString().padStart(places + 1, '0');
    const whole = places ? digits.slice(0, -places) : digits;
    return (value < 0n ? '-' : '') +
      (group ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole) +
      (places ? '.' + digits.slice(-places) : '');
  }

  // JSON encodes an ordered tuple without delimiter collisions or numeric coercion.
  function key(row, columns, blanks) {
    const tuple = columns.map(i => row.fields[i]);
    if (blanks === 'skip' && tuple.includes('')) return null;
    return JSON.stringify(tuple);
  }

  // Only build the diagnostic index when someone inspects an unmatched row.
  // A similar key is never used in counts, totals or exception exports.
  function mismatchGuide(right, keys, blanks) {
    let similar;
    const folded = (row, columns) =>
      JSON.stringify(columns.map(i => row.fields[i].trim().toLowerCase()));
    return item => {
      if (item.status !== 'unmatched') return null;
      if (blanks === 'skip') {
        const empty = keys[0].filter(i => item.row.fields[i] === '');
        if (empty.length) return { empty };
      }
      if (!similar) {
        similar = new Map();
        for (const row of right.rows) {
          if (blanks === 'skip' && keys[1].some(i => row.fields[i] === '')) continue;
          const value = folded(row, keys[1]);
          if (!similar.has(value)) similar.set(value, []);
          similar.get(value).push(row);
        }
      }
      const candidates = similar.get(folded(item.row, keys[0]));
      if (!candidates) return null;
      return {
        total: candidates.length,
        examples: candidates.slice(0, 3).map(row => ({
          row,
          differences: keys[0].flatMap((a, n) => {
            const b = keys[1][n];
            return item.row.fields[a] === row.fields[b] ? [] : [[a, b]];
          })
        }))
      };
    };
  }

  function analyze(left, right, { pairs, amount, blanks }) {
    if (!['skip', 'match'].includes(blanks)) throw Error('Choose how to handle blank keys.');
    if (!pairs.length) throw Error('Choose at least one pair of key columns.');
    const keys = [left, right].map((table, side) => {
      const indexes = pairs.map(pair => pair[side]);
      if (indexes.some(i => !Number.isInteger(i) || !table.headers[i]) ||
          new Set(indexes).size !== indexes.length)
        throw Error('Select each key column only once per file.');
      return indexes;
    });
    if (!Number.isInteger(amount) || !left.headers[amount]) throw Error('Choose a left-side amount.');
    const { places, values } = amounts(left, amount);
    const index = new Map();
    for (const row of right.rows) {
      const k = key(row, keys[1], blanks);
      if (k === null) continue;
      if (!index.has(k)) index.set(k, []);
      index.get(k).push(row);
    }
    const counts = { multiple: 0, single: 0, unmatched: 0 };
    let before = 0n, after = 0n, size = 0;
    const rows = left.rows.map((row, i) => {
      const matches = index.get(key(row, keys[0], blanks)) || [];
      const status = matches.length > 1 ? 'multiple' : matches.length ? 'single' : 'unmatched';
      counts[status]++;
      const copies = Math.max(1, matches.length);
      const total = values[i] * BigInt(copies);
      size += copies;
      before += values[i];
      after += total;
      return { row, matches, status, before: values[i], after: total, change: total - values[i] };
    });
    return { rows, counts, places, before, after, change: after - before, size, keys,
      explain: mismatchGuide(right, keys, blanks) };
  }

  function quote(text) {
    // All arbitrary source text is quoted and spreadsheet formula initiators escaped.
    const safe = /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  }

  function exceptions(report, left) {
    const lines = ['left_line,left_label,key_values,status,matches,right_lines,before,after,change'];
    const references = new Map();
    let length = 0;
    for (const item of report.rows) {
      if (item.status === 'single') continue;
      const { row, matches, status } = item;
      if (!references.has(matches)) references.set(matches, matches.map(r => r.line).join('|'));
      const rightLines = references.get(matches);
      const values = report.keys[0].map(i => row.fields[i]);
      const line = [row.line, quote(row.fields[left.label]), quote(JSON.stringify(values)), status,
        matches.length, quote(rightLines), ...[item.before, item.after, item.change]
          .map(v => decimal(v, report.places))].join(',');
      length += line.length + 2;
      if (length > 10000000) throw Error('Exception report exceeds 10 million characters. Try a smaller input.');
      lines.push(line);
    }
    return lines.join('\r\n') + '\r\n';
  }

  const api = { parseCSV, analyze, decimal, exceptions };
  if (typeof module !== 'undefined') module.exports = api;
  else window.JoinGuard = api;
})();
