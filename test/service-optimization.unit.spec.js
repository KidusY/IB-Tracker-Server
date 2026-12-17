const assert = require('assert');
const xss = require('xss');
const product = require('../src/product/product-service');
const inventory = require('../src/inventory/inventory-service');
const logs = require('../src/logs/logs-services');

const cases = [
  { service: product, method: 'addProduct', table: 'product', row: { productid: 1, title: 'Product' } },
  { service: inventory, method: 'addInventory', table: 'inventory', row: { inventoryid: 1, productid: 1, quantity: 5 } },
  { service: logs, method: 'addLogs', table: 'logs', row: { logid: 1, productid: 1, quantity: 5 } }
];

function insertDb(row, failure) {
  const calls = [];
  return {
    calls,
    insert(value) { calls.push(['insert', value]); return this; },
    into(table) { calls.push(['into', table]); return this; },
    returning(fields) {
      calls.push(['returning', fields]);
      return failure ? Promise.reject(failure) : Promise.resolve([row]);
    },
    from() { throw new Error('Unexpected follow-up SELECT'); }
  };
}

describe('Service insert and serialization optimizations', function () {
  cases.forEach(({ service, method, table, row }) => {
    it(method + ' returns the inserted row without a follow-up SELECT', async function () {
      const input = Object.freeze(Object.assign({}, row));
      const returned = Object.assign({}, row, { date_created: new Date('2020-01-01T00:00:00Z') });
      const db = insertDb(returned);
      assert.deepStrictEqual(await service[method](db, input), returned);
      assert.deepStrictEqual(db.calls, [['insert', input], ['into', table], ['returning', '*']]);
    });
    it(method + ' propagates the insert rejection', async function () {
      const error = new Error('database constraint violation');
      await assert.rejects(service[method](insertDb(row, error), row), e => e === error);
    });
  });

  it('preserves the log response shape and XSS sanitization', function () {
    const row = Object.freeze({
      logid: 7, actions: '<script>alert(1)</script>', user_name: '<img src=x onerror=alert(1)>',
      productid: 1, price: '5.00', quantity: 2, date_created: new Date('2020-01-01T00:00:00Z')
    });
    assert.deepStrictEqual(logs.serializeThing(row), {
      logId: row.logid, actions: xss(row.actions), user_name: xss(row.user_name),
      productId: row.productid, price: row.price, quantity: row.quantity, date_created: row.date_created
    });
  });

  it('preserves list order and supports empty lists', function () {
    const rows = [{ logid: 2 }, { logid: 1 }];
    assert.deepStrictEqual(logs.serializeThings(rows), rows.map(row => logs.serializeThing(row)));
    assert.deepStrictEqual(logs.serializeThings([]), []);
  });

  it('preserves null and missing log fields', function () {
    const result = logs.serializeThing({ logid: 1, actions: null });
    assert.strictEqual(result.logId, 1);
    assert.strictEqual(result.actions, xss(null));
    assert.strictEqual(result.user_name, xss(undefined));
    assert.strictEqual(result.productId, undefined);
  });
});
