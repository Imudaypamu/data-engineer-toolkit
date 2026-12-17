/*
 * Data Engineer Toolkit - pure tool logic (browser + Node).
 * AWS ARN / S3 conversions, time, decoders, JSON <-> CSV, schema inference, SQL formatter, sizing.
 */
(function (root) {
  'use strict';

  // ================================================================ detect
  function detect(text) {
    const t = String(text || '').trim();
    if (!t) return null;
    if (/^arn:aws[\w-]*:/.test(t) || /^s3[an]?:\/\//i.test(t) || /^https?:\/\/[^\s]*(\.s3[.-]|\/\/s3[.-]|s3\.console\.aws|sqs\.[a-z0-9-]+\.amazonaws)/i.test(t)) return 'aws';
    if (/^eyJ[\w-]*\.eyJ[\w-]*\.[\w-]*$/.test(t)) return 'decode';
    if (/^(cron|rate)\(.*\)$/i.test(t) || /^@(yearly|annually|monthly|weekly|daily|midnight|hourly)$/i.test(t)) return 'cron';
    if (/^([\d*?LW#/,-]+|[A-Z]{3}(-[A-Z]{3})?)(\s+([\d*?LW#/,-]+|[A-Za-z]{3}([-,][A-Za-z]{3})*)){4,6}$/.test(t)) return 'cron';
    if (/^\d{9,19}(\.\d+)?$/.test(t) || /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(t)) return 'time';
    if (/^[[{]/.test(t)) return 'json';
    if (/^\s*(select|with|insert|create|update|delete|merge|alter|drop|msck)\b/i.test(t)) return 'sql';
    const lines = t.split(/\r?\n/).filter(Boolean);
    if (lines.length >= 2 && /^\{/.test(lines[0])) return 'json';
    if (lines.length >= 2 && detectDelimiter(lines.slice(0, 5).join('\n'))) return 'json';
    if (/^[A-Za-z0-9+/_-]{16,}={0,2}$/.test(t) || /%[0-9A-F]{2}/i.test(t)) return 'decode';
    return null;
  }

  // ================================================================ AWS
  function parseArn(arn) {
    const m = /^arn:(aws[\w-]*):([\w-]+):([\w-]*):(\d{12}|aws)?:(.+)$/.exec(String(arn || '').trim());
    if (!m) return null;
    const [, partition, service, region, account, res] = m;
    let resourceType = ''; let resource = res; let qualifier = '';
    const sm = /^([\w-]+)([/:])(.+)$/.exec(res);
    if (sm && service !== 's3') { resourceType = sm[1]; resource = sm[3]; }
    if (service === 'lambda') { const p = resource.split(':'); resource = p[0]; qualifier = p[1] || ''; }
    return { partition, service, region, account: account || '', resourceType, resource, qualifier, raw: String(arn).trim() };
  }

  function consoleHost(region, partition) {
    if (partition === 'aws-cn') return `https://${region || 'cn-north-1'}.console.amazonaws.cn`;
    if (partition === 'aws-us-gov') return `https://${region || 'us-gov-west-1'}.console.amazonaws-us-gov.com`;
    return `https://${region || 'us-east-1'}.console.aws.amazon.com`;
  }

  /** Console deep link for an ARN (common data-engineering services). */
  function consoleUrl(a) {
    if (!a) return null;
    const r = a.region; const host = consoleHost(r, a.partition); const enc = encodeURIComponent;
    const q = `?region=${r}`;
    switch (a.service) {
      case 's3': { const [bucket, ...k] = a.resource.split('/'); const key = k.join('/'); return key ? `https://s3.console.aws.amazon.com/s3/object/${bucket}?prefix=${enc(key)}` : `https://s3.console.aws.amazon.com/s3/buckets/${bucket}`; }
      case 'iam': return `https://console.aws.amazon.com/iam/home#/${({ role: 'roles/details', user: 'users/details', policy: 'policies/details', group: 'groups/details' })[a.resourceType] || a.resourceType}/${a.resourceType === 'policy' ? enc(a.raw) : enc(a.resource.split('/').pop())}`;
      case 'lambda': return `${host}/lambda/home${q}#/functions/${enc(a.resource)}`;
      case 'glue':
        if (a.resourceType === 'job') return `${host}/gluestudio/home${q}#/editor/job/${enc(a.resource)}/details`;
        if (a.resourceType === 'crawler') return `${host}/glue/home${q}#/v2/data-catalog/crawlers/view/${enc(a.resource)}`;
        if (a.resourceType === 'table') { const [db, tbl] = a.resource.split('/'); return `${host}/glue/home${q}#/v2/data-catalog/tables/view/${enc(tbl)}?database=${enc(db)}`; }
        if (a.resourceType === 'database') return `${host}/glue/home${q}#/v2/data-catalog/databases/view/${enc(a.resource)}`;
        return `${host}/glue/home${q}`;
      case 'states': return `${host}/states/home${q}#/${a.resourceType === 'execution' ? 'v2/executions/details' : 'statemachines/view'}/${enc(a.raw)}`;
      case 'dynamodb': return `${host}/dynamodbv2/home${q}#table?name=${enc(a.resource.split('/')[0])}`;
      case 'sqs': return `${host}/sqs/v3/home${q}#/queues/${enc(sqsUrlFromArn(a))}`;
      case 'sns': return `${host}/sns/v3/home${q}#/topic/${a.raw}`;
      case 'kinesis': return `${host}/kinesis/home${q}#/streams/details/${enc(a.resource)}/monitoring`;
      case 'firehose': return `${host}/firehose/home${q}#/details/${enc(a.resource)}/monitoring`;
      case 'logs': return `${host}/cloudwatch/home${q}#logsV2:log-groups/log-group/${enc(enc(a.resource.replace(/:\*$/, '')))}`;
      case 'ec2': return a.resourceType === 'instance' ? `${host}/ec2/home${q}#InstanceDetails:instanceId=${a.resource}` : `${host}/ec2/home${q}`;
      case 'rds': return `${host}/rds/home${q}#database:id=${enc(a.resource)}`;
      case 'secretsmanager': return `${host}/secretsmanager/secret${q}&name=${enc(a.resource.replace(/-[A-Za-z0-9]{6}$/, ''))}`;
      case 'athena': return `${host}/athena/home${q}#/workgroups/details/${enc(a.resource)}`;
      case 'ecr': return `${host}/ecr/repositories/private/${a.account}/${a.resource}${q}`;
      case 'cloudformation': return `${host}/cloudformation/home${q}#/stacks/stackinfo?stackId=${enc(a.raw)}`;
      case 'elasticmapreduce': return `${host}/emr/home${q}#/clusterDetails/${a.resource}`;
      case 'kms': return `${host}/kms/home${q}#/kms/keys/${a.resource}`;
      case 'events': return `${host}/events/home${q}#/eventbus/default/rules/${enc(a.resource.split('/').pop())}`;
      case 'redshift': return `${host}/redshiftv2/home${q}#cluster-details?cluster=${enc(a.resource)}`;
      case 'airflow': return `${host}/mwaa/home${q}#environments/${enc(a.resource)}`;
      default: return `${host}/${a.service}/home${q}`;
    }
  }
  function sqsUrlFromArn(a) { return `https://sqs.${a.region}.amazonaws.com/${a.account}/${a.resource}`; }
  function sqsArnFromUrl(url) {
    const m = /^https:\/\/sqs\.([a-z0-9-]+)\.amazonaws\.com(?:\.cn)?\/(\d{12})\/([\w.-]+)$/.exec(String(url).trim());
    return m ? `arn:aws:sqs:${m[1]}:${m[2]}:${m[3]}` : null;
  }

  /** Parse any S3 location form into {bucket, key, region}. */
  function parseS3(input) {
    const t = String(input || '').trim();
    let m;
    if ((m = /^s3[an]?:\/\/([^/]+)\/?(.*)$/i.exec(t))) return { bucket: m[1], key: m[2], region: '' };
    if ((m = /^arn:aws[\w-]*:s3:::([^/]+)\/?(.*)$/.exec(t))) return { bucket: m[1], key: m[2], region: '' };
    let u; try { u = new URL(t); } catch (e) { return null; }
    const path = decodeURIComponent(u.pathname.replace(/^\//, ''));
    if (/s3\.console\.aws\.amazon\.com$/.test(u.hostname) || /console\.aws\.amazon\.com$/.test(u.hostname)) {
      m = /\/s3\/(?:object|buckets)\/([^/?#]+)/.exec(u.pathname + u.hash);
      if (!m) return null;
      const prefix = u.searchParams.get('prefix') || '';
      return { bucket: m[1], key: prefix, region: u.searchParams.get('region') || '' };
    }
    if ((m = /^(.+)\.s3[.-](?:([a-z0-9-]+)\.)?amazonaws\.com(?:\.cn)?$/.exec(u.hostname))) return { bucket: m[1], key: path, region: m[2] && m[2] !== 'dualstack' ? m[2] : '' };
    if ((m = /^s3[.-](?:([a-z0-9-]+)\.)?amazonaws\.com(?:\.cn)?$/.exec(u.hostname))) { const [b, ...k] = path.split('/'); return { bucket: b, key: k.join('/'), region: m[1] || '' }; }
    return null;
  }

  function s3Forms(loc) {
    const { bucket, key } = loc; const region = loc.region || 'us-east-1';
    const encKey = key.split('/').map(encodeURIComponent).join('/');
    const isPrefix = !key || key.endsWith('/');
    return {
      's3 URI': `s3://${bucket}/${key}`,
      's3a URI (Spark / Hadoop)': `s3a://${bucket}/${key}`,
      'HTTPS (virtual-hosted)': `https://${bucket}.s3.${region}.amazonaws.com/${encKey}`,
      'HTTPS (path style)': `https://s3.${region}.amazonaws.com/${bucket}/${encKey}`,
      'Console': isPrefix ? `https://s3.console.aws.amazon.com/s3/buckets/${bucket}?region=${region}&prefix=${encodeURIComponent(key)}` : `https://s3.console.aws.amazon.com/s3/object/${bucket}?region=${region}&prefix=${encodeURIComponent(key)}`,
      'ARN': `arn:aws:s3:::${bucket}${key ? '/' + key : ''}`,
      'AWS CLI': isPrefix ? `aws s3 ls s3://${bucket}/${key} --recursive --human-readable --summarize` : `aws s3 cp s3://${bucket}/${key} .`,
      'boto3': isPrefix ? `boto3.client("s3").list_objects_v2(Bucket="${bucket}", Prefix="${key}")` : `boto3.client("s3").get_object(Bucket="${bucket}", Key="${key}")["Body"].read()`,
      'PySpark': `spark.read.${/\.csv(\.gz)?$/i.test(key) ? 'option("header", True).csv' : /\.json(l)?(\.gz)?$/i.test(key) ? 'json' : /\.orc$/i.test(key) ? 'orc' : 'parquet'}("s3://${bucket}/${key}")`,
      'IAM resource': isPrefix ? `arn:aws:s3:::${bucket}/${key}*` : `arn:aws:s3:::${bucket}/${key}`
    };
  }

  // ================================================================ time
  const ZONES = ['UTC', 'America/Los_Angeles', 'America/New_York', 'Europe/London', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];
  /** Parse epoch (s/ms/µs/ns) or a date string. Returns {ms, unit} or null. */
  function parseTime(input) {
    const t = String(input || '').trim();
    if (!t) return null;
    if (/^now$/i.test(t)) return { ms: Date.now(), unit: 'now' };
    let m;
    if ((m = /^(-?\d+)(\.\d+)?$/.exec(t))) {
      const digits = m[1].replace('-', '').length; const v = parseFloat(t);
      if (digits <= 11) return { ms: Math.round(v * 1000), unit: 'seconds' };
      if (digits <= 14) return { ms: Math.round(v), unit: 'milliseconds' };
      if (digits <= 17) return { ms: Math.round(v / 1000), unit: 'microseconds' };
      return { ms: Math.round(v / 1e6), unit: 'nanoseconds' };
    }
    let s = t;
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) s = s.replace(' ', 'T');
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s) || /^\d{4}-\d{2}-\d{2}$/.test(s)) s += (s.length === 10 ? 'T00:00:00' : '') + 'Z';
    const v = Date.parse(s);
    return isNaN(v) ? null : { ms: v, unit: 'date' };
  }
  function isoWeek(d) {
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
    const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - y0) / 864e5 + 1) / 7);
  }
  function relative(ms, now) {
    const d = (ms - (now || Date.now())) / 1000; const a = Math.abs(d);
    const unit = a < 60 ? [a, 'second'] : a < 3600 ? [a / 60, 'minute'] : a < 86400 ? [a / 3600, 'hour'] : a < 86400 * 30 ? [a / 86400, 'day'] : a < 86400 * 365 ? [a / 86400 / 30.44, 'month'] : [a / 86400 / 365.25, 'year'];
    const n = Math.round(unit[0]);
    const txt = `${n} ${unit[1]}${n === 1 ? '' : 's'}`;
    return a < 1 ? 'now' : d < 0 ? txt + ' ago' : 'in ' + txt;
  }
  function timeInfo(ms, zones, now) {
    const d = new Date(ms);
    const fmtZ = (tz) => { try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: 'short', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short' }).format(d); } catch (e) { return 'unknown zone'; } };
    const start = Date.UTC(d.getUTCFullYear(), 0, 1);
    return {
      ms, iso: d.toISOString(), seconds: Math.floor(ms / 1000), millis: ms, micros: ms * 1000 + '', nanos: ms + '000000',
      sql: d.toISOString().replace('T', ' ').replace('Z', ''), rfc2822: d.toUTCString(), relative: relative(ms, now),
      dayOfYear: Math.floor((ms - start) / 864e5) + 1, isoWeek: isoWeek(d), quarter: Math.floor(d.getUTCMonth() / 3) + 1,
      partition: `year=${d.getUTCFullYear()}/month=${String(d.getUTCMonth() + 1).padStart(2, '0')}/day=${String(d.getUTCDate()).padStart(2, '0')}/hour=${String(d.getUTCHours()).padStart(2, '0')}`,
      zones: (zones || ZONES).map((z) => ({ zone: z, text: fmtZ(z) }))
    };
  }

  // ================================================================ decode
  function b64ToBytes(s) {
    let t = String(s).trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]*=*$/.test(t)) throw new Error('Not Base64');
    while (t.length % 4) t += '=';
    if (typeof atob === 'function') { const bin = atob(t); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
    return new Uint8Array(Buffer.from(t, 'base64'));
  }
  function bytesToB64(bytes, url) {
    let s;
    if (typeof btoa === 'function') { let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); }); s = btoa(bin); } else s = Buffer.from(bytes).toString('base64');
    return url ? s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : s;
  }
  const utf8 = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const toBytes = (text) => new TextEncoder().encode(text);
  function isText(bytes) { try { const s = utf8(bytes); return !/[\x00-\x08\x0E-\x1F]/.test(s); } catch (e) { return false; } }
  function hexOf(bytes, max) { return Array.from(bytes.slice(0, max || bytes.length), (b) => b.toString(16).padStart(2, '0')).join(' '); }

  function decodeJwt(token) {
    const parts = String(token).trim().split('.');
    if (parts.length < 2) throw new Error('A JWT has 3 dot-separated parts');
    const header = JSON.parse(utf8(b64ToBytes(parts[0])));
    const payload = JSON.parse(utf8(b64ToBytes(parts[1])));
    const now = Date.now() / 1000;
    const claims = {};
    ['iat', 'nbf', 'exp', 'auth_time'].forEach((k) => { if (typeof payload[k] === 'number') claims[k] = new Date(payload[k] * 1000).toISOString(); });
    return { header, payload, claims, signed: !!parts[2], expired: typeof payload.exp === 'number' ? payload.exp < now : null, expiresIn: typeof payload.exp === 'number' ? relative(payload.exp * 1000) : null, issuer: payload.iss || '', subject: payload.sub || '' };
  }

  async function gunzip(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('gzip not supported here');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(bytes[0] === 0x1f ? 'gzip' : 'deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function gzipB64(text) {
    const stream = new Blob([toBytes(text)]).stream().pipeThrough(new CompressionStream('gzip'));
    return bytesToB64(new Uint8Array(await new Response(stream).arrayBuffer()));
  }

  /** Try every sensible decoding of the input. Returns [{label, value, kind}] */
  async function decodeAll(input) {
    const t = String(input || '').trim(); const out = [];
    if (!t) return out;
    if (/^eyJ[\w-]*\.eyJ[\w-]*\./.test(t)) { try { out.push({ label: 'JWT', kind: 'jwt', value: decodeJwt(t) }); } catch (e) { /* not a jwt */ } }
    if (/%[0-9A-Fa-f]{2}|\+/.test(t) && !/^[A-Za-z0-9+/=]+$/.test(t)) { try { out.push({ label: 'URL-decoded', kind: 'text', value: decodeURIComponent(t.replace(/\+/g, ' ')) }); } catch (e) { /* bad escape */ } }
    if (/^[A-Za-z0-9+/_-]+=*$/.test(t.replace(/\s+/g, '')) && t.length >= 4) {
      try {
        const bytes = b64ToBytes(t);
        if (bytes[0] === 0x1f && bytes[1] === 0x8b) { const raw = await gunzip(bytes); out.push({ label: 'Base64 → gzip → text', kind: 'text', value: isText(raw) ? utf8(raw) : hexOf(raw, 256) }); }
        else if (bytes[0] === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(bytes[1])) { try { const raw = await gunzip(bytes); out.push({ label: 'Base64 → zlib → text', kind: 'text', value: utf8(raw) }); } catch (e) { /* not zlib */ } }
        else if (isText(bytes)) out.push({ label: 'Base64 → text', kind: 'text', value: utf8(bytes) });
        else out.push({ label: `Base64 → ${bytes.length} binary bytes (hex)`, kind: 'hex', value: hexOf(bytes, 512) });
      } catch (e) { /* not base64 */ }
    }
    if (/^(0x)?([0-9a-fA-F]{2}\s?)+$/.test(t) && t.replace(/\s|0x/g, '').length % 2 === 0) {
      const hx = t.replace(/\s|0x/g, ''); const bytes = new Uint8Array(hx.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hx.substr(i * 2, 2), 16);
      if (isText(bytes)) out.push({ label: 'Hex → text', kind: 'text', value: utf8(bytes) });
    }
    if (/\\u[0-9a-fA-F]{4}|\\n|\\"/.test(t)) { try { out.push({ label: 'Unescaped string', kind: 'text', value: JSON.parse('"' + t.replace(/^"|"$/g, '').replace(/(^|[^\\])"/g, '$1\\"') + '"') }); } catch (e) { /* not escaped */ } }
    return out;
  }
  function encodeAll(text) {
    const bytes = toBytes(text);
    return [
      { label: 'Base64', value: bytesToB64(bytes) }, { label: 'Base64 URL-safe', value: bytesToB64(bytes, true) },
      { label: 'URL-encoded', value: encodeURIComponent(text) }, { label: 'Hex', value: hexOf(bytes).replace(/ /g, '') },
      { label: 'JSON string', value: JSON.stringify(text) }
    ];
  }
  async function hashes(text) {
    const subtle = (typeof crypto !== 'undefined' && crypto.subtle) || null;
    if (!subtle) return [];
    const out = [];
    for (const alg of ['SHA-1', 'SHA-256', 'SHA-512']) {
      const buf = new Uint8Array(await subtle.digest(alg, toBytes(text)));
      out.push({ label: alg, value: hexOf(buf).replace(/ /g, '') });
    }
    return out;
  }

  // ================================================================ CSV / JSON
  function detectDelimiter(text) {
    const sample = String(text).slice(0, 20000);
    let best = null; let bestScore = 0;
    for (const d of [',', '\t', ';', '|']) {
      const rows = parseCsv(sample, d, 12).rows.slice(0, 10);
      if (rows.length < 2) continue;
      const counts = rows.map((r) => r.length);
      if (counts[0] < 2) continue;
      const same = counts.filter((c) => c === counts[0]).length / counts.length;
      if (same >= 0.8 && counts[0] * same > bestScore) { bestScore = counts[0] * same; best = d; }
    }
    return best;
  }
  function splitCsvLine(line, d) {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"' && cur === '') q = true;
      else if (c === d) { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out;
  }
  /** Full CSV parser (quoted newlines supported). */
  function parseCsv(text, delimiter, maxRows) {
    const d = delimiter || detectDelimiter(text) || ',';
    const rows = []; let row = []; let cur = ''; let q = false; const s = String(text);
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
      if (c === '"' && cur === '') q = true;
      else if (c === d) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; if (maxRows && rows.length >= maxRows) return { delimiter: d, rows }; }
      else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return { delimiter: d, rows: rows.filter((r) => !(r.length === 1 && r[0] === '')) };
  }
  function coerce(v) {
    if (v === '') return null;
    if (/^-?(0|[1-9]\d{0,15})$/.test(v)) return Number(v);
    if (/^-?\d+\.\d+(e[+-]?\d+)?$/i.test(v)) return Number(v);
    if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
    if (/^null$/i.test(v)) return null;
    return v;
  }
  function csvToJson(text, opts = {}) {
    const { rows, delimiter } = parseCsv(text, opts.delimiter);
    if (!rows.length) return { rows: [], columns: [], delimiter };
    const header = opts.header === false ? rows[0].map((_, i) => 'col' + (i + 1)) : rows[0].map((h, i) => h.trim() || 'col' + (i + 1));
    const body = opts.header === false ? rows : rows.slice(1);
    return { columns: header, delimiter, rows: body.map((r) => Object.fromEntries(header.map((h, i) => [h, opts.types === false ? (r[i] ?? '') : coerce(r[i] ?? '')]))) };
  }

  /** Parse JSON, a JSON array, an API envelope, or JSON Lines. Returns {value, rows?, format, error?} */
  function parseJsonLoose(text) {
    const t = String(text || '').trim();
    try { const v = JSON.parse(t); return { value: v, format: 'json' }; } catch (e) {
      const lines = t.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length > 1 && lines.every((l) => /^\s*[[{]/.test(l))) {
        try { const v = lines.map((l) => JSON.parse(l)); return { value: v, format: 'jsonl' }; } catch (e2) { /* fall through */ }
      }
      return { error: jsonError(t, e) };
    }
  }
  /** Index of the first JSON syntax error (-1 if valid). Engines no longer agree on error messages. */
  function jsonErrorAt(s) {
    let i = 0;
    const ws = () => { while (i < s.length && ' \t\n\r'.includes(s[i])) i++; };
    const fail = () => { throw i; };
    const str = () => { i++; while (i < s.length) { const c = s[i]; if (c === '\\') { i += 2; continue; } if (c === '"') { i++; return; } if (c < ' ') fail(); i++; } fail(); };
    const value = () => {
      ws(); const c = s[i];
      if (c === '{') { i++; ws(); if (s[i] === '}') { i++; return; } for (;;) { ws(); if (s[i] !== '"') fail(); str(); ws(); if (s[i] !== ':') fail(); i++; value(); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === '}') { i++; return; } fail(); } }
      if (c === '[') { i++; ws(); if (s[i] === ']') { i++; return; } for (;;) { value(); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === ']') { i++; return; } fail(); } }
      if (c === '"') { str(); return; }
      const m = /^(-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(s.slice(i, i + 400));
      if (!m) fail(); i += m[0].length;
    };
    try { value(); ws(); if (i < s.length) fail(); return -1; } catch (e) { if (typeof e === 'number') return e; throw e; }
  }
  function jsonError(text, e) {
    const pos = jsonErrorAt(text);
    let line = null; let col = null; let near = '';
    if (pos >= 0) { const before = text.slice(0, pos); line = before.split('\n').length; col = pos - before.lastIndexOf('\n'); near = text.slice(pos, pos + 20); }
    const msg = pos >= text.length ? 'Unexpected end of input' : near ? `Unexpected ${JSON.stringify(near[0])} near ${JSON.stringify(near)}` : e.message;
    return { message: msg, line, col, pos };
  }
  function rowsOf(value) {
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') {
      const arrays = Object.entries(value).filter(([, v]) => Array.isArray(v) && v.length && typeof v[0] === 'object');
      if (arrays.length === 1) return arrays[0][1];
      return [value];
    }
    return [{ value }];
  }
  function flatten(obj, prefix, out) {
    out = out || {};
    for (const [k, v] of Object.entries(obj || {})) {
      const key = prefix ? prefix + '.' + k : k;
      if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) flatten(v, key, out);
      else out[key] = Array.isArray(v) || (v && typeof v === 'object') ? JSON.stringify(v) : v;
    }
    return out;
  }
  function csvCell(v, d) {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return s.includes(d) || /["\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function jsonToCsv(value, d = ',') {
    const rows = rowsOf(value).map((r) => (r && typeof r === 'object' && !Array.isArray(r) ? flatten(r) : { value: Array.isArray(r) ? JSON.stringify(r) : r }));
    const cols = []; const seen = new Set();
    rows.forEach((r) => Object.keys(r).forEach((k) => { if (!seen.has(k)) { seen.add(k); cols.push(k); } }));
    return { columns: cols, rows: rows.length, csv: [cols.map((c) => csvCell(c, d)).join(d), ...rows.map((r) => cols.map((c) => csvCell(r[c], d)).join(d))].join('\n') };
  }

  // ---------------------------------------------------------------- schema inference
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/; const TS_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
  function typeOf(v, opts) {
    if (v === null || v === undefined) return { t: 'null' };
    if (typeof v === 'boolean') return { t: 'boolean' };
    if (typeof v === 'number') return { t: Number.isInteger(v) ? 'long' : 'double' };
    if (typeof v === 'string') { if (opts.dates && DATE_RE.test(v)) return { t: 'date' }; if (opts.dates && TS_RE.test(v)) return { t: 'timestamp' }; return { t: 'string' }; }
    if (Array.isArray(v)) return { t: 'array', of: v.reduce((acc, x) => merge(acc, typeOf(x, opts)), { t: 'null' }) };
    const fields = new Map(); Object.entries(v).forEach(([k, x]) => fields.set(k, typeOf(x, opts)));
    return { t: 'struct', fields };
  }
  function merge(a, b) {
    if (a.t === 'null') return b; if (b.t === 'null') return a;
    if (a.t === b.t) {
      if (a.t === 'array') return { t: 'array', of: merge(a.of, b.of) };
      if (a.t === 'struct') { const f = new Map(a.fields); b.fields.forEach((v, k) => f.set(k, f.has(k) ? merge(f.get(k), v) : v)); return { t: 'struct', fields: f }; }
      return a;
    }
    if ([a.t, b.t].every((x) => x === 'long' || x === 'double')) return { t: 'double' };
    if ([a.t, b.t].every((x) => x === 'date' || x === 'timestamp')) return { t: 'timestamp' };
    return { t: 'string' };
  }
  function inferSchema(value, opts = {}) {
    const rows = rowsOf(value);
    return rows.reduce((acc, r) => merge(acc, typeOf(r, { dates: opts.dates !== false })), { t: 'null' });
  }
  const PY = { string: 'StringType()', long: 'LongType()', double: 'DoubleType()', boolean: 'BooleanType()', date: 'DateType()', timestamp: 'TimestampType()', null: 'StringType()' };
  const SQL = { string: 'STRING', long: 'BIGINT', double: 'DOUBLE', boolean: 'BOOLEAN', date: 'DATE', timestamp: 'TIMESTAMP', null: 'STRING' };
  const ident = (k) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : '`' + k.replace(/`/g, '``') + '`');
  function toPySpark(s, ind = '') {
    if (s.t === 'struct') {
      const inner = [...s.fields].map(([k, v]) => `${ind}    StructField(${JSON.stringify(k)}, ${toPySpark(v, ind + '    ')}, True),`).join('\n');
      return `StructType([\n${inner}\n${ind}])`;
    }
    if (s.t === 'array') return `ArrayType(${toPySpark(s.of, ind)}, True)`;
    return PY[s.t];
  }
  function toDdl(s, top) {
    if (s.t === 'struct') { const f = [...s.fields].map(([k, v]) => (top ? `${ident(k)} ${toDdl(v)}` : `${ident(k)}: ${toDdl(v)}`)); return top ? f.join(',\n') : `STRUCT<${f.join(', ')}>`; }
    if (s.t === 'array') return `ARRAY<${toDdl(s.of)}>`;
    return SQL[s.t];
  }
  function schemaOutputs(value, opts = {}) {
    const s = inferSchema(value, opts);
    const root = s.t === 'struct' ? s : { t: 'struct', fields: new Map([['value', s]]) };
    const table = opts.table || 'my_table';
    const cols = [...root.fields].map(([k, v]) => `  ${ident(k)} ${toDdl(v)}`).join(',\n');
    return {
      pyspark: `from pyspark.sql.types import *\n\nschema = ${toPySpark(root)}\n\ndf = spark.read.schema(schema).json("s3://bucket/path/")`,
      ddl: toDdl(root, true),
      athena: `CREATE EXTERNAL TABLE IF NOT EXISTS ${table} (\n${cols}\n)\nROW FORMAT SERDE 'org.openx.data.jsonserde.JsonSerDe'\nWITH SERDEPROPERTIES ('ignore.malformed.json' = 'true')\nLOCATION 's3://bucket/path/'\nTBLPROPERTIES ('classification' = 'json');`,
      fields: root.fields.size
    };
  }

  // ================================================================ SQL formatter
  const KEYWORDS = new Set(('select from where group by order having limit offset union all intersect except distinct as on join inner left right full outer cross natural semi anti ' +
    'with recursive insert into overwrite values update set delete merge using when matched not then else end case and or in is null like ilike rlike between exists ' +
    'create replace table view temporary temp external if partitioned clustered sorted buckets stored location tblproperties row format serde lateral explode posexplode ' +
    'qualify window over partition rows range unbounded preceding following current asc desc nulls first last cast try_cast interval true false struct array map ' +
    'cluster distribute sort alter add column drop truncate msck repair describe show tables databases use database schema comment lazy cache uncache refresh ' +
    'filter within respect ignore escape collate primary key foreign references default unique check constraint returning top fetch next only percent sample tablesample').split(/\s+/));
  const CLAUSES = ['with', 'select', 'from', 'where', 'group by', 'having', 'order by', 'limit', 'offset', 'union all', 'union', 'intersect', 'except', 'qualify', 'window',
    'insert into', 'insert overwrite table', 'insert overwrite', 'values', 'update', 'set', 'delete from', 'merge into', 'using', 'when matched', 'when not matched',
    'cluster by', 'distribute by', 'sort by', 'lateral view', 'partitioned by', 'clustered by', 'stored as', 'row format', 'location', 'tblproperties', 'returning'];
  const LIST_CLAUSES = new Set(['select', 'group by', 'order by', 'partitioned by', 'cluster by', 'distribute by', 'sort by', 'set', 'window']);
  const JOIN_RE = /^(((left|right|full)( outer)?|inner|cross|natural|left semi|left anti) )?join$/;

  function tokenizeSql(sql) {
    const out = []; const s = String(sql); let i = 0;
    while (i < s.length) {
      const c = s[i]; const rest = s.slice(i);
      let m;
      if (/\s/.test(c)) { m = /^\s+/.exec(rest); out.push({ t: 'ws', v: m[0] }); }
      else if (rest.startsWith('--')) { m = /^--[^\n]*/.exec(rest); out.push({ t: 'lc', v: m[0] }); }
      else if (rest.startsWith('/*')) { const e = s.indexOf('*/', i + 2); m = [e < 0 ? rest : s.slice(i, e + 2)]; out.push({ t: 'bc', v: m[0] }); }
      else if (c === "'" || c === '"' || c === '`') {
        let j = i + 1; while (j < s.length && !(s[j] === c && s[j + 1] !== c)) { if (s[j] === c && s[j + 1] === c) j++; else if (s[j] === '\\') j++; j++; }
        m = [s.slice(i, j + 1)]; out.push({ t: c === "'" ? 'str' : 'id', v: m[0] });
      } else if ((m = /^\d+(\.\d+)?(e[+-]?\d+)?[a-z]*/i.exec(rest))) out.push({ t: 'num', v: m[0] });
      else if ((m = /^[A-Za-z_$][\w$]*/.exec(rest))) out.push({ t: 'word', v: m[0] });
      else if ((m = /^(::|<=|>=|<>|!=|==|\|\||->|=>|<=>)/.exec(rest))) out.push({ t: 'op', v: m[0] });
      else { m = [c]; out.push({ t: '(),;.'.includes(c) ? c : 'op', v: c }); }
      i += m[0].length;
    }
    return out;
  }

  function formatSql(sql, opts = {}) {
    const IND = opts.indent || '  '; const upper = opts.uppercase !== false;
    const toks = tokenizeSql(sql).filter((t) => t.t !== 'ws');
    let out = ''; let lineStart = true; let prev = null; let curLevel = 0;
    let base = 0; let clause = ''; let inline = 0; let between = false; let caseDepth = 0;
    const stack = [];
    const nl = (lvl) => { out = out.replace(/[ \t]+$/, ''); if (out && !out.endsWith('\n')) out += '\n'; out += IND.repeat(Math.max(0, lvl)); curLevel = Math.max(0, lvl); lineStart = true; };
    const emit = (v, tight) => {
      if (!lineStart && !tight && prev && !(prev.t === '(' || prev.t === '.' || (prev.t === 'op' && prev.v === '::'))) out += ' ';
      out += v; lineStart = false;
    };
    for (let i = 0; i < toks.length; i++) {
      const tk = toks[i]; const lw = tk.t === 'word' ? tk.v.toLowerCase() : '';
      // multi-word clause / join lookahead
      if (tk.t === 'word') {
        let matched = null; let span = 0;
        for (let n = 3; n >= 1 && !matched; n--) {
          const words = toks.slice(i, i + n); if (words.length < n || words.some((w) => w.t !== 'word')) continue;
          const phrase = words.map((w) => w.v.toLowerCase()).join(' ');
          if (CLAUSES.includes(phrase) || JOIN_RE.test(phrase)) { matched = phrase; span = n; }
        }
        if (matched && inline === 0 && !(matched === 'set' && clause !== 'update') && !(matched === 'using' && clause !== 'merge into' && clause !== 'using') && !(matched === 'values' && prev && prev.t === '(')) {
          const text = toks.slice(i, i + span).map((w) => (upper ? w.v.toUpperCase() : w.v)).join(' ');
          const isJoin = JOIN_RE.test(matched);
          if (out.trim() && !(prev && prev.t === '(')) nl(base);
          else if (prev && prev.t === '(') nl(base);
          emit(text, true);
          clause = isJoin ? 'join' : matched; between = false;
          if (LIST_CLAUSES.has(matched)) nl(base + 1);
          prev = { t: 'word', v: text }; i += span - 1; continue;
        }
        if (lw === 'on' && clause === 'join' && inline === 0) { nl(base + 1); emit(upper ? 'ON' : tk.v, true); clause = 'on'; prev = tk; continue; }
        if ((lw === 'and' || lw === 'or') && inline === 0 && caseDepth === 0 && ['where', 'having', 'on', 'qualify', 'when matched', 'when not matched'].includes(clause)) {
          if (lw === 'and' && between) { between = false; } else { nl(base + 1); emit(upper ? tk.v.toUpperCase() : tk.v, true); prev = tk; continue; }
        }
        if (lw === 'between') between = true;
        if (lw === 'case') caseDepth++;
        if (lw === 'end' && caseDepth) caseDepth--;
        const kw = KEYWORDS.has(lw);
        const isFn = toks[i + 1] && toks[i + 1].t === '(' && (!kw || /^(cast|try_cast|struct|array|map|explode|posexplode|filter|exists|values|left|right|replace|if)$/.test(lw));
        emit(kw && upper ? tk.v.toUpperCase() : tk.v);
        prev = { t: isFn ? 'fn' : 'word', v: tk.v }; continue;
      }
      if (tk.t === '(') {
        const next = toks[i + 1]; const sub = next && next.t === 'word' && /^(select|with)$/i.test(next.v);
        emit('(', !!(prev && prev.t === 'fn'));
        stack.push({ sub, base, clause, inline, line: curLevel });
        if (sub) { base = curLevel + 1; inline = 0; clause = ''; } else inline++;
        prev = tk; continue;
      }
      if (tk.t === ')') {
        const fr = stack.pop() || { sub: false, base: 0, clause: '', inline: 1, line: 0 };
        if (fr.sub) { nl(fr.line); emit(')', true); base = fr.base; clause = fr.clause; inline = fr.inline; }
        else { emit(')', true); inline = Math.max(0, inline - 1); }
        prev = tk; continue;
      }
      if (tk.t === ',') {
        emit(',', true); prev = tk;
        if (inline === 0 && (LIST_CLAUSES.has(clause))) nl(base + 1);
        else if (inline === 0 && clause === 'with') nl(base);
        continue;
      }
      if (tk.t === ';') { emit(';', true); out += '\n\n'; lineStart = true; curLevel = 0; base = 0; clause = ''; inline = 0; stack.length = 0; prev = null; continue; }
      if (tk.t === '.') { emit('.', true); prev = tk; continue; }
      if (tk.t === 'lc') { emit(tk.v); nl(curLevel); prev = null; continue; }
      if (tk.t === 'op' && tk.v === '::') { emit('::', true); prev = tk; continue; }
      emit(tk.v); prev = tk;
    }
    return out.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }
  function minifySql(sql) {
    return tokenizeSql(sql).filter((t) => t.t !== 'lc' && t.t !== 'bc').map((t) => (t.t === 'ws' ? ' ' : t.v)).join('').replace(/\s+/g, ' ').replace(/\s*([(),;])\s*/g, (m, c) => (c === ',' ? ', ' : c)).trim();
  }

  // ================================================================ sizing
  function sparkSizing({ nodeCores, nodeMemGb, nodes, coresPerExec = 5, overheadPct = 0.1, reserveCores = 1, reserveMemGb = 1 }) {
    const perNode = Math.max(1, Math.floor(Math.max(1, nodeCores - reserveCores) / coresPerExec));
    const memPer = (nodeMemGb - reserveMemGb) / perNode;
    const heap = Math.max(1, Math.floor(memPer / (1 + overheadPct)));
    const executors = Math.max(1, perNode * nodes - 1);
    return { executorsPerNode: perNode, executors, cores: coresPerExec, memoryGb: heap, overheadMb: Math.max(384, Math.floor((memPer - heap) * 1024)), totalCores: executors * coresPerExec, parallelism: executors * coresPerExec * 2 };
  }
  const GLUE_WORKERS = { 'G.025X': 0.25, 'G.1X': 1, 'G.2X': 2, 'G.4X': 4, 'G.8X': 8, 'Z.2X': 2 };
  function glueCost({ workerType = 'G.1X', workers = 10, minutes = 30, pricePerDpuHour = 0.44, flex = false, runsPerDay = 1 }) {
    const dpu = (GLUE_WORKERS[workerType] || 1) * workers;
    const billedMin = Math.max(1, minutes);
    const price = flex ? 0.29 : pricePerDpuHour;
    const perRun = dpu * (billedMin / 60) * price;
    return { dpu, dpuHours: dpu * billedMin / 60, perRun, perDay: perRun * runsPerDay, perMonth: perRun * runsPerDay * 30, price };
  }

  const api = { detect, parseArn, consoleUrl, sqsUrlFromArn, sqsArnFromUrl, parseS3, s3Forms, ZONES, parseTime, timeInfo, relative, isoWeek, decodeJwt, decodeAll, encodeAll, hashes, gzipB64, b64ToBytes, bytesToB64,
    detectDelimiter, parseCsv, csvToJson, parseJsonLoose, rowsOf, flatten, jsonToCsv, inferSchema, schemaOutputs, tokenizeSql, formatSql, minifySql, sparkSizing, glueCost, GLUE_WORKERS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
