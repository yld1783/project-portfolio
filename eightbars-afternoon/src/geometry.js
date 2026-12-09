import * as T from '../vendor/three.module.js';

const sphere = new T.SphereGeometry(1, 32, 20);
const boxes = new Map();

export function material(color, extra = {}) {
  return new T.MeshStandardMaterial({ color, roughness: .85, ...extra });
}

export function mesh(geometry, surface, parent, x = 0, y = 0, z = 0) {
  const object = new T.Mesh(geometry, surface);
  object.position.set(x, y, z);
  object.castShadow = true;
  object.receiveShadow = true;
  parent.add(object);
  return object;
}

export function bean(parent, surface, x, y, z, width, height, depth) {
  const object = mesh(sphere, surface, parent, x, y, z);
  object.scale.set(width, height, depth);
  return object;
}

export function box(parent, surface, x, y, z, width, height, depth, radius = .04) {
  const key = [width, height, depth, radius].join('/');
  if (!boxes.has(key)) {
    let geometry;
    if (!radius) {
      geometry = new T.BoxGeometry(width, height, depth);
    } else {
      const r = Math.min(radius, width * .24, height * .24, depth * .24);
      const shape = new T.Shape();
      const a = width / 2 - r, b = height / 2 - r;
      shape.moveTo(-a, -b);
      shape.lineTo(a, -b);
      shape.lineTo(a, b);
      shape.lineTo(-a, b);
      shape.closePath();
      geometry = new T.ExtrudeGeometry(shape, {
        depth: depth - r * 2, steps: 1, bevelEnabled: true,
        bevelSize: r, bevelThickness: r, bevelSegments: 4,
      });
      geometry.translate(0, 0, r - depth / 2);
    }
    boxes.set(key, geometry);
  }
  return mesh(boxes.get(key), surface, parent, x, y, z);
}

export function cylinder(parent, surface, x, y, z, top, bottom, height, segments = 28) {
  return mesh(new T.CylinderGeometry(top, bottom, height, segments), surface, parent, x, y, z);
}

export function tube(parent, surface, points, thickness, steps = 34) {
  const curve = new T.CatmullRomCurve3(points.map(point => new T.Vector3(...point)));
  return mesh(new T.TubeGeometry(curve, steps, thickness, 8, false), surface, parent);
}

export function paintedTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  let seed = 6239;
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  paint(context, width, height, random);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function fabric(color) {
  const texture = paintedTexture(128, 128, (ctx, w, h, random) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        ctx.fillStyle = random() > .5 ? 'rgba(255,242,222,.16)' : 'rgba(35,23,13,.13)';
        ctx.fillRect(x, y, 1, 2);
      }
    }
  });
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.repeat.set(2, 2);
  return material(0xffffff, { map: texture, roughness: .97 });
}
