"use strict";
// 9.38.1: Alert bei Kanalpunkte-Einlösungen. Text wird nur als Text gesetzt (kein HTML), Meldungen laufen nacheinander.
const card=document.getElementById("card"),msgEl=document.getElementById("msg"),costEl=document.getElementById("cost");
let queue=[],playing=false,durationSeconds=8;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function resize(){const k=Math.min(1,innerWidth/990,innerHeight/210);card.style.zoom=String(k);}
addEventListener("resize",resize);resize();
function setDuration(value){const n=Number(value);if(Number.isInteger(n)&&n>=5&&n<=20)durationSeconds=n;}
function fit(text){const len=[...text].length;msgEl.style.fontSize=`${len>90?30:len>64?36:len>44?42:52}px`;}
async function playNext(){
 if(playing||!queue.length)return;
 playing=true;
 while(queue.length){
  const a=queue.shift();
  msgEl.textContent=a.message;fit(a.message);
  costEl.textContent=a.cost>0?`${a.cost.toLocaleString("de-DE")} Kanalpunkte`:"";
  void card.offsetWidth;card.classList.add("visible");
  await sleep(durationSeconds*1000);
  card.classList.remove("visible");await sleep(600);
 }
 playing=false;
}
function enqueue(data){
 if(!data||typeof data.message!=="string"||!data.message.trim())return;
 queue.push({message:data.message.slice(0,160),cost:Number.isFinite(Number(data.cost))?Math.max(0,Math.trunc(Number(data.cost))):0});
 if(queue.length>12)queue=queue.slice(-12);
 playNext();
}
function connect(){
 const stream=new EventSource("/api/rewards/public/stream");
 stream.addEventListener("config",event=>{try{setDuration(JSON.parse(event.data).durationSeconds);}catch{}});
 stream.addEventListener("alert",event=>{try{enqueue(JSON.parse(event.data));}catch{}});
}
connect();
