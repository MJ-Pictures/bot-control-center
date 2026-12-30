"use strict";
// 9.38.1/9.38.2: Alert bei Kanalpunkte-Einlösungen. Text wird nur als Text gesetzt (kein HTML), Meldungen laufen nacheinander.
// Mit Datei: Bild/GIF/Video erscheint über der Karte, Video und Ton laufen bis zum Ende (höchstens 60 s).
const wrap=document.getElementById("wrap"),mediaBox=document.getElementById("mediaBox"),msgEl=document.getElementById("msg"),costEl=document.getElementById("cost");
let queue=[],playing=false,durationSeconds=8;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const MAX_HOLD_MS=60000,LOAD_TIMEOUT_MS=6000;
function fitScale(){
 wrap.style.zoom="1";
 const w=wrap.offsetWidth+30,h=wrap.offsetHeight+30;
 wrap.style.zoom=String(Math.min(1,innerWidth/w,innerHeight/h));
}
addEventListener("resize",fitScale);
function setDuration(value){const n=Number(value);if(Number.isInteger(n)&&n>=5&&n<=20)durationSeconds=n;}
function fit(text){const len=[...text].length;msgEl.style.fontSize=`${len>60?32:len>38?38:len>30?42:52}px`;}
// Datei laden; liefert {el, ms} (ms = Länge bei Video/Ton) oder null, wenn sie nicht lädt.
function loadMedia(media){
 return new Promise(resolve=>{
  if(!media||typeof media.url!=="string"||!media.url.startsWith("/rewards/media/"))return resolve(null);
  let el,done=false;
  const finish=value=>{if(!done){done=true;clearTimeout(timer);resolve(value);}};
  const timer=setTimeout(()=>finish(null),LOAD_TIMEOUT_MS);
  if(media.kind==="image"){el=new Image();el.alt="";el.onload=()=>finish({el,ms:0});el.onerror=()=>finish(null);el.src=media.url;}
  else if(media.kind==="video"||media.kind==="audio"){
   el=document.createElement(media.kind==="video"?"video":"audio");el.preload="auto";el.playsInline=true;
   el.onloadedmetadata=()=>finish({el,ms:Number.isFinite(el.duration)?Math.ceil(el.duration*1000)+500:0});el.onerror=()=>finish(null);el.src=media.url;
  } else resolve(null);
 });
}
function start(el){const p=el.play?.();if(p&&p.catch)p.catch(()=>{el.muted=true;el.play().catch(()=>{});});}   // Browser ohne Autoplay-Recht: stumm weiter
function stop(el){try{el.pause();el.removeAttribute("src");el.load?.();}catch{}}
async function playNext(){
 if(playing||!queue.length)return;
 playing=true;
 while(queue.length){
  const a=queue.shift();
  const loaded=await loadMedia(a.media);
  msgEl.textContent=a.message;fit(a.message);
  costEl.textContent=a.cost>0?`${a.cost.toLocaleString("de-DE")} Kanalpunkte`:"";
  mediaBox.textContent="";mediaBox.classList.remove("has");
  if(loaded&&a.media.kind!=="audio"){mediaBox.appendChild(loaded.el);mediaBox.classList.add("has");}
  fitScale();void wrap.offsetWidth;wrap.classList.add("visible");
  if(loaded&&a.media.kind!=="image")start(loaded.el);
  await sleep(Math.min(MAX_HOLD_MS,Math.max(durationSeconds*1000,loaded?.ms||0)));
  wrap.classList.remove("visible");
  if(loaded&&a.media.kind!=="image")stop(loaded.el);
  await sleep(600);
  mediaBox.textContent="";mediaBox.classList.remove("has");
 }
 playing=false;
}
function enqueue(data){
 if(!data||typeof data.message!=="string"||!data.message.trim())return;
 const media=data.media&&typeof data.media.url==="string"&&["image","video","audio"].includes(data.media.kind)?{url:data.media.url,kind:data.media.kind}:null;
 queue.push({message:data.message.slice(0,160),cost:Number.isFinite(Number(data.cost))?Math.max(0,Math.trunc(Number(data.cost))):0,media});
 if(queue.length>12)queue=queue.slice(-12);
 playNext();
}
function connect(){
 const stream=new EventSource("/api/rewards/public/stream");
 stream.addEventListener("config",event=>{try{setDuration(JSON.parse(event.data).durationSeconds);}catch{}});
 stream.addEventListener("alert",event=>{try{enqueue(JSON.parse(event.data));}catch{}});
}
fitScale();connect();
