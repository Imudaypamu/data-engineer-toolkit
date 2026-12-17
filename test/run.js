'use strict';
const { describe, test, run, assert } = require('./harness');
const T = require('../lib/tools');
const C = require('../lib/cron');
const zlib = require('zlib');

describe('detect', () => {
  test('routes input to the right tool', () => {
    const cases = {
      'arn:aws:glue:us-east-1:123456789012:job/x': 'aws', 's3://b/k': 'aws', 'https://b.s3.eu-west-1.amazonaws.com/k': 'aws', 'https://sqs.us-east-1.amazonaws.com/123456789012/q': 'aws',
      'cron(0 12 * * ? *)': 'cron', 'rate(5 minutes)': 'cron', '*/5 * * * *': 'cron', '0 0 12 ? * MON-FRI': 'cron', '@daily': 'cron',
      '1765929600': 'time', '1765929600123': 'time', '2026-12-17': 'time', '2026-12-17 06:30:00': 'time',
      '{"a":1}': 'json', '[1,2]': 'json', '{"a":1}\n{"a":2}': 'json', 'a,b\n1,2\n3,4': 'json',
      'SELECT 1': 'sql', 'with x as (select 1) select * from x': 'sql',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig': 'decode', 'aGVsbG8gd29ybGQgaGVsbG8=': 'decode', 'a%20b%3Dc': 'decode'
    };
    Object.entries(cases).forEach(([k, v]) => assert.strictEqual(T.detect(k), v, k));
    assert.strictEqual(T.detect(''), null);
    assert.strictEqual(T.detect('hello there'), null);
  });
});

describe('aws', () => {
  test('parses ARNs and builds console links', () => {
    const g = T.parseArn('arn:aws:glue:eu-west-1:123456789012:job/sales_etl');
    assert.deepStrictEqual([g.service, g.region, g.account, g.resourceType, g.resource], ['glue', 'eu-west-1', '123456789012', 'job', 'sales_etl']);
    assert.match(T.consoleUrl(g), /^https:\/\/eu-west-1\.console\.aws\.amazon\.com\/gluestudio\/home\?region=eu-west-1#\/editor\/job\/sales_etl/);
    const l = T.parseArn('arn:aws:lambda:us-east-1:123456789012:function:ingest:prod');
    assert.deepStrictEqual([l.resourceType, l.resource, l.qualifier], ['function', 'ingest', 'prod']);
    const r = T.parseArn('arn:aws:iam::123456789012:role/service-role/GlueRole');
    assert.strictEqual(T.consoleUrl(r), 'https://console.aws.amazon.com/iam/home#/roles/details/GlueRole');
    const s3 = T.parseArn('arn:aws:s3:::my-bucket/raw/x.parquet');
    assert.strictEqual(T.consoleUrl(s3), 'https://s3.console.aws.amazon.com/s3/object/my-bucket?prefix=raw%2Fx.parquet');
    const lg = T.parseArn('arn:aws:logs:us-east-1:123456789012:log-group:/aws-glue/jobs/error:*');
    assert.match(T.consoleUrl(lg), /log-group\/%252Faws-glue%252Fjobs%252Ferror$/);
    assert.strictEqual(T.parseArn('nope'), null);
  });
  test('converts SQS URLs and ARNs', () => {
    const arn = T.sqsArnFromUrl('https://sqs.eu-west-1.amazonaws.com/123456789012/orders-dlq');
    assert.strictEqual(arn, 'arn:aws:sqs:eu-west-1:123456789012:orders-dlq');
    assert.strictEqual(T.sqsUrlFromArn(T.parseArn(arn)), 'https://sqs.eu-west-1.amazonaws.com/123456789012/orders-dlq');
  });
  test('parses every S3 location form', () => {
    const want = { bucket: 'acme-lake', key: 'raw/orders/a b.parquet' };
    [['s3://acme-lake/raw/orders/a b.parquet', ''], ['s3a://acme-lake/raw/orders/a b.parquet', ''], ['arn:aws:s3:::acme-lake/raw/orders/a b.parquet', ''],
      ['https://acme-lake.s3.eu-west-1.amazonaws.com/raw/orders/a%20b.parquet', 'eu-west-1'], ['https://acme-lake.s3.amazonaws.com/raw/orders/a%20b.parquet', ''],
      ['https://s3.us-west-2.amazonaws.com/acme-lake/raw/orders/a%20b.parquet', 'us-west-2'],
      ['https://s3.console.aws.amazon.com/s3/object/acme-lake?region=ap-south-1&prefix=raw/orders/a%20b.parquet', 'ap-south-1']]
      .forEach(([u, region]) => assert.deepStrictEqual(T.parseS3(u), Object.assign({}, want, { region }), u));
    assert.strictEqual(T.parseS3('https://example.com/x'), null);
    const f = T.s3Forms({ bucket: 'b', key: 'raw/', region: 'eu-west-1' });
    assert.strictEqual(f['s3a URI (Spark / Hadoop)'], 's3a://b/raw/');
    assert.match(f['AWS CLI'], /aws s3 ls s3:\/\/b\/raw\/ --recursive/);
    assert.strictEqual(f['IAM resource'], 'arn:aws:s3:::b/raw/*');
    assert.match(T.s3Forms({ bucket: 'b', key: 'x.csv' }).PySpark, /option\("header", True\)\.csv/);
  });
});

describe('time', () => {
  test('reads epoch units and date strings', () => {
    const base = Date.UTC(2026, 11, 17, 0, 40);
    assert.deepStrictEqual(T.parseTime(String(base / 1000)), { ms: base, unit: 'seconds' });
    assert.deepStrictEqual(T.parseTime(String(base)), { ms: base, unit: 'milliseconds' });
    assert.deepStrictEqual(T.parseTime(String(base * 1000)), { ms: base, unit: 'microseconds' });
    assert.deepStrictEqual(T.parseTime(String(base) + '000000'), { ms: base, unit: 'nanoseconds' });
    assert.strictEqual(T.parseTime('2026-12-17 00:40:00').ms, base);
    assert.strictEqual(T.parseTime('2026-12-17T06:10:00+05:30').ms, base);
    assert.strictEqual(T.parseTime('2026-12-17').ms, Date.UTC(2026, 11, 17));
    assert.strictEqual(T.parseTime('garbage'), null);
  });
  test('formats, zones, partitions and weeks', () => {
    const i = T.timeInfo(Date.UTC(2026, 0, 1, 5), ['UTC', 'Asia/Kolkata'], Date.UTC(2026, 0, 1, 6));
    assert.strictEqual(i.iso, '2026-01-01T05:00:00.000Z');
    assert.strictEqual(i.sql, '2026-01-01 05:00:00.000');
    assert.strictEqual(i.partition, 'year=2026/month=01/day=01/hour=05');
    assert.strictEqual(i.relative, '1 hour ago');
    assert.strictEqual(i.dayOfYear, 1);
    assert.strictEqual(i.isoWeek, 1);
    assert.match(i.zones[1].text, /10:30/);
    assert.strictEqual(T.isoWeek(new Date(Date.UTC(2027, 0, 1))), 53);
  });
});

describe('decode', () => {
  const jwt = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url') + '.' + Buffer.from(JSON.stringify({ sub: 'jane', exp: 1000, iat: 900 })).toString('base64url') + '.sig';
  test('JWT', () => {
    const j = T.decodeJwt(jwt);
    assert.deepStrictEqual([j.header.alg, j.subject, j.expired, j.claims.exp], ['HS256', 'jane', true, '1970-01-01T00:16:40.000Z']);
    assert.throws(() => T.decodeJwt('abc'));
  });
  test('decodeAll: base64, gzip, url, hex', async () => {
    assert.strictEqual((await T.decodeAll(Buffer.from('hello world').toString('base64')))[0].value, 'hello world');
    const gz = zlib.gzipSync(Buffer.from('{"a":1}')).toString('base64');
    const r = await T.decodeAll(gz);
    assert.deepStrictEqual([r[0].label, r[0].value], ['Base64 → gzip → text', '{"a":1}']);
    assert.strictEqual((await T.decodeAll('a%20b%3Dc'))[0].value, 'a b=c');
    assert.strictEqual((await T.decodeAll('68656c6c6f')).find((x) => x.label === 'Hex → text').value, 'hello');
    assert.strictEqual((await T.decodeAll(jwt))[0].kind, 'jwt');
  });
  test('encode and hash', async () => {
    const e = Object.fromEntries(T.encodeAll('a b?').map((x) => [x.label, x.value]));
    assert.deepStrictEqual([e.Base64, e['URL-encoded'], e.Hex], ['YSBiPw==', 'a%20b%3F', '6120623f']);
    const hs = await T.hashes('abc');
    assert.strictEqual(hs.find((x) => x.label === 'SHA-256').value, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const gz = await T.gzipB64('round trip');
    assert.strictEqual(zlib.gunzipSync(Buffer.from(gz, 'base64')).toString(), 'round trip');
  });
});

describe('json / csv', () => {
  test('CSV parsing with quotes, delimiters and types', () => {
    const r = T.csvToJson('id;name;amt;ok\n1;"Smith; J";2.5;true\n2;"multi\nline";;false');
    assert.strictEqual(r.delimiter, ';');
    assert.deepStrictEqual(r.rows, [{ id: 1, name: 'Smith; J', amt: 2.5, ok: true }, { id: 2, name: 'multi\nline', amt: null, ok: false }]);
    assert.strictEqual(T.detectDelimiter('a\tb\n1\t2'), '\t');
    assert.strictEqual(T.csvToJson('007,x', { header: false }).rows[0].col1, '007');
  });
  test('JSON to CSV flattens nested objects', () => {
    const c = T.jsonToCsv({ data: [{ a: 1, b: { c: 'x,"y"' } }, { a: 2, d: [1, 2] }] });
    assert.strictEqual(c.csv, 'a,b.c,d\n1,"x,""y""",\n2,,"[1,2]"');
  });
  test('loose JSON: JSON Lines and error positions', () => {
    assert.strictEqual(T.parseJsonLoose('{"a":1}\n{"a":2}').format, 'jsonl');
    const e = T.parseJsonLoose('{\n  "a": 1,\n  "b": }').error;
    assert.ok(e && e.line === 3 && e.col === 8, JSON.stringify(e));
    assert.strictEqual(T.parseJsonLoose('[1,2').error.message, 'Unexpected end of input');
  });
  test('schema inference: PySpark, DDL and Athena', () => {
    const s = T.schemaOutputs([{ id: 1, tags: ['x'], c: { n: 1 }, ts: '2026-12-17T06:30:00Z', d: '2026-12-17', 'odd name': true }, { id: 2.5, c: { n: null, m: 'q' } }], { table: 'raw.orders' });
    assert.match(s.pyspark, /StructField\("id", DoubleType\(\), True\)/);
    assert.match(s.pyspark, /ArrayType\(StringType\(\), True\)/);
    assert.match(s.ddl, /c STRUCT<n: BIGINT, m: STRING>/);
    assert.match(s.ddl, /ts TIMESTAMP,\nd DATE,\n`odd name` BOOLEAN$/);
    assert.match(s.athena, /^CREATE EXTERNAL TABLE IF NOT EXISTS raw\.orders \(/);
    assert.strictEqual(s.fields, 6);
  });
});

describe('sql', () => {
  test('formats clauses, joins, conditions and subqueries', () => {
    const f = T.formatSql("select a, count(*) c from t left join u on t.id=u.id and u.x between 1 and 2 where t.k in (select k from v) and cast(t.y as int) > 0 group by a order by c desc limit 5");
    assert.strictEqual(f, [
      'SELECT', '  a,', '  count(*) c', 'FROM t', 'LEFT JOIN u', '  ON t.id = u.id', '  AND u.x BETWEEN 1 AND 2', 'WHERE t.k IN (', '  SELECT', '    k', '  FROM v', ')',
      '  AND CAST(t.y AS int) > 0', 'GROUP BY', '  a', 'ORDER BY', '  c DESC', 'LIMIT 5', ''].join('\n'));
  });
  test('keeps strings, comments and case when asked', () => {
    const f = T.formatSql("-- daily\nselect 'a, b' as s /* x */ from t", { uppercase: false });
    assert.ok(f.includes("'a, b'") && f.startsWith('-- daily\nselect') && f.includes('/* x */'));
    assert.strictEqual(T.minifySql('SELECT  a ,\n b -- c\n FROM t'), 'SELECT a, b FROM t');
  });
  test('CTEs on separate blocks', () => {
    const f = T.formatSql('with a as (select 1 x), b as (select 2 y) select * from a, b');
    assert.ok(f.startsWith('WITH a AS (\n  SELECT\n    1 x\n),\nb AS ('), f);
  });
});

describe('cron and sizing', () => {
  test('EventBridge cron', () => {
    const s = C.parse('cron(0 6 ? * MON-FRI *)');
    assert.strictEqual(s.kind, 'eventbridge');
    const runs = s.next(3, Date.UTC(2026, 11, 18, 12), 'UTC');
    assert.deepStrictEqual(runs.map((d) => d.toISOString()), ['2026-12-21T06:00:00.000Z', '2026-12-22T06:00:00.000Z', '2026-12-23T06:00:00.000Z']);
    assert.strictEqual(C.convert(s).unix, '0 6 * * MON-FRI');
  });
  test('Spark sizing and Glue cost', () => {
    const r = T.sparkSizing({ nodeCores: 16, nodeMemGb: 64, nodes: 6 });
    assert.deepStrictEqual([r.executorsPerNode, r.executors, r.memoryGb, r.overheadMb, r.parallelism], [3, 17, 19, 2048, 170]);
    const g = T.glueCost({ workerType: 'G.2X', workers: 10, minutes: 30, runsPerDay: 2 });
    assert.deepStrictEqual([g.dpu, g.perRun, +g.perMonth.toFixed(2)], [20, 4.4, 264]);
  });
});

run();
