'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const rooms = new Map();
const PORT = process.env.PORT || 10000;
const COLORS = ['red', 'yellow', 'green', 'blue'];
const id = () => crypto.randomBytes(18).toString('hex');
const code = () => crypto.randomBytes(3).toString('hex').toUpperCase();
function makeDeck() {
  const d=[]; let n=0;
  for (const c of COLORS) {
    d.push({id:n++,c,v:'0'});
    for(let x=1;x<=9;x++) for(let k=0;k<2;k++) d.push({id:n++,c,v:String(x)});
    for(const v of ['skip','reverse','draw2']) for(let k=0;k<2;k++) d.push({id:n++,c,v});
  }
  for(const v of ['wild','wild4']) for(let k=0;k<4;k++) d.push({id:n++,c:'wild',v});
  for(let i=d.length-1;i>0;i--){const j=crypto.randomInt(i+1);[d[i],d[j]]=[d[j],d[i]];}
  return d;
}
function draw(r){ if(!r.deck.length){ if(r.discard.length<2) throw Error('山札がありません'); const top=r.discard.pop();r.deck=r.discard;r.discard=[top];for(let i=r.deck.length-1;i>0;i--){const j=crypto.randomInt(i+1);[r.deck[i],r.deck[j]]=[r.deck[j],r.deck[i]];} } return r.deck.pop(); }
function deal(r){r.deck=makeDeck();r.discard=[];r.direction=1;r.activeColor='';r.turn=0;r.drawn=null;r.calledUno=false;r.unoDue=null;r.winner=null;r.log='ゲーム開始！';r.players.forEach(p=>p.hand=[]);for(let j=0;j<7;j++)r.players.forEach(p=>p.hand.push(draw(r)));let top;do{top=draw(r)}while(top.c==='wild'||['skip','reverse','draw2'].includes(top.v));r.discard.push(top);r.activeColor=top.c;r.phase='play';}
function next(r,steps=1){r.turn=(r.turn+r.direction*steps+r.players.length*10)%r.players.length;r.drawn=null;r.calledUno=false;}
function active(r,token){const i=r.players.findIndex(p=>p.token===token);if(i<0)throw Object.assign(Error('参加情報が見つかりません。部屋コードから入り直してください。'),{code:'BAD_SESSION'});r.players[i].lastSeen=Date.now();return i;}
function snapshot(r,i){return {room:r.code,phase:r.phase,me:i,host:i===0,turn:r.turn,direction:r.direction,activeColor:r.activeColor,top:r.discard.at(-1),deckCount:r.deck.length,players:r.players.map((p,j)=>({name:p.name,count:p.hand.length,online:Date.now()-p.lastSeen<20000,host:j===0})),hand:r.players[i].hand,drawn:r.drawn,calledUno:r.calledUno,unoDue:r.unoDue,winner:r.winner,log:r.log,canChallenge:r.unoDue!==null&&r.unoDue!==i&&r.phase==='play'&&r.turn===i};}
function playable(r,c){const top=r.discard.at(-1);return c.c==='wild'||c.c===r.activeColor||c.v===top.v;}
function advance(r,skip=0){next(r,1+skip);if(r.phase==='play'&&r.unoDue!==null&&r.turn!==r.unoDue)r.unoDue=null;}
function act(r,i,a){const p=r.players[i];if(a.action==='state')return;
  if(a.action==='start'){if(i!==0||r.phase!=='lobby'||r.players.length<2)throw Error('ホストが2人以上で開始できます');deal(r);return;}
  if(a.action==='restart'){if(i!==0||!['done','lobby'].includes(r.phase))throw Error('ホストのみ再戦できます');r.phase='lobby';r.log='再戦の参加者を待っています';r.players.forEach(x=>x.hand=[]);return;}
  if(a.action==='challenge'){if(!snapshot(r,i).canChallenge)throw Error('UNOを指摘できるタイミングではありません');const target=r.players[r.unoDue];target.hand.push(draw(r),draw(r));r.log=`${target.name}はUNO宣言を忘れ、2枚引きました`;r.unoDue=null;return;}
  if(r.phase!=='play'||r.turn!==i)throw Error('あなたの番ではありません');
  if(r.unoDue!==null&&r.unoDue!==i)r.unoDue=null;
  if(a.action==='callUno'){if(p.hand.length!==2)throw Error('手札が2枚のときに宣言できます');r.calledUno=true;r.log=`${p.name}：UNO！`;return;}
  if(a.action==='draw'){
    if(r.drawn!==null)throw Error('すでにカードを引いています');const c=draw(r);p.hand.push(c);r.log=`${p.name}が1枚引きました`;
    if(playable(r,c)){r.drawn=c.id;} else {r.unoDue=null;advance(r);}return;
  }
  if(a.action==='pass'){if(r.drawn===null)throw Error('引いたカードを出すか、引く前に出せない場合だけ進めます');r.log=`${p.name}は引いたカードを使わず終了`;r.unoDue=null;advance(r);return;}
  if(a.action!=='play')throw Error('不明な操作');
  const c=p.hand.find(x=>x.id===a.cardId);if(!c||!playable(r,c))throw Error('そのカードは出せません');if(r.drawn!==null&&c.id!==r.drawn)throw Error('引いたカードを出すか、使わずに終了してください');
  if(p.hand.length===2&&!r.calledUno)throw Error('カードを出す前にUNOを宣言してください');
  p.hand.splice(p.hand.indexOf(c),1);r.discard.push(c);r.drawn=null;
  if(p.hand.length===0){r.phase='done';r.winner=i;r.log=`${p.name}の勝ち！`;return;}
  if(p.hand.length===1&&!r.calledUno)r.unoDue=i;else if(r.calledUno)r.unoDue=null;
  r.calledUno=false;
  let skip=0;
  if(c.v==='skip')skip=1;
  if(c.v==='reverse'){r.direction*=-1;if(r.players.length===2)skip=1;}
  if(c.v==='draw2'){const target=(r.turn+r.direction+r.players.length)%r.players.length;r.players[target].hand.push(draw(r),draw(r));skip=1;r.log=`${p.name}が＋2！ ${r.players[target].name}は2枚引きます`;}
  else if(c.v==='wild4'){const target=(r.turn+r.direction+r.players.length)%r.players.length;r.players[target].hand.push(draw(r),draw(r),draw(r),draw(r));skip=1;r.log=`${p.name}がワイルド＋4！ ${r.players[target].name}は4枚引きます`;}
  else r.log=`${p.name}がカードを出しました`;
  if(c.c==='wild'){if(!COLORS.includes(a.color))throw Error('色を選択してください');r.activeColor=a.color;}
  else r.activeColor=c.c;
  advance(r,skip);
}
async function handle(req,res){res.setHeader('Cache-Control','no-store');if(req.method==='GET'&&(req.url==='/'||req.url.startsWith('/?'))){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(path.join(__dirname,'uno-online.html')));}
  if(req.method!=='POST'||req.url!=='/api'){res.writeHead(404);return res.end('Not found');}
  res.setHeader('Content-Type','application/json; charset=utf-8');try{let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>12000)throw Error('リクエストが大きすぎます');}const a=JSON.parse(raw||'{}');let r,i;
    if(a.action==='create'){if(rooms.size>500)throw Error('部屋数が上限に達しました');let c;do{c=code()}while(rooms.has(c));const name=String(a.name||'').trim().slice(0,18)||'ホスト';r={code:c,phase:'lobby',players:[{name,token:id(),hand:[],lastSeen:Date.now()}],deck:[],discard:[],turn:0,direction:1,activeColor:'',drawn:null,calledUno:false,unoDue:null,winner:null,updated:Date.now()};rooms.set(c,r);return res.end(JSON.stringify({token:r.players[0].token,state:snapshot(r,0)}));}
    if(a.action==='join'){const c=String(a.room||'').toUpperCase();r=rooms.get(c);if(!r||r.phase!=='lobby')throw Error('部屋が見つからないか、すでにゲーム中です');if(r.players.length>=4)throw Error('この部屋は満員です');const name=String(a.name||'').trim().slice(0,18)||`プレイヤー${r.players.length+1}`;i=r.players.length;r.players.push({name,token:id(),hand:[],lastSeen:Date.now()});r.updated=Date.now();return res.end(JSON.stringify({token:r.players[i].token,state:snapshot(r,i)}));}
    r=rooms.get(String(a.room||'').toUpperCase());if(!r)throw Object.assign(Error('部屋が終了したか、サーバーが再起動しました'),{code:'ROOM_GONE'});i=active(r,a.token);act(r,i,a);r.updated=Date.now();return res.end(JSON.stringify({state:snapshot(r,i)}));
  }catch(e){res.statusCode=400;return res.end(JSON.stringify({error:e.message,code:e.code||'ACTION_ERROR'}));}}
http.createServer((req,res)=>handle(req,res).catch(e=>{res.statusCode=500;res.end('Server error');})).listen(PORT,'0.0.0.0');
setInterval(()=>{for(const [k,r] of rooms)if(Date.now()-r.updated>7200000)rooms.delete(k);},60000).unref();
