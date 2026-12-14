import {inspectDataQuality} from "./data-quality.mjs";
const field=id=>document.getElementById(id);
const fixture=[
 {id:"fictional-a",label:"Imaginary Alpha",score:88,observedDaysAgo:3},
 {id:"fictional-a",label:"",score:null,observedDaysAgo:45},
 {id:"",label:"Unnamed fictional row",score:110,observedDaysAgo:7}
];
field("input").value=JSON.stringify(fixture,null,2);
let latestReport=null,validatedInput=null;
function invalidate(){
 latestReport=null;validatedInput=null;
 field("download").disabled=true;
 field("finding-filter").disabled=true;
 field("finding-filter").value="all";
 field("filter-status").textContent="";
 field("filter-empty").hidden=true;
 field("rows").replaceChildren();
 field("output").hidden=true;
}
function render(){
 invalidate();
 const raw=field("input").value;
 if(new TextEncoder().encode(raw).length>16384){
  field("status").textContent="Rejected: fictional JSON is larger than 16 KiB.";return;
 }
 let report;
 try{report=inspectDataQuality(JSON.parse(raw));}
 catch(_){field("status").textContent="Rejected: check row shape, score type, age and JSON syntax.";return;}
 field("status").textContent=report.inspectedRows+" fictional records reviewed · "+report.issueCount+" findings.";
 field("summary").textContent=report.cleanRows+" example rows without heuristic flags. Analysis readiness: "+(report.readyForAnalysis?"illustrative only":"not ready")+".";
 latestReport=report;validatedInput=raw;
 field("finding-filter").disabled=false;
 showRows();
 field("output").hidden=false;
 field("download").disabled=false;
}
function showRows(){
 if(!latestReport)return;
 if(field("input").value!==validatedInput){
  invalidate();field("status").textContent="Input changed; inspect again before downloading.";return;
 }
 const mode=field("finding-filter").value;
 const rows=latestReport.findings.filter(row=>mode==="all"||
  (mode==="flagged"?row.issues.length>0:mode==="clean"?row.issues.length===0:row.issues.includes(mode)));
 field("rows").replaceChildren();
 field("filter-status").textContent="Showing "+rows.length+" of "+latestReport.inspectedRows+
  " reviewed rows. JSON download includes all "+latestReport.inspectedRows+" reviewed rows.";
 field("filter-empty").hidden=rows.length!==0;
 for(const row of rows){
  const li=document.createElement("li");
  const title=document.createElement("strong");
  title.textContent="Row "+row.ordinal+" · "+(row.id||"missing ID");
  const label=document.createElement("p");
  label.textContent="Label: "+(row.label||"not supplied");
  const flags=document.createElement("p");
  flags.textContent=row.issues.length?row.issues.join(" · "):"No modeled flags; not proof of trustworthy data.";
  li.append(title,label,flags);field("rows").append(li);
 }
}
field("finding-filter").addEventListener("change",showRows);
field("input").addEventListener("input",()=>{
 invalidate();field("status").textContent="Input changed; inspect again before downloading.";
});
field("download").addEventListener("click",()=>{
 if(!latestReport||field("download").disabled)return;
 if(field("input").value!==validatedInput){
  invalidate();field("status").textContent="Input changed; inspect again before downloading.";return;
 }
 const link=document.createElement("a");
 link.href="data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(latestReport,null,2)+"\n");
 link.download="fictional-data-quality-report.json";
 document.body.append(link);link.click();link.remove();
 field("status").textContent="Validated fictional report prepared for local download; nothing uploaded.";
});
field("inspect").addEventListener("click",render);
field("reset").addEventListener("click",()=>{
 field("input").value=JSON.stringify(fixture,null,2);render();field("input").focus();
});
render();
