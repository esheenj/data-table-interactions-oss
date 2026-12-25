import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveTable, TableError} from '../src/table.mjs';
import {exportFilteredCSV} from '../src/export.mjs';

const rows=Object.freeze([
  {id:'below',name:'Synthetic equal',category:'research',score:79},
  {id:'edge-a',name:'Synthetic equal',category:'research',score:80},
  {id:'edge-b',name:'Synthetic equal',category:'research',score:80},
  {id:'other-category',name:'Synthetic equal',category:'design',score:100},
  {id:'other-name',name:'Fictional other',category:'research',score:100},
  {id:'top',name:'Synthetic top',category:'research',score:100},
  {id:'zero',name:'Synthetic zero',category:'research',score:0}
].map(Object.freeze));

test('inclusive score filter combines with search/category before stable sort and pagination',()=>{
  const options={search:'synthetic',category:'research',minScore:80,sortBy:'score',direction:'desc',pageSize:2};
  const first=deriveTable(rows,options);
  const last=deriveTable(rows,{...options,page:99});
  assert.deepEqual(first.rows.map(r=>r.id),['top','edge-a']);
  assert.deepEqual(last.rows.map(r=>r.id),['edge-b']);
  assert.equal(first.total,3);
  assert.equal(first.pageCount,2);
  assert.equal(last.page,2);
  assert.equal(last.start,3);
  assert.equal(last.end,3);
  assert.equal(last.hasNext,false);
  assert.equal(deriveTable(rows).total,7);
  assert.equal(deriveTable(rows,{minScore:0}).total,7);
  assert.equal(deriveTable(rows,{minScore:100}).total,3);
  assert.equal(rows[0].score,79);
});

test('CSV uses the same threshold across all pages and exports no filtered-out rows',()=>{
  const result=exportFilteredCSV(rows,{search:'synthetic',category:'research',minScore:80,
    sortBy:'score',direction:'desc',page:2,pageSize:1});
  assert.equal(result.rowCount,3);
  assert.equal(result.csv,[
    '"ID","Name","Category","Score"',
    '"top","Synthetic top","research","100"',
    '"edge-a","Synthetic equal","research","80"',
    '"edge-b","Synthetic equal","research","80"',''
  ].join('\r\n'));
  const empty=deriveTable(rows,{search:'equal',category:'research',minScore:100});
  assert.equal(empty.total,0);
  assert.equal(empty.start,0);
  assert.equal(empty.end,0);
  assert.equal(empty.pageCount,1);
});

test('invalid thresholds are rejected by both view and CSV without coercion',()=>{
  for(const minScore of [-1,101,79.5,NaN,Infinity,'80',null,true,[],{}]) {
    assert.throws(()=>deriveTable(rows,{minScore}),TableError);
    assert.throws(()=>exportFilteredCSV(rows,{minScore}),TableError);
  }
});
