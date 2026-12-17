const request = require('supertest');
const assert = require('assert');
const fixture = require('./setup');
const app = require('../../src/app');
describe('Product API E2E', function () {
  this.timeout(90000);
  let db, token;
  const api = (method, path = '', auth = token) => {
    const r = request(app)[method]('/api/product' + path).timeout(5000);
    return auth ? r.set('Authorization', 'Bearer ' + auth) : r;
  };
  const seed = async data => (await db('product').insert(Object.assign({title:'Synthetic product'},data)).returning('*'))[0];
  before(async () => {
    const ctx = await fixture.start(); db = ctx.db; app.set('db',db);
    const r = await request(app).post('/api/login').timeout(5000).send({user_name:ctx.member.user_name,password:ctx.member.password});
    assert.strictEqual(r.status,201); token=r.body.authToken; assert.ok(token);
  });
  after(async () => fixture.stop());
  it('rejects missing and invalid root credentials', async () => {
    for (const auth of ['', 'invalid']) {
      assert.strictEqual((await api('get','',auth)).status,401);
      assert.strictEqual((await api('post','',auth).send({title:'Denied'})).status,401);
    }
    assert.strictEqual(await db('product').where({title:'Denied'}).first(),undefined);
  });
  it('creates, persists and reads a product as a member', async () => {
    const data={title:'Test Widget',description:'Synthetic widget',upc:'E2E-001',price:'9.99'};
    const r=await api('post').send(data); assert.strictEqual(r.status,200); assert.ok(r.body.productid);
    const row=await db('product').where({productid:r.body.productid}).first();
    for(const k of Object.keys(data)){assert.strictEqual(row[k],data[k]);assert.strictEqual(r.body[k],data[k]);}
    const one=await api('get','/'+row.productid); assert.strictEqual(one.status,200); assert.strictEqual(one.body.title,data.title);
    const list=await api('get'); assert.strictEqual(list.status,200); assert.ok(list.body.some(p=>p.productid===row.productid && p.upc===data.upc));
  });
  it('updates and deletes persisted product',async()=>{
    const row=await seed({title:'Before'}); const path='/'+row.productid;
    const u=await api('put',path).send({title:'After',price:'7.50'}); assert.strictEqual(u.status,200); assert.strictEqual(u.text,'product has been updated');
    const saved=await db('product').where({productid:row.productid}).first(); assert.strictEqual(saved.title,'After'); assert.strictEqual(saved.price,'7.50');
    const d=await api('delete',path); assert.strictEqual(d.status,200); assert.strictEqual(d.text,'product deleted'); assert.strictEqual(await db('product').where({productid:row.productid}).first(),undefined);
  });
  it('returns exact missing ID errors',async()=>{
    for(const method of ['get','put','delete']){const r=await api(method,'/999999');assert.strictEqual(r.status,404);assert.strictEqual(r.body.error,"Product doesn't exist");}
  });
  it('escapes script markup in serialized reads',async()=>{
    const row=await seed({title:'<script>alert(1)</script>'});
    const r=await api('get','/'+row.productid);assert.strictEqual(r.status,200);assert.strictEqual(r.body.title,'&lt;script&gt;alert(1)&lt;/script&gt;');
  });
  it.skip('SECURITY: ID routes must require authentication',async()=>{
    const row=await seed({}); const path='/'+row.productid;
    assert.strictEqual((await api('get',path,'')).status,401);
    assert.strictEqual((await api('put',path,'').send({title:'Denied'})).status,401);
    assert.strictEqual((await api('delete',path,'')).status,401);
    assert.strictEqual((await db('product').where({productid:row.productid}).first()).title,row.title);
  });
  it.skip('VALIDATION: missing title must return 400 without insertion',async()=>{
    const r=await api('post').send({upc:'E2E-invalid'});assert.strictEqual(r.status,400);assert.strictEqual(await db('product').where({upc:'E2E-invalid'}).first(),undefined);
  });
  it.skip('SECURITY: creation response must escape script markup',async()=>{
    const r=await api('post').send({title:'<script>alert(1)</script>'});assert.strictEqual(r.status,200);assert.strictEqual(r.body.title,'&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});
