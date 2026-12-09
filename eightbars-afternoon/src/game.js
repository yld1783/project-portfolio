import * as T from '../vendor/three.module.js';
import { buildRoom, STOPS, OBSTACLES, LIMITS } from './room.js';
import { buildCat } from './cat.js';
import { planner } from './motion.js';

const stage = document.querySelector('#stage');
const caption = document.querySelector('#caption-text');
const moodDisplay = document.querySelector('#mood');
const targetMarker = document.querySelector('#target');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const stats = ['hunger','energy','bond'];
const outfits = { none:'原样',bow:'领结',scarf:'围巾',hat:'贝雷帽' };
const labels = {
  idle:'发呆中',walk:'慢慢走',chase:'追球中',crouch:'准备起跳',jump:'腾空中',land:'落地了',
  expect:'等着吃饭',eat:'咔嚓咔嚓',pet:'被摸摸',happy:'很开心',sleep:'睡着了',hiss:'有点不高兴',
};
const places = {rug:'地毯',sofa:'沙发',perch:'猫爬架',window:'窗台',bed:'猫窝'};
const STORAGE = 'college-cat-room-v1';

function restore() {
  const defaults = {hunger:68,energy:78,bond:28,outfit:'none',sound:false};
  try {
    const old = JSON.parse(localStorage.getItem(STORAGE) || '{}');
    for (const key of stats)if(Number.isFinite(old?.[key]))defaults[key]=T.MathUtils.clamp(old[key],0,100);
    if (old?.outfit && Object.hasOwn(outfits, old.outfit)) defaults.outfit = old.outfit;
    defaults.sound = old?.sound === true;
  } catch {
    // A disabled or damaged browser store still permits play.
  }
  return defaults;
}

function start() {
  const saved = restore();
  const soundButton = document.querySelector('#sound');
  const cards = Object.fromEntries(stats.map(name=>[name,[document.getElementById(name),document.getElementById(name+'-value')]]));
  const renderer = new T.WebGLRenderer({antialias:true, powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.16;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.domElement.setAttribute('aria-label','可点击的3D猫咪房间');
  renderer.domElement.tabIndex=0;
  stage.prepend(renderer.domElement);

  const scene = new T.Scene();
  scene.background=new T.Color(0xcbb08b);
  const camera = new T.PerspectiveCamera(45,1,.10,45);
  camera.position.set(4.65,3.78,7.94);
  const look=new T.Vector3(-.23,1.02,-.28);
  camera.lookAt(look);
  scene.add(new T.HemisphereLight(0xffedcd,0xc18c66,2.06));
  const sun = new T.DirectionalLight(0xffd8a3,2.32);
  sun.position.set(-2.9,6.65,3.55);
  sun.target.position.set(-.38,0,-.61);
  sun.castShadow=true;
  sun.shadow.mapSize.set(1536,1536);
  Object.assign(sun.shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:.5,far:18});
  sun.shadow.bias=-.00035;
  sun.shadow.normalBias=.042;
  scene.add(sun,sun.target);
  const rim=new T.DirectionalLight(0xe4ebed,.72);
  rim.position.set(5.2,2.5,-3.0);
  scene.add(rim);
  const fill=new T.DirectionalLight(0xffefe0,.38);
  fill.position.set(2.2,1.7,7.1);
  scene.add(fill);

  const room=buildRoom(scene);
  const cat=buildCat(scene);
  const paths=planner(OBSTACLES,LIMITS);
  cat.root.position.set(-.03,.055,1.48);
  cat.root.rotation.y=.40;
  cat.outfit(saved.outfit);
  let phase='idle', phaseSince=0, timed=null, support=null, segment=null, queued=[], arrival=null, pending=null;
  let clock=0,lastFrame=0,nextIdle=20,nextSave=3,lastCaption='', nextUi=0, pets=[];
  let cameraMode='room', ballFlight=null;
  let audio;

  function store() {
    try {localStorage.setItem(STORAGE,JSON.stringify(saved));}catch{
      // Local persistence is optional.
    }
  }

  function beep(note=520,soft=.046) {
    if(!saved.sound)return;
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      if(audio.state==='suspended')void audio.resume().catch(()=>{});
      const envelope=audio.createGain();
      const tone=audio.createOscillator();
      tone.type='sine';
      tone.frequency.setValueAtTime(note,audio.currentTime);
      tone.frequency.exponentialRampToValueAtTime(note*.73,audio.currentTime+.14);
      envelope.gain.setValueAtTime(.0002,audio.currentTime);
      envelope.gain.exponentialRampToValueAtTime(soft,audio.currentTime+.025);
      envelope.gain.exponentialRampToValueAtTime(.0002,audio.currentTime+.23);
      tone.connect(envelope).connect(audio.destination);
      tone.start();tone.stop(audio.currentTime+.25);
      tone.addEventListener('ended',()=>{tone.disconnect();envelope.disconnect();},{once:true});
    }catch{
      // Web Audio may be unavailable while visuals still work.
    }
  }

  function describe(text) {
    if(lastCaption!==text){caption.textContent=text;lastCaption=text;}
  }
  function change(next,text) {
    if(phase!==next){phase=next;phaseSince=clock;}
    moodDisplay.textContent=labels[next];
    stage.dataset.state=next;
    if(text)describe(text);
  }
  function delta(name,amount) {saved[name]=T.MathUtils.clamp(saved[name]+amount,0,100);}
  function outputStats() {
    for(const key of stats) {
      const [bar,value]=cards[key];
      const normalized=Math.round(saved[key]);
      bar.value=normalized;
      value.textContent=normalized+'%';
    }
  }
  function setPressed(type,value) {
    document.querySelectorAll('[data-'+type+']').forEach(button=>{
      button.setAttribute('aria-pressed',String(button.dataset[type]===value));
    });
  }
  function updateSound() {
    soundButton.setAttribute('aria-pressed',String(saved.sound));
    soundButton.textContent=saved.sound?'声音开':'声音关';
  }
  function face(to,dt) {
    const dx=to[0]-cat.root.position.x,dz=to[2]-cat.root.position.z;
    if(Math.hypot(dx,dz)<.04)return;
    const goal=Math.atan2(dx,dz);
    const correction=Math.atan2(Math.sin(goal-cat.root.rotation.y),Math.cos(goal-cat.root.rotation.y));
    cat.root.rotation.y+=correction*(1-Math.exp(-dt*12));
  }

  function idle(message='八条在房间里发呆。') {
    timed=null;
    change('idle',message);
    nextIdle=clock+21+Math.sin(clock*.69)*6;
  }
  function hold(name,seconds,end,text) {
    timed={until:clock+seconds,end};
    change(name,text);
  }
  function lockForJump(command) {
    if(segment?.mode!=='jump')return false;
    pending=command;
    describe('等八条落地再过去。');
    return true;
  }

  function nextSegment() {
    segment=queued.shift()||null;
    if(!segment){
      const done=arrival;
      arrival=null;
      if(done)done();
      else idle();
      return;
    }
    segment.startAt=clock;
    if(segment.mode==='jump'){
      segment.from=cat.root.position.toArray();
      const distance=Math.hypot(segment.to[0]-segment.from[0],segment.to[2]-segment.from[2]);
      segment.flight=T.MathUtils.clamp(.44+distance*.11,.53,.83);
      segment.lift=T.MathUtils.clamp(.30+distance*.12,.37,.67);
      change('crouch','八条低下身，准备跳起来。');
    }else{
      change(segment.speed>1.5?'chase':'walk');
    }
  }
  function move(destination,point,done,notice,speed=1.24) {
    if(lockForJump(()=>move(destination,point,done,notice,speed)))return;
    timed=null;
    room.kibble.visible=false;
    queued=paths.route(cat.root.position.toArray(),support,destination,point,speed);
    arrival=done;
    if(notice)describe(notice);
    nextSegment();
  }

  function routeTo(name) {
    move(name,STOPS[name],()=>{
      stage.dataset.location=name;
      idle('八条到了'+places[name]+'。');
    },'八条要去'+places[name]+'。');
  }
  function finishSegment() {
    const finished=segment;
    segment=null;
    cat.root.position.fromArray(finished.to);
    if(finished.mode==='jump'){
      support=finished.slot;
      stage.dataset.location=support||'floor';
      delta('energy',-.65);
      if(pending){
        const command=pending;
        pending=null;
        queued=[];
        arrival=null;
        command();
        return;
      }
    }else{
      support=null;
      stage.dataset.location='floor';
    }
    nextSegment();
  }

  function animateMove(dt) {
    if(!segment)return 0;
    const elapsed=clock-segment.startAt;
    const [x,y,z]=segment.to;
    face(segment.to,dt);
    if(segment.mode==='walk'){
      const gap=Math.hypot(x-cat.root.position.x,z-cat.root.position.z);
      const stride=segment.speed*dt;
      if(gap<=Math.max(stride,.006)) finishSegment();
      else {
        const zoom=stride/gap;
        cat.root.position.x+=(x-cat.root.position.x)*zoom;
        cat.root.position.z+=(z-cat.root.position.z)*zoom;
        cat.root.position.y=paths.floorHeight(cat.root.position.x,cat.root.position.z);
        delta('energy',-dt*.35);
      }
      return 0;
    }
    const anticipation=.17;
    if(elapsed<anticipation)return 0;
    const t=T.MathUtils.clamp((elapsed-anticipation)/segment.flight,0,1);
    if(t<1){
      if(phase!=='jump'){change('jump','八条跳起来了。');beep(660,.022);}
      const across=t*t*(3-2*t);
      const [sx,sy,sz]=segment.from;
      cat.root.position.set(T.MathUtils.lerp(sx,x,across),
        T.MathUtils.lerp(sy,y,t)+segment.lift*4*t*(1-t),T.MathUtils.lerp(sz,z,across));
    }else{
      if(phase!=='land'){change('land','稳稳落地。');beep(240,.029);}
      cat.root.position.fromArray(segment.to);
      if(elapsed>=anticipation+segment.flight+.21)finishSegment();
    }
    return t;
  }

  function stroke() {
    if(lockForJump(stroke))return;
    if(phase==='eat'||phase==='hiss'){describe(phase==='eat'?'八条先吃完这口。':'先让八条安静一会。');return;}
    if(segment){segment=null;queued=[];arrival=null;}
    if(phase==='sleep') {
      hold('expect',.9,()=>idle('八条醒了。'),'八条睁开一只眼睛。');
      pets=[clock];
      return;
    }
    pets=pets.filter(time=>clock-time<3.15);
    pets.push(clock);
    if(pets.length>=4){
      pets=[];
      hold('hiss',1.65,()=>idle('八条缓过来了。'),'八条缩起耳朵，想自己待一会。');
      beep(175,.043);
    }else{
      delta('bond',2.4);
      hold('pet',1.28,()=>idle('八条把尾巴卷了起来。'),'八条眯着眼蹭了蹭。');
      beep(680,.019);
    }
    outputStats();store();
  }
  function feed() {
    if(lockForJump(feed))return;
    if(phase==='eat'||phase==='expect'&&room.kibble.visible)return;
    move('food',STOPS.food,()=>{
      room.kibble.visible=true;
      face([2.85,.02,.28],.25);
      hold('expect',.46,()=>{
        hold('eat',2.35,()=>{
          room.kibble.visible=false;
          delta('hunger',20);delta('bond',3);
          outputStats();store();
          hold('happy',1.10,()=>idle('八条吃饱了。'),'八条舔了舔嘴。');
        },'八条在嚼小鱼干。');
      },'八条闻到了小鱼干。');
    },'八条去找食盆了。');
  }
  function nap() {
    move('bed',STOPS.bed,()=>{
      stage.dataset.location='bed';
      hold('sleep',6,()=>{delta('energy',30);outputStats();store();idle('八条打了个哈欠，醒了。');},'八条蜷进窝里，睡着了。');
    },'八条去猫窝准备小睡。');
  }
  function play() {
    if(lockForJump(play))return;
    if(saved.energy<12){describe('八条有点累，先让它小睡吧。');return;}
    const points=[[2.35,.055,1.68],[-.25,.055,2.47],[.58,.055,-.49],[3.43,.02,.81]];
    const destination=points[Math.floor(clock*2.5)%points.length];
    ballFlight={from:room.ball.position.toArray(),to:destination,start:clock};
    move(null,destination,()=>{
      delta('energy',-6);delta('bond',5);
      hold('happy',1.25,()=>idle('八条把球拨回了地毯。'),'八条伸爪按住了球。');
      beep(590,.032);outputStats();store();
    },'毛线球滚出去了。',1.66);
  }

  function cameraUpdate(dt) {
    const catPosition=cat.root.position;
    const compactStage=stage.clientWidth<680;
    let desiredLook, desiredPosition, fov;
    if(cameraMode==='room'){
      desiredLook=new T.Vector3(-.23,1.02,-.28);
      desiredPosition=new T.Vector3(4.65,3.78,7.94);
      fov=compactStage?51:45;
    }else{
      const distance=cameraMode==='close'?2.30:3.55;
      desiredLook=new T.Vector3(catPosition.x,catPosition.y+(cameraMode==='close'?.90:.72),catPosition.z);
      if(cameraMode==='follow'&&segment?.mode==='jump'&&!reducedMotion.matches){
        desiredLook.x=T.MathUtils.lerp(desiredLook.x,segment.to[0],.19);
        desiredLook.z=T.MathUtils.lerp(desiredLook.z,segment.to[2],.19);
      }
      desiredPosition=new T.Vector3(catPosition.x+(cameraMode==='close'?.75:1.82),catPosition.y+(cameraMode==='close'?1.39:2.03),catPosition.z+distance);
      fov=cameraMode==='close'?41:46;
      if(cameraMode==='close'&&!segment&&phase!=='eat'&&phase!=='sleep')face(desiredPosition.toArray(),dt*.50);
    }
    const rate=reducedMotion.matches?1:1-Math.exp(-dt*(cameraMode==='room'?5.2:5.9));
    camera.position.lerp(desiredPosition,rate);
    look.lerp(desiredLook,rate);
    camera.fov=T.MathUtils.lerp(camera.fov,fov,rate);
    camera.updateProjectionMatrix();
    camera.lookAt(look);
  }

  function frame(now) {
    const dt=Math.min(.05,lastFrame?(now-lastFrame)/1000:.016);
    lastFrame=now;
    if(document.hidden)return;
    clock+=dt;
    const progress=animateMove(dt);
    if(timed&&clock>=timed.until){
      const end=timed.end;
      timed=null;
      end();
    }
    if(ballFlight){
      const t=T.MathUtils.clamp((clock-ballFlight.start)/.75,0,1);
      const from=ballFlight.from,to=ballFlight.to;
      room.ball.position.set(T.MathUtils.lerp(from[0],to[0],t),
        T.MathUtils.lerp(from[1],to[1],t)+.42*4*t*(1-t),T.MathUtils.lerp(from[2],to[2],t));
      room.ball.rotation.x+=dt*9;
      if(t===1)ballFlight=null;
    }
    if(phase==='idle'&&clock>=nextIdle&&!segment&&!timed){
      if(saved.energy<48)nap();
      else routeTo(['rug','sofa','perch','window'][Math.floor(clock*1.57)%4]);
    }
    if(phase!=='eat')delta('hunger',-.017*dt);
    const floor=segment?.mode==='jump'?
      (progress>.58?segment.to[1]:segment.from[1]):cat.root.position.y;
    cat.animate(phase,clock,clock-phaseSince,dt,progress,floor);
    cameraUpdate(dt);
    renderer.render(scene,camera);
    if(clock>=nextUi){outputStats();nextUi=clock+.35;}
    if(clock>=nextSave){store();nextSave=clock+3;}
  }

  let markerTimer;
  const ray=new T.Raycaster();
  const screen=new T.Vector2();
  function pick(event) {
    const view=renderer.domElement.getBoundingClientRect();
    screen.set((event.clientX-view.left)/view.width*2-1,-((event.clientY-view.top)/view.height)*2+1);
    ray.setFromCamera(screen,camera);
    const hits=ray.intersectObjects([cat.root,...room.labelled,room.floor],true).filter(({object})=>{
      for(let item=object;item;item=item.parent)if(!item.visible)return false;
      return true;
    });
    const hit=hits[0];
    if(!hit)return;
    for(let item=hit.object;item;item=item.parent){
      if(item===cat.root){stroke();return;}
      if(item.userData.place){routeTo(item.userData.place);return;}
    }
    if(hit.object!==room.floor)return;
    targetMarker.style.left=(event.clientX-view.left)+'px';
    targetMarker.style.top=(event.clientY-view.top)+'px';
    targetMarker.hidden=false;
    clearTimeout(markerTimer);
    markerTimer=setTimeout(()=>{targetMarker.hidden=true;},620);
    move(null,hit.point.toArray(),()=>idle('八条在这里停下了。'),'八条慢慢走过去。');
  }

  renderer.domElement.addEventListener('pointerup',pick);
  renderer.domElement.addEventListener('keydown',event=>{
    const moves={ArrowLeft:[-.64,0],ArrowRight:[.64,0],ArrowUp:[0,-.64],ArrowDown:[0,.64]};
    if(event.key==='Enter'){event.preventDefault();stroke();return;}
    if(moves[event.key]){
      event.preventDefault();
      const [dx,dz]=moves[event.key];
      const pos=cat.root.position;
      move(null,[pos.x+dx,.02,pos.z+dz],()=>idle(),'八条慢慢走过去。');
    }
  });
  document.querySelectorAll('[data-place]').forEach(button=>button.addEventListener('click',()=>routeTo(button.dataset.place)));
  document.querySelectorAll('[data-action]').forEach(button=>button.addEventListener('click',()=>{
    ({pet:stroke,feed,play,sleep:nap})[button.dataset.action]();
  }));
  document.querySelectorAll('[data-outfit]').forEach(button=>button.addEventListener('click',()=>{
    saved.outfit=button.dataset.outfit;
    cat.outfit(saved.outfit);
    setPressed('outfit',saved.outfit);
    describe(saved.outfit==='none'?'八条恢复原样。':'八条换上了'+outfits[saved.outfit]+'。');
    beep(820,.019);store();
  }));
  document.querySelectorAll('[data-camera]').forEach(button=>button.addEventListener('click',()=>{
    cameraMode=button.dataset.camera;
    setPressed('camera',cameraMode);
  }));
  soundButton.addEventListener('click',()=>{saved.sound=!saved.sound;updateSound();beep(420,.022);store();});
  window.addEventListener('pagehide',store);
  function resize() {
    const {clientWidth:w,clientHeight:h}=stage;
    if(!w||!h)return;
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);
  renderer.domElement.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    renderer.setAnimationLoop(null);
    document.querySelector('#error').hidden=false;
  });
  renderer.domElement.addEventListener('webglcontextrestored',()=>{
    document.querySelector('#error').hidden=true;
    renderer.setAnimationLoop(frame);
  });
  setPressed('outfit',saved.outfit);
  updateSound();
  resize();outputStats();
  stage.dataset.location='rug';
  stage.dataset.ready='true';
  idle('点地面移动，点家具让八条跳过去。');
  renderer.setAnimationLoop(frame);
}
try{
  start();
}catch(error){
  document.querySelector('#error').hidden=false;
  document.querySelectorAll('main button, #sound').forEach(button=>{button.disabled=true;});
  console.error('3D room failed to start',error);
}
