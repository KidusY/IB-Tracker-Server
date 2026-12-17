# Backend API E2E

Requires Docker running locally, a locally available postgres:16 image, and installed repository dependencies. Run from the repository root. The fixture creates a disposable PostgreSQL container per module, binds only to loopback, generates synthetic credentials, applies SQL migrations and removes its container on teardown. Never supply production credentials. Do not use the default npm test command for this suite.

PowerShell (modern Node, optional test-only pg 8.16.3 installed outside the repository):

```powershell
$env:IB_E2E_PG_DRIVER = 'C:\path\to\external\node_modules\pg'
node node_modules/mocha/bin/mocha.js 'test/e2e/*.spec.js'
node node_modules/mocha/bin/mocha.js test/service-optimization.unit.spec.js
Remove-Item Env:IB_E2E_PG_DRIVER
```

Check for leftover containers with `docker ps -a --filter label=purpose=ib-tracker-e2e`; remove only containers owned by your finished run if interrupted.

Verified baseline: 46 passing, 10 pending, 0 failing; focused service regression 9 passing. Pending assertions document existing defects: user creation hash exposure and XSS; product ID authorization, missing title and creation XSS; inventory negative quantity and creation XSS; logs detail authorization, invalid quantity and creation XSS. These are not fixed or counted as passing. Users CRUD cases run in order. Coverage is backend HTTP and database persistence, not browser E2E, exhaustive security, load, concurrency, or the full legacy suite. No production dependencies changed.
