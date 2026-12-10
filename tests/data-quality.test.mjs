import test from "node:test";
import assert from "node:assert/strict";
import {inspectDataQuality,QualityFault} from "../src/data-quality.mjs";
const demo=()=>[
 {id:"fictional-a",label:"Imaginary Alpha",score:88,observedDaysAgo:3},
 {id:"fictional-a",label:"",score:null,observedDaysAgo:45},
 {id:"",label:"Unnamed fictional row",score:110,observedDaysAgo:7}
];
test("flags duplicate, incomplete, stale and out-of-range fictional rows",()=>{
 const rows=demo(),result=inspectDataQuality(rows);
 assert.equal(result.inspectedRows,3);
 assert.equal(result.issueCount,7);
 assert.equal(result.cleanRows,0);
 assert.equal(result.readyForAnalysis,false);
 assert.equal(result.productionValidated,false);
 assert.deepEqual(result.findings[0].issues,["DUPLICATE_ID"]);
 assert.deepEqual(result.findings[1].issues,[
   "DUPLICATE_ID","MISSING_LABEL","MISSING_SCORE","STALE_SAMPLE_OVER_30_DAYS"
 ]);
 assert.deepEqual(result.findings[2].issues,["MISSING_ID","SCORE_OUTSIDE_EXAMPLE_RANGE"]);
 assert.deepEqual(rows,demo());
 assert(Object.isFrozen(result.findings));
});

test("rejects missing own rows instead of declaring sparse samples ready",()=>{
 const source=demo()[0];
 const inherited=Array(1);
 Object.setPrototypeOf(inherited,Object.assign(Object.create(Array.prototype),{0:source}));
 const missingHead=[,source],missingMiddle=[source,,source],missingTail=[source,,];
 for(const rows of [Array(1),missingHead,missingMiddle,missingTail,inherited]){
  assert.throws(()=>inspectDataQuality(rows),error=>
   error instanceof QualityFault && error.code==="INVALID_ROW_SHAPE");
 }
 assert.equal(Object.hasOwn(inherited,0),false);
 assert.equal(Object.hasOwn(missingMiddle,1),false);
});
test("accepts a frozen dense sample and keeps counts aligned with findings",()=>{
 const rows=Object.freeze(demo().map(row=>Object.freeze(row)));
 const report=inspectDataQuality(rows);
 assert.equal(report.inspectedRows,report.findings.length);
 assert.equal(report.cleanRows,report.findings.filter(row=>row.issues.length===0).length);
 assert.equal(report.issueCount,report.findings.reduce((sum,row)=>sum+row.issues.length,0));
 assert.deepEqual(report.findings.map(row=>row.ordinal),[1,2,3]);
});
test("clean fictional rows do not imply production validation",()=>{
 const result=inspectDataQuality([demo()[0]]);
 assert.equal(result.issueCount,0);
 assert.equal(result.cleanRows,1);
 assert.equal(result.readyForAnalysis,true);
 assert.equal(result.productionValidated,false);
});
test("rejects hostile shapes, oversized samples and invalid primitive fields",()=>{
 const source=demo()[0];
 const invalid=[
  [],Array(51).fill(source),
  [{...source,id:"../secret"}],
  [{...source,score:NaN}],
  [{...source,score:1.5}],
  [{...source,score:Infinity}],
  [{...source,observedDaysAgo:-1}],
  [{...source,observedDaysAgo:366}],
  [{...source,label:1}],
  [{...source,extra:"private"}],
  [Object.assign(Object.create(Date.prototype),source)]
 ];
 for(const rows of invalid)assert.throws(()=>inspectDataQuality(rows),QualityFault);
});
test("unsafe-looking text is inert model data",()=>{
 const rows=demo();rows[0].label="<img src=x onerror=alert(1)>";
 const report=inspectDataQuality(rows);
 assert.equal(report.findings[0].label,rows[0].label);
});

test("every member of a duplicate group is flagged regardless of row order",()=>{
 const rows=[
  {id:"same-a",label:"Invented first",score:50,observedDaysAgo:0},
  {id:"unique-b",label:"Invented unique",score:50,observedDaysAgo:0},
  {id:"same-a",label:"Invented second",score:50,observedDaysAgo:0},
  {id:"same-a",label:"Invented third",score:50,observedDaysAgo:0}
 ];
 const before=JSON.stringify(rows);
 for(const sample of [rows,[...rows].reverse(),[rows[2],rows[0],rows[3],rows[1]]]){
  const report=inspectDataQuality(sample);
  assert.equal(report.issueCount,3);
  assert.equal(report.cleanRows,1);
  assert.equal(report.readyForAnalysis,false);
  for(const row of report.findings)
   assert.deepEqual(row.issues,row.id==="same-a"?["DUPLICATE_ID"]:[]);
  assert.deepEqual(report.findings.map(r=>r.ordinal),[1,2,3,4]);
 }
 assert.equal(JSON.stringify(rows),before);
});

test("missing IDs are missing values rather than one duplicate identity",()=>{
 const rows=[0,1].map(n=>({id:"",label:"Invented "+n,score:50,observedDaysAgo:0}));
 const report=inspectDataQuality(rows);
 assert.equal(report.issueCount,2);
 assert.equal(report.cleanRows,0);
 assert(report.findings.every(row=>row.issues.join()==="MISSING_ID"));
});

