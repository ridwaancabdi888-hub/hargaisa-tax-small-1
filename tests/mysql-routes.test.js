// Exercises the MySQL code paths of the property and tax routes against an
// in-memory stand-in for the mysql2 pool (no database server needed).
const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

delete process.env.VERCEL;
delete process.env.DEMO_MODE;

const db = require('../config/database');
const propertyRoutes = require('../routes/properties');
const taxRoutes = require('../routes/taxes');

let state;
let queries;
let lockQueue;

function resetState() {
  state = {
    properties: [
      { id: 1, property_code: 'HPT-001', owner_name: 'Ahmed Ali', tax_amount: '100.00', tax_status: 'Paid' },
      { id: 2, property_code: 'HPT-002', owner_name: 'Nimco Yusuf', tax_amount: '150.00', tax_status: 'Unpaid' }
    ],
    payments: [{ id: 1, property_id: 1, amount: '100.00', payment_date: '2026-08-01' }]
  };
  queries = [];
  lockQueue = Promise.resolve();
}

function duplicateError() {
  const error = new Error("Duplicate entry for key 'property_code'");
  error.code = 'ER_DUP_ENTRY';
  return error;
}

// Very small SQL emulation: just enough for the statements the routes use.
async function run(sql, params = [], tx) {
  queries.push({ sql, params });
  const target = tx ? tx.state : state;
  if (/^SELECT id, property_code, tax_amount, tax_status FROM properties WHERE id = \? FOR UPDATE/.test(sql)) {
    return [target.properties.filter((row) => row.id === params[0]).map((row) => ({ ...row }))];
  }
  if (/^SELECT \* FROM properties WHERE id = \?/.test(sql)) {
    return [target.properties.filter((row) => row.id === params[0])];
  }
  if (/^SELECT \* FROM properties/.test(sql)) return [target.properties];
  if (/^INSERT INTO properties/.test(sql)) {
    if (target.properties.some((row) => row.property_code.toLowerCase() === String(params[0]).toLowerCase())) {
      throw duplicateError();
    }
    const id = Math.max(0, ...target.properties.map((row) => row.id)) + 1;
    target.properties.push({ id, property_code: params[0], owner_name: params[1], tax_amount: params[5], tax_status: params[6] });
    return [{ insertId: id }];
  }
  if (/^UPDATE properties SET tax_status = \? WHERE id = \?/.test(sql)) {
    const row = target.properties.find((item) => item.id === params[1]);
    if (row) row.tax_status = params[0];
    return [{ affectedRows: row ? 1 : 0 }];
  }
  if (/^UPDATE properties SET/.test(sql)) {
    const id = params[params.length - 1];
    const fields = sql.match(/SET (.*) WHERE/)[1].split(', ').map((part) => part.split(' = ')[0]);
    if (fields.includes('property_code')) {
      const code = params[fields.indexOf('property_code')];
      if (target.properties.some((row) => row.id !== id && row.property_code.toLowerCase() === code.toLowerCase())) {
        throw duplicateError();
      }
    }
    const row = target.properties.find((item) => item.id === id);
    if (row) fields.forEach((field, index) => { row[field] = params[index]; });
    return [{ affectedRows: row ? 1 : 0 }];
  }
  if (/^INSERT INTO tax_payments/.test(sql)) {
    if (tx && tx.failPaymentInsert) throw new Error('disk full');
    const id = Math.max(0, ...target.payments.map((row) => row.id)) + 1;
    target.payments.push({ id, property_id: params[0], amount: params[1], payment_date: params[2] });
    return [{ insertId: id }];
  }
  if (/FROM properties p\s+LEFT JOIN tax_payments/.test(sql)) {
    return [target.properties.map((property) => {
      const latest = target.payments
        .filter((payment) => payment.property_id === property.id)
        .sort((a, b) => (b.payment_date.localeCompare(a.payment_date) || b.id - a.id))[0];
      return { ...property, payment_amount: latest?.amount ?? null, payment_date: latest?.payment_date ?? null };
    })];
  }
  throw new Error(`Unexpected SQL in test: ${sql}`);
}

let failNextPaymentInsert = false;

before(() => {
  db.execute = (sql, params) => run(sql.trim(), params);
  db.getConnection = async () => {
    // Transactions work on a copy that is only published on commit; the
    // FOR UPDATE row lock is modelled as one lock for the whole connection.
    let release;
    const acquired = lockQueue;
    lockQueue = new Promise((resolve) => { release = resolve; });
    let tx = null;
    return {
      async beginTransaction() {
        await acquired;
        tx = { state: structuredClone(state), failPaymentInsert: failNextPaymentInsert };
        failNextPaymentInsert = false;
      },
      execute: (sql, params) => run(sql.trim(), params, tx),
      async commit() { state = tx.state; tx = null; },
      async rollback() { tx = null; },
      release() { release(); }
    };
  };
});

let server;
let baseUrl;

before(() => {
  const app = express();
  app.use(express.json());
  app.use('/api', propertyRoutes);
  app.use('/api', taxRoutes);
  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(resetState);

after(() => new Promise((resolve, reject) => {
  server.close((error) => (error ? reject(error) : resolve()));
}));

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers }
  });
  return { response, body: await response.json() };
}

function pay(body) {
  return request('/api/taxes/pay', { method: 'POST', body: JSON.stringify(body) });
}

test('search escapes LIKE wildcards and rejects repeated search parameters', async () => {
  const ok = await request('/api/properties?search=50%25_off');
  assert.equal(ok.response.status, 200);
  const searchQuery = queries.find((query) => /LIKE/.test(query.sql));
  assert.match(searchQuery.sql, /LIKE \? ESCAPE '!'/);
  assert.deepEqual(searchQuery.params, Array(4).fill('%50!%!_off%'));

  for (const path of ['/api/properties?search=a&search=b', '/api/properties?search[x]=1']) {
    const { response, body } = await request(path);
    assert.equal(response.status, 400);
    assert.match(body.message, /single text value/);
  }
});

test('a payment for an unpaid property is saved in one transaction', async () => {
  const { response } = await pay({ property_id: 2, amount: '150.00', payment_date: '2026-11-30' });
  assert.equal(response.status, 200);
  assert.equal(state.properties.find((row) => row.id === 2).tax_status, 'Paid');
  assert.equal(state.payments.length, 2);
  assert.ok(queries.some((query) => /FOR UPDATE/.test(query.sql)));
});

test('paying an already paid tax is rejected and adds no payment row', async () => {
  const { response, body } = await pay({ property_id: 1, amount: 100, payment_date: '2026-11-30' });
  assert.equal(response.status, 409);
  assert.match(body.message, /HPT-001 is already paid/);
  assert.equal(state.payments.length, 1);
});

test('a partial payment does not mark the tax as paid', async () => {
  const { response, body } = await pay({ property_id: 2, amount: 50, payment_date: '2026-11-30' });
  assert.equal(response.status, 400);
  assert.match(body.message, /full tax due \(\$150\.00\)/);
  assert.equal(state.properties.find((row) => row.id === 2).tax_status, 'Unpaid');
  assert.equal(state.payments.length, 1);
});

test('two simultaneous submissions of the same payment record it once', async () => {
  const payload = { property_id: 2, amount: 150, payment_date: '2026-11-30' };
  const results = await Promise.all([pay(payload), pay(payload)]);
  assert.deepEqual(results.map(({ response }) => response.status).sort(), [200, 409]);
  assert.equal(state.payments.filter((row) => row.property_id === 2).length, 1);
});

test('a failed payment insert leaves the property unpaid', async () => {
  failNextPaymentInsert = true;
  const { response } = await pay({ property_id: 2, amount: 150, payment_date: '2026-11-30' });
  assert.equal(response.status, 500);
  assert.equal(state.properties.find((row) => row.id === 2).tax_status, 'Unpaid');
  assert.equal(state.payments.length, 1);
});

test('the tax list shows each property once with its latest payment', async () => {
  state.payments.push({ id: 2, property_id: 1, amount: '100.00', payment_date: '2026-09-01' });
  const { response, body } = await request('/api/taxes');
  assert.equal(response.status, 200);
  assert.equal(body.length, 2);
  assert.equal(body.find((row) => row.id === 1).payment_date, '2026-09-01');
  const sql = queries.find((query) => /LEFT JOIN/.test(query.sql)).sql;
  assert.match(sql, /ORDER BY latest\.payment_date DESC, latest\.id DESC\s+LIMIT 1/);
});

test('duplicate property codes return 409 instead of a server error', async () => {
  const create = await request('/api/properties', {
    method: 'POST',
    body: JSON.stringify({
      property_code: 'hpt-002',
      owner_name: 'Copy Owner',
      phone: '063000009',
      district: '26 June',
      property_type: 'House',
      tax_amount: 90,
      latitude: 9.56,
      longitude: 44.07
    })
  });
  assert.equal(create.response.status, 409);
  assert.match(create.body.message, /hpt-002 is already in use/);

  const update = await request('/api/properties/1', {
    method: 'PUT',
    body: JSON.stringify({ property_code: 'HPT-002' })
  });
  assert.equal(update.response.status, 409);
  assert.equal(state.properties.find((row) => row.id === 1).property_code, 'HPT-001');
});
