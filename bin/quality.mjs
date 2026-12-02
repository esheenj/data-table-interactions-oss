#!/usr/bin/env node
// Original offline adapter for the existing synthetic quality model.
import {constants,lstatSync,openSync,fstatSync,readSync,closeSync} from "node:fs";
import {inspectDataQuality} from "../src/data-quality.mjs";
const MAX_BYTES=16*1024;
const usage="Usage: node bin/quality.mjs <fictional-rows.json>\nExit 0: no modeled flags; 1: findings; 2: invalid input. Synthetic data only.\n";
function readBounded(path){
 const info=lstatSync(path);
 if(!info.isFile()||info.isSymbolicLink())throw new Error("INVALID_FILE");
 const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
 try{
  const current=fstatSync(fd);
  if(!current.isFile()||current.size>MAX_BYTES)throw new Error("INVALID_FILE");
  const bytes=Buffer.alloc(MAX_BYTES+1);
  let length=0;
  while(length<bytes.length){
   const count=readSync(fd,bytes,length,bytes.length-length,null);
   if(count===0)break;
   length+=count;
  }
  if(length>MAX_BYTES)throw new Error("OVERSIZED");
  return new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,length));
 }finally{closeSync(fd);}
}
const args=process.argv.slice(2);
if(args.length===1&&args[0]==="--help"){
 process.stdout.write(usage);
}else if(args.length!==1||!args[0]||args[0].startsWith("-")){
 process.stderr.write(usage);process.exitCode=2;
}else{
 try{
  const report=inspectDataQuality(JSON.parse(readBounded(args[0])));
  process.stdout.write(JSON.stringify(report,null,2)+"\n");
  process.exitCode=report.issueCount===0?0:1;
 }catch(_){
  process.stderr.write("Rejected: expected a regular UTF-8 JSON file up to 16 KiB containing 1–50 fictional rows. See README for row fields.\n");
  process.exitCode=2;
 }
}
