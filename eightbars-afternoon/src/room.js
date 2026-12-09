import * as T from '../vendor/three.module.js';
import { bean, box, cylinder, fabric, material, mesh, paintedTexture, tube } from './geometry.js';

export const STOPS = {
  rug: [0, .035, 1.05],
  food: [2.85, .02, .60],
  bed: [-2.46, .19, .65],
  sofa: [1.48, .68, -2.34],
  perch: [-3.61, 1.57, -2.48],
  window: [-2.45, 1.93, -3.52],
};
// Furniture footprints are inflated by half a cat before route planning.
export const OBSTACLES = [
  { x1: -.13, x2: 3.29, z1: -3.79, z2: -1.56 },
  { x1: -4.49, x2: -2.67, z1: -3.56, z2: -1.38 },
  { x1: -4.98, x2: -3.85, z1: -.64, z2: 1.64 },
  { x1: -3.19, x2: -1.77, z1: .02, z2: 1.32 },
  { x1: 3.57, x2: 4.68, z1: -3.81, z2: -2.30 },
];
export const LIMITS = { x: [-4.75, 4.68], z: [-3.68, 3.48] };

function floorTexture() {
  return paintedTexture(1024, 1024, (ctx, w, h, random) => {
    ctx.fillStyle = '#775032';
    ctx.fillRect(0, 0, w, h);
    const tones = ['#b88055', '#c18b5c', '#b57d52', '#ce9868', '#c38f62', '#bb8557'];
    for (let row = 0; row < 21; row++) {
      const y = row * 50, start = -150 + random() * 130;
      for (let x = start; x < w;) {
        const length = 180 + random() * 165;
        ctx.fillStyle = tones[Math.floor(random() * tones.length)];
        ctx.fillRect(x + 1, y + 1, length - 2, 48);
        for (let grain = 0; grain < 27; grain++) {
          const gy = y + 3 + random() * 43;
          ctx.strokeStyle = random() > .56 ? '#fff1c023' : '#58362028';
          ctx.lineWidth = .65 + random();
          ctx.beginPath();
          ctx.moveTo(x + 3, gy);
          ctx.bezierCurveTo(x + length * .36, gy + 7, x + length * .62, gy - 5, x + length - 3, gy + 1);
          ctx.stroke();
        }
        x += length;
      }
    }
  });
}

function sceneryTexture() {
  return paintedTexture(512, 480, (ctx, w, h, random) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#99b2ab');
    sky.addColorStop(.55, '#e6d3a0');
    sky.addColorStop(1, '#aba47a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.filter = 'blur(8px)';
    const colors = ['#d5ba7a', '#756b4c', '#e8ca7f', '#a1a16e', '#70815a', '#f5d794'];
    for (let i = 0; i < 125; i++) {
      ctx.fillStyle = colors[i % colors.length];
      ctx.globalAlpha = .25 + random() * .55;
      ctx.beginPath();
      ctx.ellipse(random() * w, (random() * .85 + .17) * h, 9 + random() * 42, 8 + random() * 34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function plant(parent, x, y, z, scale, ceramic) {
  const arrangement = new T.Group();
  arrangement.position.set(x, y, z);
  arrangement.scale.setScalar(scale);
  parent.add(arrangement);
  cylinder(arrangement, ceramic, 0, .18, 0, .26, .20, .34);
  cylinder(arrangement, ceramic, 0, .34, 0, .27, .27, .07);
  cylinder(arrangement, material(0x583827), 0, .377, 0, .224, .224, .012);
  const greens = [0x586b38, 0x768646, 0x395635, 0x84924c].map(color => material(color));
  const stem = material(0x677449);
  for (let index = 0; index < 10; index++) {
    const angle = index * Math.PI * .75;
    const radius = .20 + (index % 5) * .068;
    const height = .58 + (9 - index) * .047;
    const dx = Math.cos(angle) * radius, dz = Math.sin(angle) * radius;
    tube(arrangement, stem, [[0, .34, 0], [dx * .44, height * .80, dz * .45], [dx, height, dz]], .010, 9);
    const leaf = bean(arrangement, greens[index % greens.length], dx, height, dz, .085, .027, .175);
    leaf.rotation.set(.20 + (index % 2) * .35, Math.PI / 2 - angle, -.28);
  }
}

export function buildRoom(scene) {
  const world = new T.Group();
  scene.add(world);
  const wood = material(0x976243);
  const frontWood = material(0xb47a50);
  const lightWood = material(0xd3a16a);
  const cream = material(0xe4ca9f);
  const wall = material(0xf2d7ad);
  const rust = fabric('#b35e3c');
  const lighterRust = fabric('#c17656');
  const moss = fabric('#87906a');
  const ivory = fabric('#eedab3');
  const seam = material(0xe2b38c);
  const dark = material(0x3d3022);
  const greenGlaze = material(0xa3a077, {roughness:.52});
  const pottery = material(0xead5ab, {roughness:.60});
  const labelled = [];

  const plank = new T.PlaneGeometry(10.32, 8.1);
  plank.rotateX(-Math.PI / 2);
  const floor = mesh(plank, material(0xffffff, {map:floorTexture()}), world, 0, 0, -.16);
  floor.castShadow = false;
  box(world, wood, 0, -.18, -.16, 10.40, .34, 8.17, .07);
  box(world, wall, -5.13, 1.99, -.18, .17, 4.0, 8.15, .06);
  box(world, wall, 1.89, 1.99, -4.17, 6.55, 4.0, .16, .05);
  box(world, wall, -4.76, 1.99, -4.17, .73, 4.0, .16);
  box(world, wall, -2.92, .78, -4.17, 3.09, 1.55, .16);
  box(world, wall, -2.92, 3.81, -4.17, 3.09, .40, .16);
  box(world, lightWood, 0, .09, -4.03, 10.16, .16, .07);
  box(world, lightWood, -5.02, .09, -.14, .07, .16, 7.94);

  const artPaper = material(0xf5dcc0);
  const frameWood = material(0x8f6041);
  for (const [z,y,w,h] of [[.08,2.51,.58,.76],[-.74,2.91,.52,.54]]) {
    box(world,frameWood,-4.99,y,z,.086,h,w,.02);
    box(world,artPaper,-4.937,y,z,.028,h-.081,w-.077,.007);
    const colors=[0xad6a4d,0x97956a,0xceb689];
    for(let i=0;i<3;i++){
      const shape=bean(world,material(colors[i]),-4.920,y+(i-1)*.075,z+(i-1)*.055,.008,h*(.21+i*.025),w*.14);
      shape.rotation.x=.34+i*.27;
    }
  }

  const outdoors = mesh(new T.PlaneGeometry(3.04, 2.19), new T.MeshBasicMaterial({ map: sceneryTexture() }), world, -2.87, 2.59, -4.28);
  outdoors.castShadow = false;
  for (const x of [-4.41, -2.88, -1.36]) {
    box(world, frontWood, x, 2.60, -4.04, .13, 2.23, .14, .025);
  }
  for (const y of [1.50, 2.55, 3.69]) {
    box(world, frontWood, -2.88, y, -4.04, 3.16, .12, .14, .022);
  }
  box(world, lightWood, -2.87, 1.50, -3.94, 3.35, .13, .39, .035);
  const curtain = fabric('#e9cda5');
  for (let i=0; i<8; i++) {
    bean(world, curtain, -4.50 + i*.057, 2.59, -3.88 + Math.sin(i)*.05, .078, 1.106, .104);
  }

  const rugGeometry = new T.PlaneGeometry(5.65, 3.85);
  rugGeometry.rotateX(-Math.PI / 2);
  const rugGroup = new T.Group();
  rugGroup.position.set(.42, 0, 1.13);
  world.add(rugGroup);
  const rugSurface = fabric('#daca9f');
  box(rugGroup, rugSurface, 0, .025, 0, 5.68, .049, 3.87, .06);
  const top = mesh(rugGeometry, rugSurface, rugGroup, 0, .051, 0);
  top.castShadow = false;
  const stripe = material(0xaf8d66);
  for (const offset of [-1.72, -1.62, 1.62, 1.72]) {
    box(rugGroup, stripe, 0, .053, offset, 5.38, .004, .028, 0);
  }
  for (let i = 0; i<39; i++) {
    for (const direction of [-1, 1]) {
      box(rugGroup, ivory, (2.85 + (i % 2) * .026) * direction, .033, -1.82 + i * .096, .14, .011, .022, .01);
    }
  }

  const sofa = new T.Group();
  sofa.position.set(1.56, 0, -2.71);
  sofa.userData.place = 'sofa';
  world.add(sofa);
  labelled.push(sofa);
  for (const x of [-1.29, 1.29]) {
    for (const z of [-.55, .55]) {
      cylinder(sofa, wood, x, .10, z, .087, .065, .20);
    }
  }
  box(sofa, rust, 0, .34, 0, 3.06, .38, 1.51, .14);
  box(sofa, rust, 0, .82, -.58, 3.02, .98, .39, .15);
  for (const x of [-1.37, 1.37]) {
    box(sofa, rust, x, .68, .02, .35, .65, 1.45, .14);
  }
  for (const x of [-.59, .59]) {
    box(sofa, lighterRust, x, .548, .20, 1.15, .265, 1.00, .13);
    box(sofa, seam, x, .513, .705, 1.05, .018, .023, .007);
    const back = box(sofa, lighterRust, x, .925, -.405, 1.14, .66, .29, .12);
    back.rotation.x = -.14;
  }
  const pillow = box(sofa, moss, .95, .94, -.10, .49, .53, .24, .13);
  pillow.rotation.set(-.22, -.15, -.24);
  const pillow2 = box(sofa, ivory, -1.03, .89, -.15, .46, .47, .24, .13);
  pillow2.rotation.set(-.29, .20, .30);
  const throwBlanket = box(sofa, ivory, 1.31, .827, .36, .30, .034, .91, .012);
  throwBlanket.rotation.z = -.04;
  box(sofa, ivory, 1.46, .693, .718, .30, .26, .026, .009);

  const climber = new T.Group();
  climber.userData.place = 'perch';
  world.add(climber);
  labelled.push(climber);
  box(climber, moss, -3.60, .115, -2.47, 1.61, .20, 1.52, .10);
  box(climber, moss, -3.68, .35, -2.6, .97, .53, .86, .11);
  bean(climber, dark, -3.68, .34, -2.157, .27, .215, .018);
  box(climber, ivory, -3.68, .21, -2.151, .46, .077, .085, .018);
  const rope = material(0xc9a477);
  for (const column of [[-3.42, -2.05, .22, .73], [-3.86, -2.64, .22, 1.48]]) {
    const [x,z,bottom,cap] = column;
    cylinder(climber, rope, x,(bottom+cap)/2,z,.097,.097,cap-bottom);
    for (let y=bottom+.02; y<cap; y+=.046) {
      const coil = mesh(new T.TorusGeometry(.097,.010,5,18),ivory,climber,x,y,z);
      coil.rotation.x = Math.PI/2;
    }
  }
  box(climber, moss, -3.22, .737, -1.90, .86, .17, .78, .07);
  box(climber, moss, -3.61, 1.431, -2.49, 1.10, .22, 1.01, .10);
  box(climber, ivory, -3.61, 1.555, -2.49, .89, .078, .81, .05);
  tube(climber, ivory, [[-3.96, 1.38, -2.07], [-3.94, 1.12, -2.07], [-3.93, .99, -2.05]], .010, 9);
  bean(climber, lighterRust, -3.93, .96, -2.05, .079, .083, .079);

  const windowPerch = new T.Group();
  windowPerch.userData.place = 'window';
  world.add(windowPerch);
  labelled.push(windowPerch);
  box(windowPerch, frontWood, -2.45, 1.765, -3.55, 1.54, .13, .90, .05);
  box(windowPerch, moss, -2.45, 1.874, -3.53, 1.40, .13, .785, .055);
  box(windowPerch, ivory, -2.45, 1.90, -3.52, 1.18, .094, .685, .045);
  for (const x of [-2.94, -1.98]) {
    const bracket = box(windowPerch, frontWood, x, 1.54, -3.80, .10, .43, .088, .015);
    bracket.rotation.x = -.58;
  }

  const tray = new T.Group();
  tray.position.set(-2.46, .035, .65);
  tray.userData.place = 'bed';
  world.add(tray);
  labelled.push(tray);
  box(tray, moss, 0, .076, 0, 1.14, .14, .91, .07);
  box(tray, ivory, 0, .147, 0, .96, .087, .72, .04);
  for (const z of [-.36, .36]) box(tray, moss, 0, .163, z, 1.07, .16, .147, .055);
  for (const x of [-.47, .47]) box(tray, moss, x, .163, 0, .15, .16, .76, .055);

  const cabinet = new T.Group();
  cabinet.position.set(-4.56, 0, .45);
  cabinet.rotation.y = Math.PI/2;
  world.add(cabinet);
  box(cabinet, frontWood, 0, .47, 0, 1.95, .76, .67, .06);
  box(cabinet, lightWood, 0, .885, 0, 1.98, .075, .71, .035);
  for (let i=0; i<15; i++) box(cabinet, i%2 ? frontWood : wood, -.85+i*.121, .48, .345, .075, .61, .03, .01);
  for (const x of [-.82,.82]) for (const z of [-.22,.22]) cylinder(cabinet, wood, x, .085, z, .05,.034,.17);
  const bookColors = [0xb59063,0x9e563d,0x6d7351,0xd1b787,0x8f6346,0x9a8060];
  for (let i=0;i<3;i++) {
    const book = box(cabinet, material(bookColors[i]), .44, .955+i*.065, .01, .49, .059, .35, .01);
    book.rotation.y = i*.11;
  }
  plant(cabinet, -.5, .94, -.01, .85, pottery);
  plant(world, 3.94, .011, -2.95, 1.19, greenGlaze);
  plant(world, -4.99, 0, 2.0, .85, pottery);

  box(world, frontWood, 1.9, 2.33, -3.94, 3.33, .13, .52, .038);
  for (const x of [.60, 3.06]) box(world, wood, x, 2.17, -4.07, .13, .23, .20, .02);
  for (let i=0;i<11;i++) {
    const h = .37 + (i%4)*.081;
    const x = .55+i*.145;
    const cover = material(bookColors[i%bookColors.length]);
    box(world, cover, x, 2.40+h/2, -3.89, .129, h, .27, .012);
    box(world, ivory, x, 2.45+h*.76, -3.749, .095, .018, .007, .002);
  }
  plant(world, 3.17, 2.40, -3.95, .63, pottery);

  const lamp = new T.Group();
  lamp.position.set(2.72, 2.40, -3.89);
  world.add(lamp);
  const orange = material(0xae7545);
  const glow = new T.MeshStandardMaterial({ color:0xf6d5a0, emissive:0xe2943c, emissiveIntensity:.16, roughness:.78 });
  cylinder(lamp, orange, 0,.024,0,.13,.15,.048);
  cylinder(lamp, orange, 0,.122,0,.036,.049,.19);
  bean(lamp, glow, 0,.264,0,.23,.15,.23);
  const light = new T.PointLight(0xffab5b, .9, 2.5, 2);
  light.position.set(0,.24,.28);
  lamp.add(light);

  const food = new T.Group();
  food.position.set(...STOPS.food);
  world.add(food);
  cylinder(food, greenGlaze, 0,.075,-.31,.258,.208,.142);
  cylinder(food, dark, 0,.152,-.31,.211,.203,.017);
  const rim = mesh(new T.TorusGeometry(.234,.024,12,38),greenGlaze,food,0,.157,-.31);
  rim.rotation.x=Math.PI/2;
  const kibble = new T.Group();
  food.add(kibble);
  for (let i=0;i<16;i++) {
    const angle=i*2.399, rad=.045+Math.sqrt(i)*.033;
    bean(kibble, material(i%2?0x8f4c2d:0xad6a40), Math.cos(angle)*rad,.171+(i%3)*.012,-.31+Math.sin(angle)*rad,.032,.021,.027);
  }
  kibble.visible = false;
  const ball = new T.Group();
  world.add(ball);
  bean(ball, material(0xd19a51), 0,.115,0,.118,.118,.118);
  const band = mesh(new T.TorusGeometry(.109,.010,7,28),ivory,ball,0,.115,0);
  band.rotation.y = Math.PI/3;
  ball.position.set(2.0,.04,1.94);
  return { floor, labelled, kibble, ball };
}
