const assert = require('assert');
const { compact } = require('../statsFormatter');
assert.strictEqual(compact(950), '950');
assert.strictEqual(compact(1000), '1K');
assert.strictEqual(compact(1500), '1.5K');
assert.strictEqual(compact(25000), '25K');
assert.strictEqual(compact(1000000), '1M');
assert.strictEqual(compact(2500000000), '2.5B');
console.log('✅ test_stats_formatter passou');
