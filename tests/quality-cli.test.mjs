import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,readFileSync,rmSync,symlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
const root=new URL("../",import.meta.url);
const run=(...args)=>spawnSync(process.execPath,["bin/quality.mjs",...args],{
 cwd:root,encoding:"utf8",timeout:5000
});
const clean=[{id:"fictional-clean",label:"Invented row",score:42,observedDaysAgo:0}];
function withFile(callback){
 const directory=mkdtempSync(join(tmpdir(),"fictional-quality-cli-"));
 const input=join(directory,"rows.json");
 try{return callback(input,directory);}finally{rmSync(directory,{recursive:true,force:true});}
}
const rejected=response=>{
 assert.equal(response.status,2,response.stderr);
 assert.equal(response.stdout,"");
 assert.doesNotMatch(response.stderr,/PRIVATE_SENTINEL|rows\.json|secret-column/);
};
test("quality CLI reports clean rows, preserves input and retains non-certification fields",()=>{
 withFile(input=>{
  const original=JSON.stringify(clean);writeFileSync(input,original);
  const response=run(input);assert.equal(response.status,0,response.stderr);
  assert.equal(response.stderr,"");
  const report=JSON.parse(response.stdout);
  assert.equal(report.schema,"fictional-data-quality-v1");
  assert.equal(report.inspectedRows,1);assert.equal(report.issueCount,0);
  assert.equal(report.productionValidated,false);
  assert.match(report.disclaimer,/not a source-of-truth/);
  assert.equal(readFileSync(input,"utf8"),original);
  assert.equal(run(input).stdout,response.stdout);
 });
});
test("quality CLI returns findings as JSON with exit one instead of implicit approval",()=>{
 const response=run("examples/quality.json");
 assert.equal(response.status,1,response.stderr);
 const report=JSON.parse(response.stdout);
 assert.equal(report.issueCount,7);assert.equal(report.inspectedRows,3);
 assert.equal(report.cleanRows,0);
 assert.deepEqual(report.findings[0].issues,["DUPLICATE_ID"]);
 assert.equal(report.readyForAnalysis,false);
 assert.deepEqual(report.findings[1].issues,[
  "DUPLICATE_ID","MISSING_LABEL","MISSING_SCORE","STALE_SAMPLE_OVER_30_DAYS"
 ]);
 assert.equal(response.stderr,"");
});
test("quality CLI enforces the byte boundary and rejects malformed UTF-8 without input leakage",()=>{
 withFile(input=>{
  const json=JSON.stringify(clean);
  writeFileSync(input,json+" ".repeat(16384-Buffer.byteLength(json)));
  assert.equal(run(input).status,0);
  writeFileSync(input,json+" ".repeat(16385-Buffer.byteLength(json)));
  rejected(run(input));
  writeFileSync(input,Buffer.concat([Buffer.from('["PRIVATE_SENTINEL'),Buffer.from([0xff]),Buffer.from('"]')]));
  rejected(run(input));
 });
});
test("quality CLI rejects malformed JSON, unsupported rows and unexpected fields without echo",()=>{
 withFile(input=>{
  for(const value of ['PRIVATE_SENTINEL {', "[]", '[{"id":"PRIVATE_SENTINEL","label":3}]',
   JSON.stringify([{...clean[0],"secret-column":"PRIVATE_SENTINEL"}])]){
   writeFileSync(input,value);rejected(run(input));
  }
 });
});
test("quality CLI refuses symlinks, directories, missing paths and unsupported arguments",()=>{
 withFile((input,directory)=>{
  writeFileSync(input,JSON.stringify(clean));
  const link=join(directory,"alias.json");symlinkSync(input,link);
  rejected(run(link));rejected(run(directory));rejected(run(join(directory,"absent.json")));
  assert.equal(run().status,2);assert.equal(run("--unknown").status,2);
  assert.equal(run(input,input).status,2);
  const help=run("--help");assert.equal(help.status,0);assert.match(help.stdout,/Synthetic data only/);
  assert.equal(readFileSync(input,"utf8"),JSON.stringify(clean));
 });
});
