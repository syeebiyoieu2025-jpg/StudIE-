(function(){
'use strict';

/* =====================================================================
   1. Sample data layer
   Replace buildData() / the status helpers with a call to the real
   booking system. Everything else reads from these shapes only:
   floor = { n, rooms:[ { id, name, floor, busy[30], slot } ] }
   busy[i] === true means the room is booked for the 30-minute slot i,
   where slot 0 starts at 07:00 and slot 29 ends at 22:00.
   ===================================================================== */
var FLOORS=35, OPEN=7*60, SLOT_MIN=30, SLOTS=30;
/* Floors and room numbers are real (floor-room). Bookings are generated. */
var ROOM_LIST={
  6:['06','08','10','11','12','13','15','17'],
  9:['06'],
  12:['06','09'],
  15:['06','07'],
  18:['05','08','10','11','12','13','15','16','17'],
  21:['06','08','21','23']
};

function hash(str){var h=2166136261>>>0;for(var i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
function rng(seed){var a=seed>>>0;return function(){a|=0;a=a+0x6D2B79F5|0;var t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function pad(n){return (n<10?'0':'')+n;}
function fmt(slot){var m=OPEN+slot*SLOT_MIN;return pad(Math.floor(m/60))+':'+pad(m%60);}

function madridNow(){
  try{
    var parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
    var g=function(t){for(var i=0;i<parts.length;i++){if(parts[i].type===t)return parts[i].value;}return '0';};
    return {date:g('year')+'-'+g('month')+'-'+g('day'),minutes:(+g('hour'))*60+(+g('minute'))};
  }catch(e){
    var d=new Date();
    return {date:d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()),minutes:d.getHours()*60+d.getMinutes()};
  }
}

function buildData(dateKey){
  var floors=[];
  for(var f=1;f<=FLOORS;f++){
    var rooms=[],list=ROOM_LIST[f]||[];
    if(list.length){
      var lr=rng(hash('layout'+f));
      var occ=0.28+lr()*0.4;
      for(var i=0;i<list.length;i++){
        var id=pad(f)+'-'+list[i];
        var sr=rng(hash(dateKey+id));
        var busy=[];for(var b=0;b<SLOTS;b++)busy.push(false);
        var s=0;
        while(s<SLOTS){
          var peak=1+0.5*Math.sin(Math.PI*s/SLOTS);
          if(sr()<occ*0.55*peak){
            var len=1+Math.floor(sr()*4);
            for(var q=0;q<len&&s+q<SLOTS;q++)busy[s+q]=true;
            s+=len;
          }else s++;
        }
        rooms.push({id:id,name:'Room '+id,floor:f,busy:busy,slot:i});
      }
    }
    floors.push({n:f,rooms:rooms});
  }
  return floors;
}

function roomStatus(room,s){
  var busy=room.busy[s],j=s+1;
  while(j<SLOTS&&room.busy[j]===busy)j++;
  var until=j>=SLOTS?'22:00':fmt(j);
  return {free:!busy,until:until,text:(busy?'Busy until ':'Free until ')+until};
}
function floorStats(f,s){
  var rooms=DATA[f-1].rooms,free=0;
  for(var i=0;i<rooms.length;i++){if(!rooms[i].busy[s])free++;}
  return {free:free,total:rooms.length};
}
function buildingStats(s){
  var free=0,total=0;
  for(var f=1;f<=FLOORS;f++){var st=floorStats(f,s);free+=st.free;total+=st.total;}
  return {free:free,total:total};
}
function hasRooms(f){return DATA[f-1].rooms.length>0;}
function nextFreeSlot(f,s){
  var rooms=DATA[f-1].rooms;
  for(var t=s+1;t<SLOTS;t++){for(var i=0;i<rooms.length;i++){if(!rooms[i].busy[t])return t;}}
  return -1;
}

/* =====================================================================
   2. State
   ===================================================================== */
var now=madridNow();
var DATA=buildData(now.date);
var rawSlot=Math.floor((now.minutes-OPEN)/SLOT_MIN);
var isOpenNow=rawSlot>=0&&rawSlot<SLOTS;
var state={slot:isOpenNow?rawSlot:6,follow:isOpenNow,floor:null,room:null,onlyFree:false,hoverFloor:null,hoverRoom:null,dur:2,confirm:null,bookings:[],view:'rooms'};

var $=function(s){return document.querySelector(s);};
var wrap=$('#wrap'),canvas=$('#scene'),tip=$('#tip'),live=$('#live');
var reduceMotion=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function icon(name){
  var p={
    check:'<circle cx="12" cy="12" r="10"/><path d="M8 12.5l2.7 2.7L16 9.5"/>',
    clock:'<circle cx="12" cy="12" r="10"/><path d="M12 7v5l3 2"/>',
    up:'<path d="M6 15l6-6 6 6"/>',
    down:'<path d="M6 9l6 6 6-6"/>',
    back:'<path d="M19 12H5M12 19l-7-7 7-7"/>'
  };
  return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">'+p[name]+'</svg>';
}
var liveTimer=null;
function announce(msg){
  clearTimeout(liveTimer);
  liveTimer=setTimeout(function(){live.textContent='';setTimeout(function(){live.textContent=msg;},30);},250);
}

/* =====================================================================
   3. Panel UI
   ===================================================================== */
var timeInput=$('#time'),timeOut=$('#time-out'),detail=$('#detail'),grid=$('#floor-grid');

function buildGrid(){
  var html='';
  for(var f=1;f<=FLOORS;f++){if(!ROOM_LIST[f])continue;html+='<button type="button" class="floor-btn" data-floor="'+f+'"><span class="n">'+f+'</span><span class="c"></span></button>';}
  grid.innerHTML=html;
}
function renderGrid(){
  var btns=grid.querySelectorAll('.floor-btn');
  for(var i=0;i<btns.length;i++){
    var b=btns[i],f=+b.getAttribute('data-floor'),st=floorStats(f,state.slot);
    var c=b.querySelector('.c');
    if(!st.total){
      b.setAttribute('aria-disabled','true');
      b.setAttribute('aria-pressed','false');
      b.setAttribute('aria-label','Floor '+f+', no study rooms');
      c.textContent='none';
    }else{
      b.removeAttribute('aria-disabled');
      b.setAttribute('aria-pressed',state.floor===f?'true':'false');
      b.setAttribute('aria-label','Floor '+f+', '+st.free+' of '+st.total+' rooms free');
      c.textContent=st.free+' free';
    }
  }
}
function renderTime(){
  timeInput.value=state.slot;
  timeOut.textContent=fmt(state.slot)+(state.follow?' now':'');
  timeInput.setAttribute('aria-valuetext',fmt(state.slot)+(state.follow?', current time':''));
}
function renderNotice(){
  var n=$('#notice');
  if(isOpenNow||state.view==='bookings'){n.hidden=true;return;}
  n.hidden=false;
  $('#notice-text').textContent='Room booking is closed right now (booking is open 07:00 to 22:00, Madrid time). You are seeing a preview for '+fmt(state.slot)+'. Move the slider to check another time.';
}
function stepFloor(dir){
  var f=state.floor==null?(dir>0?3:FLOORS+1):state.floor;
  for(var n=f+dir;n>=1&&n<=FLOORS;n+=dir){if(hasRooms(n))return n;}
  return null;
}
function bestFloor(){
  var best=null,bc=-1;
  for(var f=1;f<=FLOORS;f++){var st=floorStats(f,state.slot);if(st.total&&st.free>bc){bc=st.free;best=f;}}
  return best;
}
function renderDetail(){
  var s=state.slot,html='';
  if(state.floor==null){
    var b=buildingStats(s);
    html+='<h2 id="detail-h">Choose a floor</h2>';
    html+='<p class="summary"><strong>'+b.free+' of '+b.total+'</strong> study rooms are free at '+fmt(s)+'.</p>';
    html+='<p class="muted">Select a floor on the tower, or jump straight to the quietest one.</p>';
    html+='<div class="btn-row"><button type="button" class="btn btn-primary" data-act="best">Show floor with most free rooms</button></div>';
  }else{
    var f=state.floor,st=floorStats(f,s),rooms=DATA[f-1].rooms;
    var below=stepFloor(-1),above=stepFloor(1);
    html+='<div class="back-bar"><button type="button" class="btn btn-secondary" data-act="whole">'+icon('back')+'Back to whole tower</button></div>';
    html+='<div class="detail-head"><div><h2 id="detail-h">Floor '+f+'</h2>';
    html+='<p class="big"><strong>'+st.free+' of '+st.total+'</strong> rooms free at '+fmt(s)+'</p></div>';
    html+='<div class="stepper">';
    html+='<button type="button" class="icon-btn" data-act="below" aria-label="Floor below'+(below?' (floor '+below+')':'')+'"'+(below?'':' disabled')+'>'+icon('down')+'</button>';
    html+='<button type="button" class="icon-btn" data-act="above" aria-label="Floor above'+(above?' (floor '+above+')':'')+'"'+(above?'':' disabled')+'>'+icon('up')+'</button>';
    html+='</div></div>';
    html+='<label class="check"><input type="checkbox" id="only-free"'+(state.onlyFree?' checked':'')+'> Show free rooms only</label>';
    var list='',shown=0;
    for(var i=0;i<rooms.length;i++){
      var r=rooms[i],rs=roomStatus(r,s);
      if(state.onlyFree&&!rs.free)continue;
      shown++;
      list+='<li><button type="button" class="room '+(rs.free?'is-free':'is-busy')+'" data-room="'+r.id+'" aria-pressed="'+(state.room===r.id?'true':'false')+'">'+
        '<span><span class="room-name">'+r.name+'</span></span>'+
        '<span class="badge '+(rs.free?'free':'busy')+'">'+icon(rs.free?'check':'clock')+'<span>'+rs.text+'</span></span></button>'+bookingHtml(r,rs)+'</li>';
    }
    if(shown){html+='<p class="muted">Pick a free room to book it.</p>';html+='<ul class="rooms" aria-label="Study rooms on floor '+f+'">'+list+'</ul>';}
    else{
      var nf=nextFreeSlot(f,s);
      html+='<p class="empty">No free rooms on this floor at '+fmt(s)+'. '+(nf>=0?'A room frees up at '+fmt(nf)+'.':'Nothing else is free today.')+'</p>';
    }
    
  }
  detail.innerHTML=html;
}
function renderAll(){
  renderTime();renderNotice();renderGrid();renderDetail();renderQuota();renderMyBookings();renderView();paint3D();updateLegend();
}
function updateLegend(){$('#legend-rooms').hidden=(state.floor==null);}

function summaryAnnouncement(){
  if(state.floor==null){var b=buildingStats(state.slot);return fmt(state.slot)+': '+b.free+' of '+b.total+' study rooms free.';}
  var st=floorStats(state.floor,state.slot);
  return 'Floor '+state.floor+' at '+fmt(state.slot)+': '+st.free+' of '+st.total+' rooms free.';
}

function isDesktop(){return window.matchMedia('(min-width:960px)').matches;}
function selectFloor(n,opts){
  opts=opts||{};
  if(n!=null&&!hasRooms(n)){announce('Floor '+n+' has no study rooms.');return;}
  state.floor=n;state.room=null;state.confirm=null;state.view='rooms';
  buildRooms(n);
  userZoomed=false;setCamGoals();
  renderAll();
  announce(n==null?'Showing the whole tower. '+summaryAnnouncement():'Floor '+n+' selected. '+summaryAnnouncement());
  if(opts.scroll){detail.scrollIntoView({block:isDesktop()?'start':'nearest',behavior:reduceMotion?'auto':'smooth'});}
}
function setSlot(s,follow){
  state.slot=Math.max(0,Math.min(SLOTS-1,s));
  state.follow=!!follow;
  renderAll();
  announce(summaryAnnouncement());
}
function setActiveRoom(id,scroll){
  state.room=(state.room===id)?null:id;if(state.confirm&&state.confirm.id!==state.room)state.confirm=null;
  state.view='rooms';renderDetail();renderView();paint3D();
  if(scroll&&state.room){
    var el=detail.querySelector('[data-room="'+state.room+'"]');
    if(el)el.scrollIntoView({block:'nearest',behavior:reduceMotion?'auto':'smooth'});
  }
  if(state.room){
    var r=findRoom(state.room);
    if(r){announce(r.name+', '+roomStatus(r,state.slot).text+'.');}
  }
}
function findRoom(id){
  if(state.floor==null)return null;
  var rooms=DATA[state.floor-1].rooms;
  for(var i=0;i<rooms.length;i++){if(rooms[i].id===id)return rooms[i];}
  return null;
}

/* ---- demo booking flow: nothing is sent anywhere ---- */
var WEEK_SLOTS=10,bseq=0;
function hrs(n){return String(n*SLOT_MIN/60);}
function usedSlots(){var n=0;for(var i=0;i<state.bookings.length;i++)n+=state.bookings[i].dur;return n;}
function leftSlots(){return Math.max(0,WEEK_SLOTS-usedSlots());}
function maxDur(r,s){var n=0;while(s+n<SLOTS&&!r.busy[s+n]&&n<4)n++;return Math.min(n,leftSlots());}
function durLabel(n){var m=n*SLOT_MIN;return m<60?m+' min':(m/60)+' h';}
function nextFreeForRoom(r,s){for(var i=s+1;i<SLOTS;i++){if(!r.busy[i])return i;}return -1;}
function roomById(floor,id){var rs=DATA[floor-1].rooms;for(var i=0;i<rs.length;i++){if(rs[i].id===id)return rs[i];}return null;}

function renderQuota(){
  var u=usedSlots(),l=leftSlots(),full=l===0;
  $('#quota-text').textContent=hrs(u)+' h of 5 h used';
  $('#quota-fill').style.width=Math.min(100,u/WEEK_SLOTS*100)+'%';
  var bar=$('#quota-bar');bar.setAttribute('aria-valuenow',hrs(u));bar.setAttribute('aria-valuetext',hrs(u)+' of 5 hours used');
  $('#quota-note').textContent=full?'Weekly limit reached. Cancel a booking to book again.':hrs(l)+' h left this week.';
}
function renderView(){
  var b=state.view==='bookings';
  $('#sec-time').hidden=b;detail.hidden=b;$('#sec-floors').hidden=b;$('#mybook').hidden=!b;
  var btn=$('#mybook-btn');btn.setAttribute('aria-pressed',b?'true':'false');
  $('#mybook-count').textContent=state.bookings.length;
  btn.setAttribute('aria-label','My bookings, '+state.bookings.length+(b?', showing':''));
  renderNotice();
}
function renderMyBookings(){
  var h='<div class="back-bar"><button type="button" class="btn btn-secondary" data-act="rooms">'+icon('back')+'Back to rooms</button></div>';
  h+='<h2 id="mybook-h" tabindex="-1">My bookings</h2>';
  if(!state.bookings.length){
    h+='<p class="empty">No bookings yet. Pick a free room to book it.</p>';
    h+='<button type="button" class="btn btn-primary btn-block" data-act="rooms">Find a room</button>';
  }else{
    var list=state.bookings.slice().sort(function(a,b){return a.start-b.start;});
    h+='<ul class="rooms" aria-label="Your bookings">';
    for(var i=0;i<list.length;i++){
      var k=list[i];
      h+='<li class="bk"><p class="room-name">'+k.name+'</p>'+
        '<p class="room-meta">Floor '+k.floor+', today, '+fmt(k.start)+' to '+fmt(k.start+k.dur)+' ('+durLabel(k.dur)+')</p>'+
        '<p class="bk-mail">'+icon('check')+'Confirmation sent to your email</p>'+
        '<button type="button" class="btn btn-secondary" data-act="cancel-b" data-bid="'+k.uid+'">Cancel booking</button></li>';
    }
    h+='</ul>';
  }
  $('#mybook').innerHTML=h;
}
function showView(v){
  state.view=v;renderAll();
  if(v==='bookings'){
    var hd=$('#mybook-h');if(hd)hd.focus({preventScroll:true});
    if(isDesktop()){$('#panel').scrollTop=0;}else{$('#panel').scrollIntoView({block:'start',behavior:reduceMotion?'auto':'smooth'});}
    announce('My bookings. '+state.bookings.length+(state.bookings.length===1?' booking.':' bookings.')+' '+hrs(usedSlots())+' of 5 hours used this week.');
  }else{
    $('#panel').focus({preventScroll:true});
    announce('Back to rooms.');
  }
}
function bookingHtml(r,rs){
  if(state.room!==r.id)return '';
  var h='<div class="book" id="book-box">',c=state.confirm;
  if(c&&c.id===r.id){
    h+='<div class="book-done" id="book-done" tabindex="-1" role="status">'+icon('check')+
      '<div><p><strong>Booked</strong> '+fmt(c.start)+' to '+fmt(c.start+c.dur)+'</p>'+
      '<p class="sub">Confirmation sent to your email.</p></div></div>'+
      '<button type="button" class="btn btn-primary btn-block" data-act="mybook">View my bookings</button>'+
      '<button type="button" class="btn btn-secondary btn-block" data-act="cancel">Cancel booking</button>';
  }else if(rs.free){
    if(leftSlots()===0){
      h+='<p>You have used all 5 hours this week. Cancel a booking to book this room.</p>'+
        '<button type="button" class="btn btn-secondary btn-block" data-act="mybook">View my bookings</button>';
    }else{
      var mx=maxDur(r,state.slot);if(state.dur>mx)state.dur=mx;if(state.dur<1)state.dur=1;
      h+='<p class="book-sum">'+fmt(state.slot)+' to '+fmt(state.slot+state.dur)+'</p>';
      h+='<fieldset class="dur"><legend class="sr-only">Length of booking</legend>';
      for(var n=1;n<=mx;n++){
        h+='<label class="pill"><input type="radio" name="dur" value="'+n+'"'+(state.dur===n?' checked':'')+'><span>'+durLabel(n)+'</span></label>';
      }
      h+='</fieldset>';
      h+='<button type="button" class="btn btn-primary btn-block" data-act="book">Book '+r.name+'</button>';
    }
  }else{
    var nf=nextFreeForRoom(r,state.slot);
    if(nf>=0){h+='<p>Busy at '+fmt(state.slot)+'. Free from '+fmt(nf)+'.</p><button type="button" class="btn btn-secondary btn-block" data-act="jump" data-slot="'+nf+'">Check '+fmt(nf)+'</button>';}
    else{h+='<p>Not free again today. Try another room.</p>';}
  }
  return h+'</div>';
}
function doBook(){
  var r=findRoom(state.room);if(!r||r.busy[state.slot])return;
  var n=Math.min(state.dur,maxDur(r,state.slot));if(n<1)return;
  for(var i=0;i<n;i++)r.busy[state.slot+i]=true;
  var bk={uid:++bseq,id:r.id,floor:r.floor,name:r.name,start:state.slot,dur:n};
  state.bookings.push(bk);state.confirm=bk;
  renderAll();
  var d=$('#book-done');if(d)d.focus();
  announce('Booked '+r.name+', '+fmt(bk.start)+' to '+fmt(bk.start+n)+'. Confirmation sent to your email. '+hrs(leftSlots())+' hours left this week. This is a demo: nothing was really booked or emailed.');
}
function cancelBooking(uid){
  var i=-1;for(var j=0;j<state.bookings.length;j++){if(state.bookings[j].uid===uid){i=j;break;}}
  if(i<0)return;
  var bk=state.bookings[i],r=roomById(bk.floor,bk.id);
  if(r){for(var k=0;k<bk.dur;k++)r.busy[bk.start+k]=false;}
  state.bookings.splice(i,1);
  if(state.confirm&&state.confirm.uid===uid)state.confirm=null;
  renderAll();
  announce('Booking cancelled. '+hrs(leftSlots())+' hours left this week.');
}
function doCancel(){if(state.confirm)cancelBooking(state.confirm.uid);}
$('#mybook-btn').addEventListener('click',function(){showView(state.view==='bookings'?'rooms':'bookings');});
$('#mybook').addEventListener('click',function(e){
  var a=e.target.closest('[data-act]');if(!a)return;
  var act=a.getAttribute('data-act');
  if(act==='rooms')showView('rooms');
  else if(act==='cancel-b'){
    cancelBooking(+a.getAttribute('data-bid'));
    var hd=$('#mybook-h');if(hd)hd.focus({preventScroll:true});
  }
});
timeInput.addEventListener('input',function(){setSlot(+timeInput.value,false);});
$('#now-btn').addEventListener('click',function(){
  var n=madridNow();var raw=Math.floor((n.minutes-OPEN)/SLOT_MIN);
  isOpenNow=raw>=0&&raw<SLOTS;
  setSlot(isOpenNow?raw:6,isOpenNow);
});
grid.addEventListener('click',function(e){
  var b=e.target.closest('.floor-btn');if(!b)return;
  var f=+b.getAttribute('data-floor');
  if(b.getAttribute('aria-disabled')==='true'){announce('Floor '+f+' has no study rooms.');return;}
  selectFloor(f,{scroll:false});
  detail.scrollIntoView({block:'nearest',behavior:reduceMotion?'auto':'smooth'});
});
detail.addEventListener('click',function(e){
  var a=e.target.closest('[data-act]');
  if(a){
    var act=a.getAttribute('data-act');
    if(act==='best'){selectFloor(bestFloor());}
    else if(act==='whole'){selectFloor(null);}
    else if(act==='below'){var d=stepFloor(-1);if(d)selectFloor(d);}
    else if(act==='above'){var u=stepFloor(1);if(u)selectFloor(u);}
    else if(act==='book'){doBook();}
    else if(act==='cancel'){doCancel();}
    else if(act==='mybook'){showView('bookings');}
    else if(act==='jump'){setSlot(+a.getAttribute('data-slot'),false);}
    return;
  }
  var r=e.target.closest('[data-room]');
  if(r){setActiveRoom(r.getAttribute('data-room'),false);}
});
detail.addEventListener('change',function(e){
  if(e.target&&e.target.id==='only-free'){state.onlyFree=e.target.checked;renderDetail();var cb=$('#only-free');if(cb)cb.focus();}
  else if(e.target&&e.target.name==='dur'){state.dur=+e.target.value;renderDetail();var rd=detail.querySelector('input[name=dur]:checked');if(rd)rd.focus();}
});
setInterval(function(){
  if(!state.follow)return;
  var n=madridNow();var raw=Math.floor((n.minutes-OPEN)/SLOT_MIN);
  if(raw>=0&&raw<SLOTS&&raw!==state.slot){state.slot=raw;renderAll();}
},60000);

/* =====================================================================
   4. 3D tower
   ===================================================================== */
var FLOOR_H=1,SLAB=0.14,ROOM_H=0.6;
var gl=null,scene,camera,renderer;
var floorObjs=[],floorTargets=[],roomObjs=[],roomGroup=null,staticMats=[];
var T={};
var cam={yaw:0.65,pitch:0.2,dist:84,ty:17.5};
var goal={yaw:0.65,pitch:0.2,dist:84,ty:17.5};
var base={overview:84,selected:26};
var userZoomed=false,introT=reduceMotion?99:0;
var ruler=$('#ruler'),rulerEls={};

function tok(n){return getComputedStyle(document.documentElement).getPropertyValue(n).trim();}
function readTheme(){
  var map={low:'--scene-glass-low',high:'--scene-glass-high',none:'--scene-glass-none',slab:'--scene-slab',edge:'--scene-edge',core:'--scene-core',ring:'--scene-ring',roomFree:'--scene-room-free',roomBusy:'--scene-room-busy',active:'--scene-active',selected:'--scene-selected',shadow:'--scene-shadow'};
  for(var k in map){T[k]=new THREE.Color(tok(map[k]));}
  for(var i=0;i<staticMats.length;i++){staticMats[i].m.color.copy(T[staticMats[i].k]);}
  if(gl&&gl.shadowMat){gl.shadowMat.map=makeShadowTexture();gl.shadowMat.needsUpdate=true;}
  if(gl)paint3D(true);
}
function makeShadowTexture(){
  var c=document.createElement('canvas');c.width=c.height=256;
  var x=c.getContext('2d'),g=x.createRadialGradient(128,128,0,128,128,128);
  var col=T.shadow,r=Math.round(col.r*255),gg=Math.round(col.g*255),b=Math.round(col.b*255);
  g.addColorStop(0,'rgba('+r+','+gg+','+b+',0.34)');
  g.addColorStop(0.5,'rgba('+r+','+gg+','+b+',0.12)');
  g.addColorStop(1,'rgba('+r+','+gg+','+b+',0)');
  x.fillStyle=g;x.fillRect(0,0,256,256);
  return new THREE.CanvasTexture(c);
}
function footprint(f){if(f<=3)return 11;if(f===35)return 7;return 8;}

function initScene(){
  try{
    renderer=new THREE.WebGLRenderer({canvas:canvas,antialias:true,alpha:true});
  }catch(e){
    $('#gl-fallback').hidden=false;canvas.style.display='none';return false;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
  renderer.setClearColor(0x000000,0);
  scene=new THREE.Scene();
  camera=new THREE.PerspectiveCamera(32,1,1,400);
  gl={};
  readTheme();

  // ground: shadow blob + rings
  var shadowMat=new THREE.MeshBasicMaterial({map:makeShadowTexture(),transparent:true,depthWrite:false});
  var shadow=new THREE.Mesh(new THREE.PlaneGeometry(46,46),shadowMat);
  shadow.rotation.x=-Math.PI/2;shadow.position.y=-0.03;scene.add(shadow);
  gl.shadowMat=shadowMat;
  [16,27,42].forEach(function(r){
    var m=new THREE.MeshBasicMaterial({color:T.ring,transparent:true,opacity:0.7,depthWrite:false,side:THREE.DoubleSide});
    staticMats.push({m:m,k:'ring'});
    var ring=new THREE.Mesh(new THREE.RingGeometry(r,r+0.14,128),m);
    ring.rotation.x=-Math.PI/2;ring.position.y=-0.02;scene.add(ring);
  });

  // service core running the full height
  var coreH=FLOORS*FLOOR_H+0.2;
  var coreMat=new THREE.MeshBasicMaterial({color:T.core});
  staticMats.push({m:coreMat,k:'core'});
  var core=new THREE.Mesh(new THREE.BoxGeometry(2.6,coreH,2.6),coreMat);
  core.position.y=coreH/2;scene.add(core);

  // floors
  for(var f=1;f<=FLOORS;f++){
    var w=footprint(f),g=new THREE.Group();
    g.position.y=(f-1)*FLOOR_H;
    var slabMat=new THREE.MeshBasicMaterial({color:T.slab});
    var slab=new THREE.Mesh(new THREE.BoxGeometry(w,SLAB,w),slabMat);
    slab.position.y=SLAB/2;
    var gh=FLOOR_H-SLAB;
    var glassGeo=new THREE.BoxGeometry(w-0.12,gh,w-0.12);
    var glassMat=new THREE.MeshBasicMaterial({color:T.low,transparent:true,opacity:0.3,depthWrite:false});
    var glass=new THREE.Mesh(glassGeo,glassMat);
    glass.position.y=SLAB+gh/2;glass.renderOrder=1;
    var edgeMat=new THREE.LineBasicMaterial({color:T.edge,transparent:true,opacity:0.5});
    var edges=new THREE.LineSegments(new THREE.EdgesGeometry(glassGeo),edgeMat);
    edges.position.copy(glass.position);edges.renderOrder=1;
    slab.userData.floor=f;glass.userData.floor=f;
    g.add(slab,glass,edges);scene.add(g);
    floorTargets.push(slab,glass);
    floorObjs.push({n:f,slab:slab,slabMat:slabMat,glass:glass,glassMat:glassMat,edgeMat:edgeMat,
      cur:{col:new THREE.Color(T.low),gop:0.3,eop:0.5,slab:new THREE.Color(T.slab),edge:new THREE.Color(T.edge)},
      tgt:{col:new THREE.Color(T.low),gop:0.3,eop:0.5,slab:new THREE.Color(T.slab),edge:new THREE.Color(T.edge)}});
  }

  // crown: roof plate
  var topY=FLOORS*FLOOR_H;
  var roofMat=new THREE.MeshBasicMaterial({color:T.slab});staticMats.push({m:roofMat,k:'slab'});
  var roof=new THREE.Mesh(new THREE.BoxGeometry(7.2,0.16,7.2),roofMat);roof.position.y=topY+0.08;scene.add(roof);
  return true;
}

/* rooms of the selected floor, seen through the glass */
var ROOM_SLOTS=[
  {x:-2.6,z:-3.25,w:2.5,d:1.4},{x:0,z:-3.25,w:2.5,d:1.4},{x:2.6,z:-3.25,w:2.5,d:1.4},
  {x:3.25,z:-1.2,w:1.4,d:2.3},{x:3.25,z:1.2,w:1.4,d:2.3},
  {x:2.6,z:3.25,w:2.5,d:1.4},{x:0,z:3.25,w:2.5,d:1.4},{x:-2.6,z:3.25,w:2.5,d:1.4},
  {x:-3.25,z:1.2,w:1.4,d:2.3},{x:-3.25,z:-1.2,w:1.4,d:2.3}
];
var ROOM_ORDER=[0,5,3,8,1,6,4,9,2,7];
function clearRooms(){
  if(!gl)return;
  if(roomGroup){
    scene.remove(roomGroup);
    roomGroup.traverse(function(o){if(o.geometry)o.geometry.dispose();if(o.material)o.material.dispose();});
    roomGroup=null;
  }
  roomObjs=[];
}
function buildRooms(f){
  if(!gl)return;
  clearRooms();
  if(f==null)return;
  var rooms=DATA[f-1].rooms;
  roomGroup=new THREE.Group();roomGroup.position.y=(f-1)*FLOOR_H+SLAB;
  for(var i=0;i<rooms.length;i++){
    var sl=ROOM_SLOTS[ROOM_ORDER[i]],r=rooms[i];
    var geo=new THREE.BoxGeometry(sl.w-0.1,ROOM_H,sl.d-0.1);
    var mat=new THREE.MeshBasicMaterial({color:T.roomFree,transparent:true,opacity:0,depthWrite:false});
    var mesh=new THREE.Mesh(geo,mat);mesh.renderOrder=3;
    var eMat=new THREE.LineBasicMaterial({color:T.edge,transparent:true,opacity:0});
    var edges=new THREE.LineSegments(new THREE.EdgesGeometry(geo),eMat);edges.renderOrder=4;
    mesh.add(edges);
    mesh.position.set(sl.x,ROOM_H/2,sl.z);
    var rec={room:r,mesh:mesh,mat:mat,eMat:eMat,baseY:ROOM_H/2,
      cur:{col:new THREE.Color(T.roomFree),op:0,sy:1},tgt:{col:new THREE.Color(T.roomFree),op:0.92,sy:1}};
    mesh.userData.rec=rec;
    roomGroup.add(mesh);roomObjs.push(rec);
  }
  scene.add(roomGroup);
}

/* push current state into per-object targets (animated in the frame loop) */
function paint3D(instant){
  if(!gl)return;
  var sel=state.floor,s=state.slot;
  for(var i=0;i<floorObjs.length;i++){
    var fo=floorObjs[i],st=floorStats(fo.n,s),ratio=st.total?st.free/st.total:0;
    var t=fo.tgt;
    if(st.total){t.col.copy(T.low).lerp(T.high,ratio);t.gop=0.22+0.42*ratio;}
    else{t.col.copy(T.none);t.gop=0.16;}
    t.eop=0.5;t.slab.copy(T.slab);t.edge.copy(T.edge);
    if(sel!=null){
      if(fo.n===sel){t.gop=0.1;t.eop=1;t.slab.copy(T.selected);t.edge.copy(T.selected);}
      else if(fo.n>sel){t.gop=0.025;t.eop=0.1;}
      else{t.gop*=0.5;t.eop=0.3;}
    }
    if(state.hoverFloor===fo.n&&fo.n!==sel&&st.total){t.gop=Math.min(0.85,t.gop+0.22);t.eop=1;t.edge.copy(T.selected);}
    if(instant){fo.cur.col.copy(t.col);fo.cur.gop=t.gop;fo.cur.eop=t.eop;fo.cur.slab.copy(t.slab);fo.cur.edge.copy(t.edge);}
  }
  for(var j=0;j<roomObjs.length;j++){
    var ro=roomObjs[j],free=!ro.room.busy[s];
    var active=state.room===ro.room.id,hover=state.hoverRoom===ro.room.id;
    ro.tgt.col.copy(free?T.roomFree:T.roomBusy);
    if(active)ro.tgt.col.copy(free?T.active:T.roomBusy);
    ro.tgt.op=free?0.95:0.6;
    ro.tgt.sy=active?1.9:(hover?1.4:1);
    if(instant){ro.cur.col.copy(ro.tgt.col);ro.cur.op=ro.tgt.op;ro.cur.sy=ro.tgt.sy;}
  }
}

/* camera */
function setCamGoals(){
  if(state.floor==null){goal.ty=17.5;goal.pitch=0.2;goal.dist=base.overview;}
  else{goal.ty=(state.floor-1)*FLOOR_H+0.6;goal.pitch=0.82;goal.dist=base.selected;}
}
function resize(){
  if(!gl)return;
  var w=wrap.clientWidth,h=wrap.clientHeight;if(!w||!h)return;
  renderer.setSize(w,h,false);
  var asp=w/h,t=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
  camera.aspect=asp;
  base.overview=Math.max(84,7.2/(t*asp)*1.5);
  base.selected=Math.max(26,8.4/(t*asp*0.92));
  var wide=w>=760;
  var shiftX=wide?w*0.09:0,shiftY=wide?18:46;
  camera.setViewOffset(w,h,-shiftX,shiftY,w,h);
  if(!userZoomed){goal.dist=state.floor==null?base.overview:base.selected;}
}
function updateCamera(dt){
  var k=reduceMotion?1:1-Math.exp(-dt*7);
  cam.yaw+=(goal.yaw-cam.yaw)*k;
  cam.pitch+=(goal.pitch-cam.pitch)*k;
  cam.dist+=(goal.dist-cam.dist)*k;
  cam.ty+=(goal.ty-cam.ty)*k;
  var cp=Math.cos(cam.pitch);
  camera.position.set(Math.sin(cam.yaw)*cp*cam.dist,cam.ty+Math.sin(cam.pitch)*cam.dist,Math.cos(cam.yaw)*cp*cam.dist);
  camera.lookAt(0,cam.ty,0);
}
function lerpScene(dt){
  var k=reduceMotion?1:Math.min(1,dt*9),i;
  for(i=0;i<floorObjs.length;i++){
    var fo=floorObjs[i],c=fo.cur,t=fo.tgt;
    c.col.lerp(t.col,k);c.gop+=(t.gop-c.gop)*k;c.eop+=(t.eop-c.eop)*k;
    c.slab.lerp(t.slab,k);c.edge.lerp(t.edge,k);
    fo.glassMat.color.copy(c.col);fo.glassMat.opacity=c.gop;
    fo.edgeMat.opacity=c.eop;fo.edgeMat.color.copy(c.edge);
    fo.slabMat.color.copy(c.slab);
  }
  for(i=0;i<roomObjs.length;i++){
    var ro=roomObjs[i],rc=ro.cur,rt=ro.tgt;
    rc.col.lerp(rt.col,k);rc.op+=(rt.op-rc.op)*k;rc.sy+=(rt.sy-rc.sy)*k;
    ro.mat.color.copy(rc.col);ro.mat.opacity=rc.op;
    ro.eMat.opacity=Math.min(1,rc.op+0.05);ro.eMat.color.copy(T.edge);
    ro.mesh.scale.y=rc.sy;ro.mesh.position.y=ro.baseY+(rc.sy-1)*ROOM_H/2;
  }
}
var _v=new THREE.Vector3();
function updateRuler(){
  var w=wrap.clientWidth,h=wrap.clientHeight;if(!w||!h)return;
  var ppu=(h/2)/(cam.dist*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)));
  var step=ppu*FLOOR_H>=30?1:5,sel=state.floor,selY=null,ys=[],xs=[],f;
  for(f=1;f<=FLOORS;f++){
    _v.set(0,(f-1)*FLOOR_H+FLOOR_H/2,0).project(camera);
    xs[f]=(_v.x*0.5+0.5)*w;ys[f]=(-_v.y*0.5+0.5)*h;
  }
  if(sel!=null)selY=ys[sel];
  for(f=1;f<=FLOORS;f++){
    var el=rulerEls[f],show=false;
    if(f===sel)show=true;
    else if(step===1||hasRooms(f)||f===1||f===FLOORS)show=(selY==null||Math.abs(ys[f]-selY)>24);
    if(ys[f]<10||ys[f]>h-10)show=false;
    if(show){
      var x=xs[f]+6.6*ppu+10;
      el.style.visibility='visible';
      el.style.transform='translate('+Math.round(Math.min(x,w-52))+'px,'+Math.round(ys[f]-9)+'px)';
      el.classList.toggle('is-selected',f===sel);
    }else{el.style.visibility='hidden';}
  }
}
function buildRuler(){
  var html='';
  for(var f=1;f<=FLOORS;f++)html+='<div class="ruler-label" data-f="'+f+'">'+f+'</div>';
  ruler.innerHTML=html;
  var els=ruler.children;
  for(var i=0;i<els.length;i++)rulerEls[+els[i].getAttribute('data-f')]=els[i];
}

/* interaction */
var ray=new THREE.Raycaster(),ndc=new THREE.Vector2();
function pick(cx,cy){
  var r=canvas.getBoundingClientRect();
  ndc.set(((cx-r.left)/r.width)*2-1,-((cy-r.top)/r.height)*2+1);
  ray.setFromCamera(ndc,camera);
  if(roomObjs.length){
    var meshes=[];for(var i=0;i<roomObjs.length;i++)meshes.push(roomObjs[i].mesh);
    var rh=ray.intersectObjects(meshes,false)[0];
    if(rh)return {room:rh.object.userData.rec.room};
  }
  var fh=ray.intersectObjects(floorTargets,false)[0];
  if(fh)return {floor:fh.object.userData.floor};
  return null;
}
function hideTip(){tip.hidden=true;}
function showTip(cx,cy,title,sub){
  var r=wrap.getBoundingClientRect();
  tip.innerHTML='<strong>'+title+'</strong><span>'+sub+'</span>';
  tip.hidden=false;
  var x=cx-r.left+16,y=cy-r.top+16;
  x=Math.max(8,Math.min(x,r.width-tip.offsetWidth-8));
  y=Math.max(8,Math.min(y,r.height-tip.offsetHeight-8));
  tip.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px)';
}
function hoverAt(cx,cy){
  var h=pick(cx,cy),hf=null,hr=null,sel=false;
  if(h&&h.room){
    hr=h.room.id;sel=true;
    var rs=roomStatus(h.room,state.slot);
    showTip(cx,cy,h.room.name,rs.text);
  }else if(h&&h.floor){
    hf=h.floor;var st=floorStats(h.floor,state.slot);
    if(st.total){sel=true;showTip(cx,cy,'Floor '+h.floor,st.free+' of '+st.total+' rooms free');}
    else{showTip(cx,cy,'Floor '+h.floor,'No study rooms');}
  }else hideTip();
  canvas.classList.toggle('is-pointer',sel);
  if(hf!==state.hoverFloor||hr!==state.hoverRoom){state.hoverFloor=hf;state.hoverRoom=hr;paint3D();}
}
function clearHover(){
  hideTip();canvas.classList.remove('is-pointer');
  if(state.hoverFloor!=null||state.hoverRoom!=null){state.hoverFloor=null;state.hoverRoom=null;paint3D();}
}
function introStop(){introT=99;}
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function zoomBy(factor){userZoomed=true;goal.dist=clamp(goal.dist*factor,12,130);}

function bindInput(){
  var ptrs={},count=0,downPos=null,moved=false,pinch=null;
  function dist2(){var k=Object.keys(ptrs);var a=ptrs[k[0]],b=ptrs[k[1]];return Math.hypot(a.x-b.x,a.y-b.y)||1;}
  canvas.addEventListener('pointerdown',function(e){
    try{canvas.setPointerCapture(e.pointerId);}catch(_){}
    ptrs[e.pointerId]={x:e.clientX,y:e.clientY};count=Object.keys(ptrs).length;
    downPos={x:e.clientX,y:e.clientY};moved=false;introStop();hideTip();
    if(count===2)pinch={d:dist2(),z:goal.dist};
  });
  canvas.addEventListener('pointermove',function(e){
    var p=ptrs[e.pointerId];
    if(p){
      if(count===1){
        var dx=e.clientX-p.x,dy=e.clientY-p.y;
        if(Math.hypot(e.clientX-downPos.x,e.clientY-downPos.y)>5)moved=true;
        if(moved){goal.yaw-=dx*0.006;goal.pitch=clamp(goal.pitch+dy*0.004,0.04,1.35);}
        p.x=e.clientX;p.y=e.clientY;
      }else if(count===2&&pinch){
        p.x=e.clientX;p.y=e.clientY;
        userZoomed=true;goal.dist=clamp(pinch.z*pinch.d/dist2(),12,130);moved=true;
      }
    }else if(e.pointerType==='mouse'){hoverAt(e.clientX,e.clientY);}
  });
  function release(e,isUp){
    var wasOne=count===1;
    delete ptrs[e.pointerId];count=Object.keys(ptrs).length;pinch=null;
    if(isUp&&wasOne&&!moved){
      var h=pick(e.clientX,e.clientY);
      if(h&&h.room){setActiveRoom(h.room.id,true);}
      else if(h&&h.floor){
        if(hasRooms(h.floor)){if(state.floor!==h.floor)selectFloor(h.floor,{scroll:true});}
        else announce('Floor '+h.floor+' has no study rooms.');
      }
    }
  }
  canvas.addEventListener('pointerup',function(e){release(e,true);});
  canvas.addEventListener('pointercancel',function(e){release(e,false);});
  canvas.addEventListener('pointerleave',function(e){if(e.pointerType==='mouse'&&count===0)clearHover();});
  canvas.addEventListener('wheel',function(e){e.preventDefault();introStop();zoomBy(Math.exp(e.deltaY*0.0012));},{passive:false});
  canvas.addEventListener('keydown',function(e){
    var handled=true;introStop();
    switch(e.key){
      case 'ArrowLeft':goal.yaw-=0.2;break;
      case 'ArrowRight':goal.yaw+=0.2;break;
      case 'ArrowUp':{var u=stepFloor(1);if(u)selectFloor(u);break;}
      case 'ArrowDown':{if(state.floor==null){selectFloor(stepFloor(-1));}else{var d=stepFloor(-1);if(d)selectFloor(d);}break;}
      case '+':case '=':zoomBy(0.85);break;
      case '-':case '_':zoomBy(1.18);break;
      case 'Escape':case 'Home':
        if(state.floor!=null)selectFloor(null);
        goal.yaw=0.65;userZoomed=false;setCamGoals();break;
      default:handled=false;
    }
    if(handled)e.preventDefault();
  });
  $('#reset-view').addEventListener('click',function(){
    introStop();userZoomed=false;goal.yaw=0.65;
    if(state.floor!=null)selectFloor(null);else setCamGoals();
    announce('View reset.');
  });
}

var last=performance.now();
function frame(t){
  var dt=Math.min(0.05,(t-last)/1000);last=t;
  if(introT<5){introT+=dt;goal.yaw+=dt*0.4*(1-introT/5);}
  updateCamera(dt);lerpScene(dt);
  renderer.render(scene,camera);
  updateRuler();
  requestAnimationFrame(frame);
}

/* =====================================================================
   5. Boot
   ===================================================================== */
buildGrid();
var glOk=false;
try{glOk=initScene();}catch(err){console.error(err);$('#gl-fallback').hidden=false;canvas.style.display='none';}
if(glOk){
  buildRuler();
  paint3D(true);
  resize();
  cam.dist=goal.dist=base.overview;
  bindInput();
  if(window.ResizeObserver){new ResizeObserver(resize).observe(wrap);}else{window.addEventListener('resize',resize);}
  var mq=window.matchMedia('(prefers-color-scheme: dark)');
  var onTheme=function(){readTheme();};
  if(mq.addEventListener)mq.addEventListener('change',onTheme);
  new MutationObserver(onTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  requestAnimationFrame(frame);
}else{
  buildRooms=function(){};clearRooms=function(){};paint3D=function(){};
}
renderAll();
})();
