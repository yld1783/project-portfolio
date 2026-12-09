import * as T from '../vendor/three.module.js';
import { bean, box, cylinder, material, mesh, paintedTexture, tube } from './geometry.js';

const fur = material(0xc8c3c8, { roughness: 1 });
const chest = material(0xf1ebeb, { roughness: 1 });
const earPink = material(0xcf9b9f);
const toePink = material(0xd5abb3);
const ink = material(0x1c1720, { roughness: .19 });
const eyeBlack = new T.MeshBasicMaterial({color:0x100d14,side:T.DoubleSide});
const iris = new T.MeshBasicMaterial({color:0xd9e284,side:T.DoubleSide});
const shine = new T.MeshBasicMaterial({ color: 0xfffcf4 });
const gold = material(0xe4bb6a, { metalness: .37, roughness: .40 });

function ear(head, side) {
  const group = new T.Group();
  head.add(group);
  group.position.set(side*.478, .534, -.044);
  group.rotation.z = side * -.13;
  const shape = new T.Shape();
  shape.moveTo(-.17,-.07);
  shape.quadraticCurveTo(-.17,.039,-.048,.088);
  shape.bezierCurveTo(.055,.111,.121,.186,.177,.164);
  shape.bezierCurveTo(.238,.127,.200,.042,.152,-.046);
  shape.quadraticCurveTo(.08,-.136,-.17,-.07);
  const geometry = new T.ExtrudeGeometry(shape, {depth:.085,bevelEnabled:true,bevelSize:.044,bevelThickness:.037,bevelSegments:5});
  geometry.translate(0,0,-.053);
  const detail = new T.Group();
  detail.scale.x = side;
  group.add(detail);
  mesh(geometry,fur,detail);
  const inset=mesh(geometry,earPink,detail,.017,-.001,.077);
  inset.scale.set(.65,.67,.38);
  return group;
}

function eyeShape() {
  const shape = new T.Shape();
  shape.moveTo(-.202, -.007);
  shape.bezierCurveTo(-.171,.054,-.066,.106,.154,.154);
  shape.bezierCurveTo(.200,.160,.219,.079,.216,.022);
  shape.bezierCurveTo(.219,-.095,.174,-.124,.015,-.121);
  shape.bezierCurveTo(-.145,-.129,-.220,-.097,-.202,-.007);
  return new T.ShapeGeometry(shape, 20);
}

// Wrap face markings onto the front of the actual intersecting head meshes.
const faceSurfaces = [
  [0,.22,0,.674,.504,.505],
  [0,.067,.161,.580,.274,.378],
  [-.286,.067,.182,.327,.225,.322],
  [.286,.067,.182,.327,.225,.322],
];

function faceDepth(x,y) {
  let surface = 0;
  for (const [cx,cy,cz,rx,ry,rz] of faceSurfaces) {
    const remaining=1-((x-cx)/rx)**2-((y-cy)/ry)**2;
    if(remaining>0)surface=Math.max(surface,cz+rz*Math.sqrt(remaining));
  }
  return surface;
}

function curveMarking(geometry,side,extra) {
  // Each polygon also needs internal samples to bend around the head.
  const raw=geometry.toNonIndexed().getAttribute('position');
  const mapped=[];
  const count=6;
  for(let k=0;k<raw.count;k+=3){
    const a=[raw.getX(k),raw.getY(k)],b=[raw.getX(k+1),raw.getY(k+1)],c=[raw.getX(k+2),raw.getY(k+2)];
    const point=(u,v)=>{
      const x=a[0]+(b[0]-a[0])*u/count+(c[0]-a[0])*v/count;
      const y=a[1]+(b[1]-a[1])*u/count+(c[1]-a[1])*v/count;
      mapped.push(x,y,faceDepth(side*(.283+x),.197+y)+extra);
    };
    for(let u=0;u<count;u++)for(let v=0;v<count-u;v++){
      point(u,v);point(u+1,v);point(u,v+1);
      if(u+v<count-1){point(u+1,v);point(u+1,v+1);point(u,v+1);}
    }
  }
  const result=new T.BufferGeometry();
  result.setAttribute('position',new T.Float32BufferAttribute(mapped,3));
  result.computeVertexNormals();
  geometry.dispose();
  return result;
}

function eye(head, side) {
  const group = new T.Group();
  group.position.set(side*.283,.197,0);
  head.add(group);
  const drawing = new T.Group();
  drawing.scale.x = side;
  group.add(drawing);
  const black = mesh(curveMarking(eyeShape(),side,.019), eyeBlack, drawing);
  black.castShadow = false;
  const crescent = new T.Shape();
  crescent.moveTo(.142,.127);
  crescent.bezierCurveTo(.176,.135,.187,.080,.191,.040);
  crescent.bezierCurveTo(.196,-.040,.179,-.084,.143,-.095);
  crescent.bezierCurveTo(.158,-.016,.167,.045,.142,.127);
  const strip = mesh(curveMarking(new T.ShapeGeometry(crescent,16),side,.028), iris, drawing);
  strip.castShadow = false;
  const point = bean(drawing, shine, -.078,.045,faceDepth(side*.205,.242)+.026,.040,.028,.009);
  point.castShadow = false;
  const fleck = bean(drawing, shine, .025,-.032,faceDepth(side*.308,.165)+.026,.017,.015,.009);
  fleck.visible = false;
  fleck.castShadow = false;
  return {group,fleck};
}

function leg(parent, x, z) {
  const joint = new T.Group();
  joint.position.set(x,.31,z);
  parent.add(joint);
  bean(joint, chest, 0,-.117,0,.139,.224,.160);
  bean(joint, chest, 0,-.232,.055,.153,.087,.188);
  for (const dx of [-.066,0,.066]) {
    const pad = bean(joint, toePink, dx,-.254,.186,.019,.014,.012);
    pad.castShadow = false;
  }
  return joint;
}

function clothes(rig, head) {
  const bow = new T.Group();
  const scarf = new T.Group();
  const hat = new T.Group();
  rig.add(bow, scarf);
  head.add(hat);
  for (const [group, color] of [[bow,0x788a59],[scarf,0xa45648]]) {
    const surface = material(color);
    const collar = mesh(new T.TorusGeometry(.381,.047,13,38),surface,group,0,1.008,.12);
    collar.rotation.x=Math.PI/2;
    collar.scale.y=1.12;
  }
  const sage = material(0x788a59);
  for (const direction of [-1,1]) {
    const loop = bean(bow,sage,direction*.128,.855,.631,.133,.083,.050);
    loop.rotation.z = direction*-.23;
  }
  bean(bow,sage,0,.850,.674,.066,.069,.052);
  bean(bow,gold,0,.772,.651,.036,.037,.021);
  const rust=material(0xa45648);
  const fold=box(scarf,rust,.09,.769,.625,.191,.31,.052,.031);
  fold.rotation.set(.14,.06,.27);
  box(scarf,material(0xd18d73),.134,.654,.654,.170,.026,.015,.003).rotation.z=.27;
  hat.position.set(-.12,.600,.014);
  hat.rotation.z = .22;
  const ochre = material(0x986136);
  bean(hat,ochre,0,0,0,.351,.081,.267);
  bean(hat,material(0x9e683a),0,.057,-.013,.320,.094,.257);
  bean(hat,ochre,.02,.139,-.012,.024,.043,.022);
  return {bow, scarf, hat};
}

function blurShadow(scene) {
  const texture = paintedTexture(128,128,(ctx,w,h)=>{
    const gradient=ctx.createRadialGradient(w/2,h/2,5,w/2,h/2,61);
    gradient.addColorStop(0,'rgba(45,27,17,.47)');
    gradient.addColorStop(.5,'rgba(45,27,17,.23)');
    gradient.addColorStop(1,'rgba(45,27,17,0)');
    ctx.fillStyle=gradient;
    ctx.fillRect(0,0,w,h);
  });
  const surface = new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,opacity:.74,polygonOffset:true,polygonOffsetFactor:-2});
  const blob = new T.Mesh(new T.PlaneGeometry(1.57,1.27),surface);
  blob.rotation.x=-Math.PI/2;
  scene.add(blob);
  return blob;
}

export function buildCat(scene) {
  const root = new T.Group();
  root.scale.setScalar(.79);
  scene.add(root);
  const rig = new T.Group();
  root.add(rig);
  bean(rig,fur,0,.625,-.129,.454,.541,.648);
  bean(rig,chest,0,.557,.184,.414,.440,.440);
  const legs = [leg(rig,-.245,.282),leg(rig,.245,.282),leg(rig,-.235,-.499),leg(rig,.235,-.499)];
  const tail = new T.Group();
  tail.position.set(0,.53,-.622);
  rig.add(tail);
  tube(tail, fur, [[0,0,0],[-.12,.025,-.22],[-.26,.11,-.40],[-.31,.23,-.51],[-.22,.31,-.55]],.099);
  bean(tail, fur, -.22,.31,-.55,.096,.093,.093);
  const head = new T.Group();
  head.position.set(0,1.077,.208);
  rig.add(head);
  bean(head,fur,0,.22,0,.674,.504,.505);
  bean(head,chest,0,.067,.161,.580,.274,.378);
  bean(head,chest,-.286,.067,.182,.327,.225,.322);
  bean(head,chest,.286,.067,.182,.327,.225,.322);
  const ears = [ear(head,-1),ear(head,1)];
  const eyes = [eye(head,-1),eye(head,1)];
  const blushTone = material(0xe4b6b6,{roughness:1});
  for (const side of [-1,1]) {
    const flush = bean(head,blushTone,side*.395,.018,.469,.084,.041,.020);
    flush.rotation.y = side*.36;
    flush.castShadow = false;
  }
  const nose = bean(head,ink,0,-.020,.528,.036,.020,.018);
  const mouth = tube(head,ink,[[-.126,-.075],[-.090,-.103],[-.047,-.100],[0,-.073],[.050,-.100],[.091,-.102],[.125,-.073]].map(([x,y])=>[x,y,faceDepth(x,y)+.012]),.011,25);
  const openMouth = bean(head,ink,0,-.075,.507,.062,.041,.014);
  bean(openMouth,material(0xd88c91),0,-.37,.64,.68,.30,.55);
  openMouth.visible=false;
  const wardrobe=clothes(rig,head);
  const shadow=blurShadow(scene);
  const pose = { stride:0, blinkAt:2.2 };
  return {
    root, shadow,
    outfit(name) {
      Object.entries(wardrobe).forEach(([key, object]) => { object.visible = key === name; });
    },
    animate(state, now, elapsed, frameDelta, arc, height) {
      const walking = state==='walk'||state==='chase';
      const jumping = state==='jump';
      const curling = state==='sleep';
      const happy = state==='pet'||state==='happy';
      const wary = state==='hiss';
      const anticipates = state==='expect'||state==='chase';
      const eating = state==='eat';
      pose.stride += frameDelta * (state==='chase'?12:8.7);
      const step = walking ? Math.sin(pose.stride) : 0;
      const blend = 1-Math.exp(-frameDelta*11);
      const mix = (from,to) => T.MathUtils.lerp(from,to,blend);
      const reach = jumping ? Math.sin(Math.PI*arc) : 0;
      const compress = state==='crouch' ? .21 : (state==='land' ? .15*Math.max(0,1-elapsed*4.8) : 0);
      rig.position.y=mix(rig.position.y,walking?.022+.039*Math.abs(step):0);
      rig.scale.y=mix(rig.scale.y,curling?.51:1-compress+reach*.07);
      rig.scale.x=mix(rig.scale.x,curling?1.07:1+compress*.23);
      rig.rotation.x=mix(rig.rotation.x,jumping?-.24*Math.sin(2*Math.PI*arc):curling?.074:0);
      rig.rotation.z=mix(rig.rotation.z,walking?step*.048:curling?-.12:0);
      head.rotation.x=mix(head.rotation.x,eating?.29+Math.sin(elapsed*17)*.055:curling?.13:wary?-.115:anticipates?-.11:happy?-.088:step*.048);
      head.rotation.z=mix(head.rotation.z,happy?.13*Math.cos(elapsed*3):wary?-.09:.022*Math.sin(now*1.6));
      if(now>pose.blinkAt+1.7) pose.blinkAt = now+2.2+Math.sin(now*.968)*.80;
      const blink=Math.max(0,1-Math.abs(now-pose.blinkAt)/.090);
      for (const {group,fleck} of eyes) {
        const openness=curling?.055:wary?.58:happy?1.31:anticipates?1.23:1;
        group.scale.y=mix(group.scale.y,openness*Math.max(.08,1-blink*.94));
        group.scale.x=mix(group.scale.x,happy?.97:1);
        fleck.visible=happy||anticipates;
      }
      mouth.visible=!(eating||wary);
      openMouth.visible=eating||wary;
      openMouth.scale.y = eating ? .027+Math.abs(Math.sin(elapsed*19))*.023 : .051;
      nose.visible = true;
      for(const [i,part] of legs.entries()) {
        const phase=(i===0||i===3)?1:-1;
        part.rotation.x=mix(part.rotation.x,walking?step*.57*phase:jumping?reach*(i<2?.72:-.88):curling?.38:happy&&i===0?-.39:0);
        part.position.y=mix(part.position.y,.31+(walking?Math.max(0,step*phase)*.055:0));
      }
      for(const [i,part] of ears.entries()) {
        const side=i===0?-1:1;
        part.rotation.z=mix(part.rotation.z,side*(wary?-.58:curling?-.25:-.13)+Math.sin(now*2.7+i)*.043);
        part.rotation.x=mix(part.rotation.x,wary?-.44:.03*Math.sin(now*2+i));
      }
      tail.rotation.y=mix(tail.rotation.y,Math.sin(now*(wary?7:3))*(wary?.73:walking?.43:.17));
      tail.rotation.x=mix(tail.rotation.x,curling?-.35:happy?.16:jumping?-.42:0);
      shadow.position.set(root.position.x,height+.018,root.position.z+.08);
      shadow.material.opacity=jumping?.44:.74;
      shadow.scale.setScalar(jumping?1+reach*.22:1);
    },
  };
}
