import assert from "node:assert/strict";
import { expandScenarioOutline, parseFeature } from "../tools/bdd-runner.mjs";

const feature = parseFeature(`功能: 大纲解析
场景大纲: 输入类型 <kind> 对应 <result>
  假如 值为 <kind>
  并且 结果为 <result>
例子:
  | kind | result |
  | stream | audio |
  | catalog | directory |
`);
assert.equal(feature.scenarios.length, 1);
assert.equal(feature.scenarios[0].exampleRows.length, 3);
const expanded = expandScenarioOutline(feature.scenarios[0]);
assert.equal(expanded.length, 2);
assert.equal(expanded[0].steps[0].text, '值为 "stream"');
assert.equal(expanded[0].steps[1].text, '结果为 "audio"');
assert.equal(expanded[1].steps[0].text, '值为 "catalog"');

const empty = expandScenarioOutline({ name: "缺少例子", outline: true, steps: [] });
assert.deepEqual(empty, []);
console.log("BDD runner outline tests passed: Chinese headings, row substitution, empty examples.");
