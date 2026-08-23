export function createSphere(latBands, lonBands) {
  const positions = [];
  const indices = [];
  for (let lat = 0; lat <= latBands; lat++) {
    const theta = (lat * Math.PI) / latBands;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let lon = 0; lon <= lonBands; lon++) {
      const phi = (lon * 2 * Math.PI) / lonBands;
      const x = sinT * Math.sin(phi);
      const y = cosT;
      const z = sinT * Math.cos(phi);
      positions.push(x, y, z, x, y, z);
    }
  }
  for (let lat = 0; lat < latBands; lat++) {
    for (let lon = 0; lon < lonBands; lon++) {
      const a = lat * (lonBands + 1) + lon;
      const b = a + lonBands + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return {
    vertices: new Float32Array(positions),
    indices: new Uint16Array(indices),
  };
}

export function createRing(inner, outer, segments) {
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    positions.push(c * inner, 0, s * inner, 0, 1, 0);
    positions.push(c * outer, 0, s * outer, 0, 1, 0);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  return {
    vertices: new Float32Array(positions),
    indices: new Uint16Array(indices),
  };
}

export function createCircle(segments) {
  const verts = new Float32Array((segments + 1) * 3);
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    verts[i * 3] = Math.cos(a);
    verts[i * 3 + 1] = 0;
    verts[i * 3 + 2] = Math.sin(a);
  }
  return verts;
}

export function createStars(count) {
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    let x = Math.random() * 2 - 1;
    let y = Math.random() * 2 - 1;
    let z = Math.random() * 2 - 1;
    const len = Math.hypot(x, y, z) || 1;
    const r = 220 + Math.random() * 50;
    data[i * 4] = (x / len) * r;
    data[i * 4 + 1] = (y / len) * r;
    data[i * 4 + 2] = (z / len) * r;
    data[i * 4 + 3] = 0.35 + Math.random() * 0.65;
  }
  return data;
}
