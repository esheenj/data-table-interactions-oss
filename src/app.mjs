import {sampleRows} from "../examples/data.mjs";
import {deriveTable} from "./table.mjs";
import {exportFilteredCSV} from "./export.mjs";
const $=s=>document.querySelector(s);
let settings={search:"",category:"all",minScore:0,sortBy:"name",direction:"asc",page:1,pageSize:4};
const cell=(row,text)=>{const el=document.createElement("td");el.textContent=String(text);row.append(el);};
function render(){
 const x=deriveTable(sampleRows,settings);
 settings.page=x.page;
 const body=$("#table-body");body.replaceChildren();
 for(const item of x.rows){
   const tr=document.createElement("tr");
   cell(tr,item.name);cell(tr,item.category);cell(tr,item.score+"/100");
   body.append(tr);
 }
 $("#empty").hidden=x.total!==0;
 $("#pager").textContent=x.total?x.start+"–"+x.end+" of "+x.total:"0 matching records";
 $("#page").textContent="Page "+x.page+" of "+x.pageCount;
 $("#prev").disabled=!x.hasPrevious;$("#next").disabled=!x.hasNext;$("#export").disabled=x.total===0;
 $("#export-status").textContent="";
 for(const button of document.querySelectorAll("[data-sort]")){
   const name=button.dataset.sort;
   const active=name===settings.sortBy;
   button.textContent=(name==="name"?"Name":name==="category"?"Category":"Score")+(active?(settings.direction==="asc"?" ↑":" ↓"):" ↕");
   button.closest("th").setAttribute("aria-sort",active?(settings.direction==="asc"?"ascending":"descending"):"none");
 }
}
$("#query").addEventListener("input",event=>{settings={...settings,search:event.target.value,page:1};render();});
$("#category").addEventListener("change",event=>{settings={...settings,category:event.target.value,page:1};render();});
$("#min-score").addEventListener("change",event=>{settings={...settings,minScore:Number(event.target.value),page:1};render();});
$("#page-size").addEventListener("change",event=>{settings={...settings,pageSize:Number(event.target.value),page:1};render();});
document.querySelectorAll("[data-sort]").forEach(button=>button.addEventListener("click",()=>{
 const sortBy=button.dataset.sort;
 const direction=settings.sortBy===sortBy&&settings.direction==="asc"?"desc":"asc";
 settings={...settings,sortBy,direction,page:1};render();button.focus();
}));
$("#prev").addEventListener("click",()=>{settings={...settings,page:settings.page-1};render();});
$("#next").addEventListener("click",()=>{settings={...settings,page:settings.page+1};render();});
$("#export").addEventListener("click",()=>{
 const {csv,rowCount}=exportFilteredCSV(sampleRows,settings);
 if(!rowCount)return;
 const link=document.createElement("a");
 link.href="data:text/csv;charset=utf-8,"+encodeURIComponent("\uFEFF"+csv);
 link.download="fictional-filtered-rows.csv";
 document.body.append(link);link.click();link.remove();
 $("#export-status").textContent=rowCount+" fictional matching rows prepared as CSV. This is a local download, not a data upload.";
});
$("#clear").addEventListener("click",()=>{settings={search:"",category:"all",minScore:0,sortBy:"name",direction:"asc",page:1,pageSize:4};
 $("#query").value="";$("#category").value="all";$("#min-score").value="0";$("#page-size").value="4";render();$("#query").focus();});
render();



