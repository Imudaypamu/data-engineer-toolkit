/* Data Engineer Toolkit - UI. */
(function () {
  'use strict';
  const { h, clear, btn, toast, copy, segmented, fmt } = window.UI;
  const T = window.Tools; const CR = window.Cron;
  const POPUP = new URLSearchParams(location.search).get('mode') === 'popup';
  if (POPUP) document.body.classList.add('popup');

  const TOOLS = [
    { id: 'aws', ic: '☁', name: 'ARN & S3', lead: 'Paste an ARN, S3 URI, S3 / console URL or SQS queue URL. You get every other form, plus console links and code snippets.', render: awsTool,
      examples: ['arn:aws:glue:us-east-1:123456789012:job/sales_etl_daily', 's3://acme-datalake/raw/orders/dt=2026-12-17/part-0000.parquet', 'https://acme-datalake.s3.eu-west-1.amazonaws.com/curated/customers/', 'arn:aws:iam::123456789012:role/GlueServiceRole', 'https://sqs.us-east-1.amazonaws.com/123456789012/orders-dlq'] },
    { id: 'cron', ic: '⏱', name: 'Cron', lead: 'Explains Unix cron, Quartz and AWS EventBridge cron() / rate() expressions, converts between them and lists the next runs.', render: cronTool,
      examples: ['cron(0 6 ? * MON-FRI *)', 'cron(15 1 L * ? *)', 'rate(30 minutes)', '*/15 9-17 * * 1-5', '0 0 2 ? * SUN#1'] },
    { id: 'time', ic: '🕒', name: 'Time', lead: 'Epoch seconds, ms, µs or ns, ISO-8601 or SQL timestamps. Shows every format, time zones and an S3 partition path.', render: timeTool,
      examples: ['now', '1797465600', '1797465600123', '2026-12-17 06:30:00', '2026-12-17T06:30:00+05:30'] },
    { id: 'decode', ic: '🔓', name: 'Decode', lead: 'Decodes JWT, Base64 (also URL-safe and gzip / zlib inside), URL encoding, hex and escaped strings. Also encodes text and computes hashes.', render: decodeTool,
      examples: ['eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6ImRlbW8ta2V5LTEifQ.eyJzdWIiOiJqYW5lIiwiaXNzIjoiaHR0cHM6Ly9jb2duaXRvLWlkcC51cy1lYXN0LTEuYW1hem9uYXdzLmNvbS91cy1lYXN0LTFfRGVtbyIsImV4cCI6MTc2NTkyOTYwMCwiaWF0IjoxNzY1OTI2MDAwLCJzY29wZSI6InJlYWQgd3JpdGUiLCJjb2duaXRvOmdyb3VwcyI6WyJkYXRhLWVuZ2luZWVycyJdfQ.c2lnbmF0dXJl', 'H4sIAAAAAAAACqtWSi1LzStRslLKL0pJLYpPLkpNLElNUdKB8jNTlKxMjHSUEnPzS0HKDC31TGsB4N8loDUAAAA=', 'select%20*%20from%20orders%20where%20dt%3D%272026-12-17%27'] },
    { id: 'json', ic: '{ }', name: 'JSON / CSV', lead: 'Format and validate JSON or JSON Lines. Convert JSON to CSV and back. Generate a PySpark StructType, Spark DDL or Athena CREATE TABLE.', render: jsonTool,
      examples: ['[{"order_id":1,"customer":{"id":"C1","tier":"gold"},"items":[{"sku":"A","qty":2}],"amount":19.5,"ts":"2026-12-17T06:30:00Z"},{"order_id":2,"customer":{"id":"C2"},"items":[],"amount":5,"ts":"2026-12-17T07:00:00Z"}]', 'id,name,amount,active\n1,Alice,10.5,true\n2,"Smith, Bob",,false'] },
    { id: 'sql', ic: '⌗', name: 'SQL', lead: 'Formats Spark SQL, Athena, Redshift or Hive queries: clause per line, indented subqueries and CTEs, uppercase keywords.', render: sqlTool,
      examples: ["with daily as (select dt, customer_id, sum(amount) total from sales where dt >= '2026-12-01' and status <> 'void' group by 1,2) select d.*, c.tier from daily d left join customers c on d.customer_id = c.id and c.active where total > 100 order by total desc limit 50"] },
    { id: 'sizing', ic: '⚙', name: 'Sizing & cost', lead: 'Spark executor sizing for EMR / YARN clusters and AWS Glue job cost per run, day and month.', render: sizingTool, examples: [] }
  ];

  const app = document.getElementById('app');
  let state = { tool: 'aws', inputs: {} };
  const nav = h('nav', { class: 'nav', role: 'tablist' });
  const main = h('main', { class: 'main' });
  app.appendChild(h('div', { class: 'shell' },
    h('aside', { class: 'side' },
      h('div', { class: 'brand' }, h('div', { class: 'logo' }, 'DE'), h('div', null, h('b', null, 'Data Engineer Toolkit'), h('span', { class: 'subtle' }, 'Offline · nothing leaves the browser'))),
      nav,
      POPUP ? h('div', { class: 'mt-8', style: { padding: '0 4px' } }, h('a', { onclick: () => { chrome.tabs.create({ url: chrome.runtime.getURL('pages/toolkit.html#' + state.tool) }); window.close(); } }, '↗ Open in a tab')) : null),
    main));

  function save() { chrome.storage.local.set({ deState: state }).catch(() => {}); }
  function select(id, input) {
    state.tool = id; if (input !== undefined) state.inputs[id] = input; save();
    [...nav.children].forEach((b) => { b.classList.toggle('active', b.dataset.id === id); b.setAttribute('aria-selected', b.dataset.id === id); });
    const tool = TOOLS.find((t) => t.id === id);
    clear(main);
    main.appendChild(h('h2', null, tool.name));
    main.appendChild(h('p', { class: 'lead' }, tool.lead));
    tool.render(main, tool);
    if (!POPUP) history.replaceState(null, '', '#' + id);
  }
  TOOLS.forEach((t) => nav.appendChild(h('button', { role: 'tab', dataset: { id: t.id }, onclick: () => select(t.id) }, h('span', { class: 'ic', 'aria-hidden': 'true' }, t.ic), t.name)));

  // ---------------------------------------------------------------- shared bits
  function inputBox(tool, onChange, opts = {}) {
    const ta = h('textarea', { class: 'input io', placeholder: opts.placeholder || 'Paste here…', spellcheck: 'false', style: opts.rows ? { minHeight: opts.rows * 20 + 'px' } : null });
    ta.value = state.inputs[tool.id] !== undefined ? state.inputs[tool.id] : (opts.default || '');
    const hint = h('div');
    let timer;
    const fire = () => {
      state.inputs[tool.id] = ta.value; save();
      const d = T.detect(ta.value);
      clear(hint);
      if (d && d !== tool.id && !(tool.id === 'json' && d === 'json')) {
        const target = TOOLS.find((t) => t.id === d);
        hint.appendChild(h('div', { class: 'mt-8' }, h('button', { class: 'chip', onclick: () => select(d, ta.value) }, `Looks like ${target.name} → open there`)));
      }
      onChange(ta.value);
    };
    ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(fire, 120); });
    const ex = tool.examples && tool.examples.length ? h('div', { class: 'examples' }, h('span', { class: 'subtle' }, 'Try:'), tool.examples.map((e) => h('button', { title: e, onclick: () => { ta.value = e; fire(); } }, e.length > 48 ? e.slice(0, 46) + '…' : e))) : null;
    setTimeout(fire, 0);
    return h('div', null, ta, ex, hint);
  }
  function out(title, body, tools) {
    return h('section', { class: 'out' }, h('div', { class: 'head' }, h('span', null, title), h('span', { class: 'sp' }), tools || null), body);
  }
  function rows(list) {
    return h('div', { class: 'rows' }, list.filter((r) => r && r[1] !== undefined && r[1] !== null && r[1] !== '').map(([k, v, link]) => h('div', { class: 'r' },
      h('span', { class: 'k' }, k), h('span', { class: 'v' }, link ? h('a', { href: v, target: '_blank', rel: 'noopener' }, String(v)) : String(v)),
      btn('Copy', () => copy(String(v)), { sm: true, kind: 'ghost' }))));
  }
  const pre = (text) => h('pre', null, text);
  const copyBtn = (getText) => btn('Copy', () => copy(typeof getText === 'function' ? getText() : getText), { sm: true });
  function download(name, text, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: type || 'text/plain' })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------------------------------------------------------------- AWS
  function awsTool(el, tool) {
    const res = h('div');
    el.appendChild(inputBox(tool, (v) => {
      clear(res); const t = v.trim(); if (!t) return;
      const sqsArn = T.sqsArnFromUrl(t);
      const arn = T.parseArn(sqsArn || t);
      if (arn && arn.service !== 's3') {
        const link = T.consoleUrl(arn);
        res.appendChild(out('ARN parts', rows([
          ['Partition', arn.partition], ['Service', arn.service], ['Region', arn.region || '(global)'], ['Account', arn.account],
          ['Resource type', arn.resourceType], ['Resource', arn.resource], ['Qualifier', arn.qualifier], ['ARN', arn.raw],
          arn.service === 'sqs' ? ['Queue URL', T.sqsUrlFromArn(arn)] : null,
          arn.service === 'iam' && arn.resourceType === 'role' ? ['Assume role (CLI)', `aws sts assume-role --role-arn ${arn.raw} --role-session-name de-toolkit`] : null,
          arn.service === 'glue' && arn.resourceType === 'job' ? ['Start run (CLI)', `aws glue start-job-run --job-name ${arn.resource} --region ${arn.region}`] : null,
          arn.service === 'lambda' ? ['Invoke (CLI)', `aws lambda invoke --function-name ${arn.raw} --region ${arn.region} out.json`] : null,
          arn.service === 'states' && arn.resourceType === 'stateMachine' ? ['Start (CLI)', `aws stepfunctions start-execution --state-machine-arn ${arn.raw}`] : null,
          ['Console', link, true]
        ])));
        return;
      }
      const s3 = T.parseS3(t);
      if (s3) {
        res.appendChild(out(`s3://${s3.bucket}/${s3.key}`, rows(Object.entries(T.s3Forms(s3)).map(([k, v]) => [k, v, k === 'Console' || k.startsWith('HTTPS')]))));
        if (!s3.region) res.appendChild(h('div', { class: 'subtle mt-8' }, 'Region not in the input. HTTPS and console links assume us-east-1. Use a regional URL to change it.'));
        return;
      }
      res.appendChild(h('div', { class: 'err' }, 'Not an ARN, S3 location or SQS URL.'));
    }, { placeholder: 'arn:aws:… · s3://bucket/key · https://bucket.s3.region.amazonaws.com/key · S3 console URL', rows: 3 }));
    el.appendChild(res);
  }

  // ---------------------------------------------------------------- cron
  function cronTool(el, tool) {
    const res = h('div'); let tz = 'UTC';
    const zones = ['UTC', Intl.DateTimeFormat().resolvedOptions().timeZone].concat(T.ZONES).filter((z, i, a) => z && a.indexOf(z) === i);
    let last = '';
    const draw = (v) => {
      last = v; clear(res); const t = v.trim(); if (!t) return;
      let s;
      try { s = CR.parse(t); } catch (e) { res.appendChild(h('div', { class: 'err' }, e.message)); return; }
      res.appendChild(h('div', { class: 'desc' }, s.describe()));
      res.appendChild(h('div', { class: 'subtle' }, { unix: 'Unix cron (5 fields)', quartz: 'Quartz / Spring (seconds first)', eventbridge: 'AWS EventBridge cron (UTC unless EventBridge Scheduler sets a time zone)', rate: 'AWS rate() expression' }[s.kind]));
      const lint = CR.lint(s);
      if (lint.length) res.appendChild(h('div', { class: 'list mt-8' }, lint.map((l) => h('div', { class: 'list-item' }, window.UI.badge(l.severity, l.severity), h('div', null, h('div', { class: 'title' }, l.title), h('div', { class: 'desc' }, l.detail))))));
      const cols = h('div', { class: 'cols2' });
      if (s.kind !== 'rate') { const c = CR.convert(s); cols.appendChild(out('Same schedule as', rows([['Unix cron', c.unix || '(not expressible)'], ['Quartz', c.quartz], ['EventBridge', c.eventbridge || '(not expressible)'], ['Airflow', c.unix ? `schedule="${c.unix}"` : null]]))); }
      const tzSel = h('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { tz = e.target.value; draw(last); } }, zones.map((z) => h('option', { value: z, selected: z === tz }, z)));
      const runs = s.next(10, Date.now(), tz);
      cols.appendChild(out('Next 10 runs', h('div', { class: 'rows' }, runs.map((d) => h('div', { class: 'r' },
        h('span', { class: 'k' }, T.relative(+d)),
        h('span', { class: 'v' }, new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: s.fields && s.fields.second.values.size > 1 ? '2-digit' : undefined, hour12: false }).format(d)),
        h('span', { class: 'subtle' }, d.toISOString().slice(11, 16) + 'Z')))), tzSel));
      res.appendChild(cols);
    };
    el.appendChild(inputBox(tool, draw, { placeholder: 'cron(0 6 ? * MON-FRI *) · */5 * * * * · rate(1 hour)', rows: 2 }));
    el.appendChild(res);
  }

  // ---------------------------------------------------------------- time
  function timeTool(el, tool) {
    const res = h('div'); let timer = null;
    const draw = (v) => {
      clear(res); clearInterval(timer);
      const p = T.parseTime(v);
      if (!p) { if (v.trim()) res.appendChild(h('div', { class: 'err' }, 'Not a timestamp. Try epoch seconds / ms, 2026-12-17 06:30:00 or an ISO-8601 date.')); return; }
      const paint = () => {
        const ms = p.unit === 'now' ? Date.now() : p.ms; const i = T.timeInfo(ms);
        clear(res);
        res.appendChild(h('div', { class: 'big' }, i.iso));
        res.appendChild(h('div', { class: 'subtle' }, `${p.unit === 'now' ? 'Current time (live)' : 'Read as ' + p.unit} · ${i.relative}`));
        const cols = h('div', { class: 'cols2 mt-16' });
        cols.appendChild(out('Formats', rows([['Epoch seconds', i.seconds], ['Epoch milliseconds', i.millis], ['Epoch microseconds', i.micros], ['Epoch nanoseconds', i.nanos], ['ISO-8601 (UTC)', i.iso], ['SQL timestamp (UTC)', i.sql], ['RFC 2822', i.rfc2822], ['Day of year', i.dayOfYear], ['ISO week', i.isoWeek], ['Quarter', 'Q' + i.quarter], ['S3 partition path', i.partition]])));
        cols.appendChild(out('Time zones', h('div', { class: 'rows' }, i.zones.map((z) => h('div', { class: 'r' }, h('span', { class: 'k' }, z.zone), h('span', { class: 'v' }, z.text), btn('Copy', () => copy(z.text), { sm: true, kind: 'ghost' }))))));
        res.appendChild(cols);
      };
      paint();
      if (p.unit === 'now') timer = setInterval(paint, 1000);
    };
    el.appendChild(inputBox(tool, draw, { placeholder: 'now · 1797465600 · 1797465600123 · 2026-12-17T06:30:00Z', rows: 2, default: 'now' }));
    el.appendChild(res);
  }

  // ---------------------------------------------------------------- decode
  function decodeTool(el, tool) {
    const res = h('div'); let mode = 'decode'; let last = '';
    const draw = async (v) => {
      last = v; const t = v; const token = {}; res._token = token;
      clear(res); if (!t.trim()) return;
      const blocks = [];
      if (mode === 'decode') {
        const all = await T.decodeAll(t);
        if (res._token !== token) return;
        if (!all.length) blocks.push(h('div', { class: 'err' }, 'Nothing to decode: not JWT, Base64, URL-encoded or hex. Switch to Encode to encode it.'));
        all.forEach((d) => {
          if (d.kind === 'jwt') {
            const j = d.value;
            blocks.push(out(h('span', null, 'JWT ', j.expired === null ? null : h('span', { class: 'badge2 ' + (j.expired ? 'bad' : 'ok') }, j.expired ? 'expired ' + j.expiresIn : 'valid, expires ' + j.expiresIn)), h('div', null,
              rows([['Algorithm', j.header.alg], ['Type', j.header.typ], ['Key id', j.header.kid], ['Issuer', j.issuer], ['Subject', j.subject], ...Object.entries(j.claims).map(([k, val]) => [k, val])]),
              h('div', { class: 'cols2', style: { padding: '0 12px 12px' } }, out('Header', pre(JSON.stringify(j.header, null, 2))), out('Payload', pre(JSON.stringify(j.payload, null, 2)), copyBtn(JSON.stringify(j.payload, null, 2))))),
              h('span', { class: 'subtle' }, 'Signature not verified')));
          } else {
            let pretty = d.value;
            try { if (/^\s*[[{]/.test(d.value)) pretty = JSON.stringify(JSON.parse(d.value), null, 2); } catch (e) { /* not json */ }
            blocks.push(out(d.label, pre(pretty), copyBtn(pretty)));
          }
        });
      } else if (mode === 'encode') {
        blocks.push(out('Encoded', rows(T.encodeAll(t).map((e) => [e.label, e.value]))));
        try { const gz = await T.gzipB64(t); if (res._token !== token) return; blocks.push(out('gzip → Base64', pre(gz), copyBtn(gz))); } catch (e) { /* no CompressionStream */ }
      } else {
        const hs = await T.hashes(t); if (res._token !== token) return;
        blocks.push(out('Hashes (UTF-8)', rows(hs.map((x) => [x.label, x.value]))));
      }
      clear(res); blocks.forEach((b) => res.appendChild(b));
    };
    el.appendChild(h('div', { class: 'bar' }, segmented([{ value: 'decode', label: 'Decode' }, { value: 'encode', label: 'Encode' }, { value: 'hash', label: 'Hash' }], mode, (m) => { mode = m; draw(last); })));
    el.appendChild(inputBox(tool, draw, { placeholder: 'JWT, Base64, URL-encoded text, hex…', rows: 4 }));
    el.appendChild(res);
  }

  // ---------------------------------------------------------------- JSON / CSV
  function jsonTool(el, tool) {
    const res = h('div'); let mode = 'format'; let last = ''; let table = 'my_table';
    const draw = (v) => {
      last = v; clear(res); const t = v.trim(); if (!t) return;
      const looksCsv = !/^[[{]/.test(t) && T.detectDelimiter(t);
      if (mode === 'csv2json' || (looksCsv && mode !== 'csv2json')) {
        const r = T.csvToJson(t);
        const json = JSON.stringify(r.rows, null, 2);
        res.appendChild(h('div', { class: 'subtle mt-8' }, `CSV detected: ${r.rows.length} rows × ${r.columns.length} columns, delimiter ${JSON.stringify(r.delimiter)}`));
        if (mode === 'schema') { schema(r.rows); return; }
        res.appendChild(out('JSON', pre(json), [copyBtn(json), btn('Download', () => download('data.json', json, 'application/json'), { sm: true })]));
        return;
      }
      const p = T.parseJsonLoose(t);
      if (p.error) { res.appendChild(h('div', { class: 'err' }, `Invalid JSON${p.error.line ? ` at line ${p.error.line}, column ${p.error.col}` : ''}: ${p.error.message}`)); return; }
      const rowsN = Array.isArray(p.value) ? p.value.length : 1;
      res.appendChild(h('div', { class: 'subtle mt-8' }, `${p.format === 'jsonl' ? 'JSON Lines' : 'Valid JSON'} · ${rowsN} ${rowsN === 1 ? 'record' : 'records'} · ${fmt.bytes(new Blob([t]).size)}`));
      if (mode === 'format') { const s = JSON.stringify(p.value, null, 2); res.appendChild(out('Formatted', pre(s), [copyBtn(s), btn('Download', () => download('data.json', s, 'application/json'), { sm: true })])); }
      if (mode === 'minify') { const s = p.format === 'jsonl' ? p.value.map((x) => JSON.stringify(x)).join('\n') : JSON.stringify(p.value); res.appendChild(out(p.format === 'jsonl' ? 'JSON Lines (compact)' : 'Minified', pre(s), copyBtn(s))); }
      if (mode === 'jsonl') { const s = T.rowsOf(p.value).map((x) => JSON.stringify(x)).join('\n'); res.appendChild(out('JSON Lines', pre(s), [copyBtn(s), btn('Download', () => download('data.jsonl', s), { sm: true })])); }
      if (mode === 'json2csv') { const c = T.jsonToCsv(p.value); res.appendChild(out(`CSV · ${c.rows} rows × ${c.columns.length} columns (nested keys flattened with dots)`, pre(c.csv), [copyBtn(c.csv), btn('Download', () => download('data.csv', c.csv, 'text/csv'), { sm: true })])); }
      if (mode === 'schema') schema(p.value);
    };
    function schema(value) {
      const sc = T.schemaOutputs(value, { table });
      const name = h('input', { class: 'input', value: table, style: { width: '200px' }, oninput: (e) => { table = e.target.value.replace(/[^\w.]/g, '_') || 'my_table'; } , onchange: () => draw(last) });
      res.appendChild(h('div', { class: 'bar' }, h('span', { class: 'subtle' }, `${sc.fields} top-level fields. Table name`), name));
      res.appendChild(out('PySpark StructType', pre(sc.pyspark), copyBtn(sc.pyspark)));
      res.appendChild(out('Spark DDL (spark.read.schema("…") / CREATE TABLE)', pre(sc.ddl), copyBtn(sc.ddl)));
      res.appendChild(out('Athena / Glue Data Catalog table', pre(sc.athena), copyBtn(sc.athena)));
    }
    el.appendChild(h('div', { class: 'bar' }, segmented([{ value: 'format', label: 'Format' }, { value: 'minify', label: 'Minify' }, { value: 'jsonl', label: '→ JSON Lines' }, { value: 'json2csv', label: '→ CSV' }, { value: 'csv2json', label: 'CSV →' }, { value: 'schema', label: 'Schema' }], mode, (m) => { mode = m; draw(last); })));
    el.appendChild(inputBox(tool, draw, { placeholder: 'JSON, JSON Lines or CSV…', rows: 7 }));
    el.appendChild(res);
  }

  // ---------------------------------------------------------------- SQL
  function sqlTool(el, tool) {
    const res = h('div'); let upper = true; let indent = '  '; let minify = false; let last = '';
    const draw = (v) => {
      last = v; clear(res); if (!v.trim()) return;
      const s = minify ? T.minifySql(v) : T.formatSql(v, { uppercase: upper, indent });
      res.appendChild(out(minify ? 'Minified SQL' : 'Formatted SQL', pre(s), copyBtn(s)));
    };
    el.appendChild(h('div', { class: 'bar' },
      segmented([{ value: 'f', label: 'Format' }, { value: 'm', label: 'Minify' }], 'f', (m) => { minify = m === 'm'; draw(last); }),
      segmented([{ value: 'up', label: 'UPPER keywords' }, { value: 'keep', label: 'Keep case' }], 'up', (m) => { upper = m === 'up'; draw(last); }),
      segmented([{ value: '  ', label: '2 spaces' }, { value: '    ', label: '4 spaces' }], '  ', (m) => { indent = m; draw(last); })));
    el.appendChild(inputBox(tool, draw, { placeholder: 'select … from … where …', rows: 7 }));
    el.appendChild(res);
  }

  // ---------------------------------------------------------------- sizing
  function sizingTool(el) {
    const num = (label, v, step) => { const i = h('input', { class: 'input', type: 'number', value: v, min: 0, step: step || 1 }); return [h('label', null, label, i), i]; };
    // Spark
    const [l1, cores] = num('Cores per node', 16); const [l2, mem] = num('Memory per node (GB)', 128); const [l3, nodes] = num('Worker nodes', 10); const [l4, cpe] = num('Cores per executor', 5);
    const sparkOut = h('div');
    const calcSpark = () => {
      const r = T.sparkSizing({ nodeCores: +cores.value, nodeMemGb: +mem.value, nodes: +nodes.value, coresPerExec: Math.max(1, +cpe.value) });
      const conf = `--num-executors ${r.executors} \\\n--executor-cores ${r.cores} \\\n--executor-memory ${r.memoryGb}g \\\n--conf spark.executor.memoryOverhead=${r.overheadMb}m \\\n--conf spark.sql.shuffle.partitions=${r.parallelism} \\\n--conf spark.default.parallelism=${r.parallelism}`;
      clear(sparkOut);
      sparkOut.appendChild(window.UI.kpis([{ label: 'Executors', value: String(r.executors), foot: `${r.executorsPerNode} per node` }, { label: 'Heap / executor', value: r.memoryGb + ' GB', foot: `+ ${r.overheadMb} MB overhead` }, { label: 'Total cores', value: String(r.totalCores), foot: `${r.parallelism} partitions` }]));
      sparkOut.appendChild(out('spark-submit', pre(conf), copyBtn(conf)));
    };
    [cores, mem, nodes, cpe].forEach((i) => i.addEventListener('input', calcSpark));
    el.appendChild(out('Spark on EMR / YARN', h('div', { style: { padding: '12px' } }, h('div', { class: 'form' }, l1, l2, l3, l4), sparkOut, h('div', { class: 'subtle mt-8' }, 'Leaves 1 core and 1 GB per node for the OS and Hadoop daemons, and one executor for the YARN application master.'))));
    calcSpark();
    // Glue
    const type = h('select', { class: 'input' }, Object.keys(T.GLUE_WORKERS).map((k) => h('option', { value: k, selected: k === 'G.1X' }, `${k} (${T.GLUE_WORKERS[k]} DPU)`)));
    const [g2, workers] = num('Workers', 10); const [g3, minutes] = num('Run time (minutes)', 30); const [g4, runs] = num('Runs per day', 24); const [g5, price] = num('USD per DPU-hour', 0.44, 0.01);
    const flex = h('input', { type: 'checkbox' });
    const glueOut = h('div');
    const calcGlue = () => {
      const r = T.glueCost({ workerType: type.value, workers: +workers.value, minutes: +minutes.value, runsPerDay: +runs.value, pricePerDpuHour: +price.value, flex: flex.checked });
      clear(glueOut);
      glueOut.appendChild(window.UI.kpis([{ label: 'Per run', value: fmt.money(r.perRun), foot: `${r.dpu} DPU × ${fmt.num(r.dpuHours, 2)} DPU-h` }, { label: 'Per day', value: fmt.money(r.perDay) }, { label: 'Per month (30 d)', value: fmt.money(r.perMonth), status: r.perMonth > 1000 ? 'warning' : '' }]));
    };
    [type, workers, minutes, runs, price, flex].forEach((i) => i.addEventListener('input', calcGlue));
    el.appendChild(out('AWS Glue job cost', h('div', { style: { padding: '12px' } }, h('div', { class: 'form' }, h('label', null, 'Worker type', type), g2, g3, g4, g5, h('label', { style: { flexDirection: 'row', alignItems: 'center', gap: '6px' } }, flex, 'Flex execution ($0.29)')), glueOut,
      h('div', { class: 'subtle mt-8' }, 'Glue 2.0+ bills per second with a 1-minute minimum. Check the price for your region.'))));
    calcGlue();
  }

  // ---------------------------------------------------------------- start
  (async () => {
    const got = await chrome.storage.local.get(['deState', 'pending']);
    if (got.deState) state = Object.assign(state, got.deState, { inputs: Object.assign({}, got.deState.inputs) });
    let start = (location.hash || '').slice(1) || state.tool;
    if (got.pending && Date.now() - got.pending.at < 60000) {
      start = got.pending.tool; state.inputs[start] = got.pending.text;
      await chrome.storage.local.remove('pending');
    }
    select(TOOLS.some((t) => t.id === start) ? start : 'aws');
  })();
})();
