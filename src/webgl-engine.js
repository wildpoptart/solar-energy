import { BODY_FLOATS, MAX_BODIES, ROCK_COUNT } from "./scene.js";
import { MAX_ARRAYS, MAX_HW, MAX_BEAM_SEGS } from "./arrays.js";
import { MAX_DYSON_VERTS, MAX_DYSON_INDICES, DYSON_VERT_FLOATS, MAX_DYSON_BEAM_SEGS } from "./dyson.js";
import { MAX_HALO, MAX_HALO_BEAM_SEGS } from "./halo.js";
import { MAX_ZONE_FILL, MAX_ZONE_LINE } from "./zones.js";
import {
  SPHERE_VS, SPHERE_FS, RING_VS, RING_FS, ARRAY_VS, ARRAY_FS,
  DYSON_VS, DYSON_FS, HW_VS, HW_FS, LINE_VS, LINE_FS,
  STAR_VS, STAR_FS, RAY_VS, RAY_FS,
} from "./shaders-gl.js";

const BODY_TEXELS = BODY_FLOATS / 4;
const TEX_WIDTH = 256;
const ORBIT_SEGS = 160;
const FLOATS_PER_ORBIT = ORBIT_SEGS * 2 * 8;

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh) || "shader compile failed";
    gl.deleteShader(sh);
    throw new Error(info);
  }
  return sh;
}

function linkProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || "program link failed";
    gl.deleteProgram(prog);
    throw new Error(info);
  }
  return prog;
}

function texCapacity(floatCount) {
  const texels = Math.ceil(floatCount / 4);
  const h = Math.max(1, Math.ceil(texels / TEX_WIDTH));
  return { w: TEX_WIDTH, h, floats: TEX_WIDTH * h * 4 };
}

function createGlBuffer(gl, target, byteSize, data) {
  const id = gl.createBuffer();
  gl.bindBuffer(target, id);
  if (data) gl.bufferData(target, data, gl.STATIC_DRAW);
  else gl.bufferData(target, byteSize, gl.DYNAMIC_DRAW);
  return { kind: "buffer", target, id, size: byteSize };
}

function createBodyTexture(gl, floatCapacity) {
  const dims = texCapacity(floatCapacity);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const scratch = new Float32Array(dims.floats);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, dims.w, dims.h, 0, gl.RGBA, gl.FLOAT, scratch);
  return { kind: "texture", id: tex, w: dims.w, h: dims.h, capacity: dims.floats, scratch };
}

function writeTexture(gl, buf, offsetBytes, data) {
  const src = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);
  const startFloat = offsetBytes / 4;
  const total = startFloat + src.length;
  if (total > buf.capacity) {
    throw new Error(`WebGL texture upload exceeds capacity (${total} > ${buf.capacity})`);
  }
  buf.scratch.set(src, startFloat);
  const rows = Math.max(1, Math.ceil(Math.ceil(total / 4) / buf.w));
  gl.bindTexture(gl.TEXTURE_2D, buf.id);
  gl.texSubImage2D(
    gl.TEXTURE_2D, 0, 0, 0, buf.w, rows, gl.RGBA, gl.FLOAT,
    buf.scratch.subarray(0, buf.w * rows * 4),
  );
}

function expandStars(stars) {
  const n = stars.length / 4;
  const corners = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];
  const out = new Float32Array(n * 6 * 4);
  let o = 0;
  for (let i = 0; i < n; i++) {
    const sx = stars[i * 4];
    const sy = stars[i * 4 + 1];
    const sz = stars[i * 4 + 2];
    const bright = stars[i * 4 + 3];
    let fx = -sx, fy = -sy, fz = -sz;
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;
    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(fy) > 0.95) { ux = 1; uy = 0; uz = 0; }
    let rx = uy * fz - uz * fy;
    let ry = uz * fx - ux * fz;
    let rz = ux * fy - uy * fx;
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;
    ux = fy * rz - fz * ry;
    uy = fz * rx - fx * rz;
    uz = fx * ry - fy * rx;
    const size = 2 * bright;
    for (let c = 0; c < 6; c++) {
      const cx = corners[c * 2];
      const cy = corners[c * 2 + 1];
      out[o] = sx + rx * cx * size + ux * cy * size;
      out[o + 1] = sy + ry * cx * size + uy * cy * size;
      out[o + 2] = sz + rz * cx * size + uz * cy * size;
      out[o + 3] = bright;
      o += 4;
    }
  }
  return out;
}

function meshVao(gl, vb, ib, layout) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vb.id);
  for (const attr of layout) {
    gl.enableVertexAttribArray(attr.loc);
    gl.vertexAttribPointer(attr.loc, attr.size, gl.FLOAT, false, attr.stride, attr.offset);
  }
  if (ib) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib.id);
  gl.bindVertexArray(null);
  return vao;
}

function colorLineVao(gl, vb) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vb.id);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
  gl.bindVertexArray(null);
  return vao;
}

function setBodyUniforms(gl, prog, tex) {
  const locBodies = gl.getUniformLocation(prog, "uBodies");
  const locStride = gl.getUniformLocation(prog, "uBodyStride");
  const locWidth = gl.getUniformLocation(prog, "uTexWidth");
  const locBase = gl.getUniformLocation(prog, "uInstanceBase");
  if (locBodies) gl.uniform1i(locBodies, 0);
  if (locStride) gl.uniform1i(locStride, BODY_TEXELS);
  if (locWidth) gl.uniform1i(locWidth, tex.w);
  if (locBase) gl.uniform1i(locBase, 0);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex.id);
  return locBase;
}

/**
 * WebGL2 renderer. Prefer WebGPU when available; this is the compatibility path.
 */
export function createWebGlEngine(canvas, assets) {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: true,
    depth: true,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

  const {
    sphere, rock, ring, arrayDisc, arrayTadpole,
    hwBox, hwQuad, hwDisc, orbit, stars,
    helioOrbitData, beltScales, maxVisRays,
  } = assets;

  function writeBuffer(buf, offset, data) {
    if (!buf || buf.kind === "noop") return;
    if (buf.kind === "texture") {
      writeTexture(gl, buf, offset, data);
      return;
    }
    gl.bindBuffer(buf.target, buf.id);
    gl.bufferSubData(buf.target, offset, data);
  }

  const device = { queue: { writeBuffer } };

  const sphereVB = createGlBuffer(gl, gl.ARRAY_BUFFER, sphere.vertices.byteLength, sphere.vertices);
  const sphereIB = createGlBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, sphere.indices.byteLength, sphere.indices);
  const rockVB = createGlBuffer(gl, gl.ARRAY_BUFFER, rock.vertices.byteLength, rock.vertices);
  const rockIB = createGlBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, rock.indices.byteLength, rock.indices);
  const ringVB = createGlBuffer(gl, gl.ARRAY_BUFFER, ring.vertices.byteLength, ring.vertices);
  const ringIB = createGlBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, ring.indices.byteLength, ring.indices);
  const arrayDiscVB = createGlBuffer(gl, gl.ARRAY_BUFFER, arrayDisc.vertices.byteLength, arrayDisc.vertices);
  const arrayDiscIB = createGlBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, arrayDisc.indices.byteLength, arrayDisc.indices);
  const arrayTadpoleVB = createGlBuffer(gl, gl.ARRAY_BUFFER, arrayTadpole.vertices.byteLength, arrayTadpole.vertices);
  const arrayTadpoleIB = createGlBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, arrayTadpole.indices.byteLength, arrayTadpole.indices);

  const dysonMeshVB = createGlBuffer(gl, gl.ARRAY_BUFFER, MAX_DYSON_VERTS * DYSON_VERT_FLOATS * 4);
  const dysonMeshIB = createGlBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, MAX_DYSON_INDICES * 2);

  function uploadMesh(mesh) {
    const vb = createGlBuffer(gl, gl.ARRAY_BUFFER, mesh.vertices.byteLength, mesh.vertices);
    const ib = createGlBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, mesh.indices.byteLength, mesh.indices);
    return { vb, ib, indices: mesh.indices.length };
  }
  const hwBoxMesh = uploadMesh(hwBox);
  const hwQuadMesh = uploadMesh(hwQuad);
  const hwDiscMesh = uploadMesh(hwDisc);

  const orbitVB = createGlBuffer(gl, gl.ARRAY_BUFFER, orbit.byteLength, orbit);
  const orbitScaleData = new Float32Array(beltScales);
  const orbitScaleVB = createGlBuffer(gl, gl.ARRAY_BUFFER, orbitScaleData.byteLength, orbitScaleData);
  const helioOrbitVB = createGlBuffer(gl, gl.ARRAY_BUFFER, helioOrbitData.byteLength, helioOrbitData);
  const moonOrbitVB = createGlBuffer(gl, gl.ARRAY_BUFFER, FLOATS_PER_ORBIT * 4);

  const starVerts = expandStars(stars);
  const starVB = createGlBuffer(gl, gl.ARRAY_BUFFER, starVerts.byteLength, starVerts);
  const starVertCount = starVerts.length / 4;

  const cameraBuffer = createGlBuffer(gl, gl.UNIFORM_BUFFER, 96);
  const bodyBuffer = createBodyTexture(gl, MAX_BODIES * BODY_FLOATS);
  const asteroidBuffer = createBodyTexture(gl, ROCK_COUNT * BODY_FLOATS);
  const arrayBuffer = createBodyTexture(gl, MAX_ARRAYS * BODY_FLOATS);
  const haloBuffer = createBodyTexture(gl, MAX_HALO * BODY_FLOATS);
  const hwBuffer = createBodyTexture(gl, MAX_HW * BODY_FLOATS);
  // starBuffer unused on WebGL (expanded into starVB); keep a stub for API parity
  const starBuffer = { kind: "noop" };

  const rayVB = createGlBuffer(gl, gl.ARRAY_BUFFER, maxVisRays * 2 * 8 * 4);
  const beamVB = createGlBuffer(gl, gl.ARRAY_BUFFER, (MAX_BEAM_SEGS + MAX_DYSON_BEAM_SEGS + MAX_HALO_BEAM_SEGS) * 2 * 8 * 4);
  const zoneFillVB = createGlBuffer(gl, gl.ARRAY_BUFFER, MAX_ZONE_FILL * 8 * 4);
  const zoneLineVB = createGlBuffer(gl, gl.ARRAY_BUFFER, MAX_ZONE_LINE * 8 * 4);

  const meshLayout = [
    { loc: 0, size: 3, stride: 24, offset: 0 },
    { loc: 1, size: 3, stride: 24, offset: 12 },
  ];
  const dysonLayout = [
    { loc: 0, size: 3, stride: 36, offset: 0 },
    { loc: 1, size: 3, stride: 36, offset: 12 },
    { loc: 2, size: 2, stride: 36, offset: 24 },
    { loc: 3, size: 1, stride: 36, offset: 32 },
  ];

  const sphereVAO = meshVao(gl, sphereVB, sphereIB, meshLayout);
  const rockVAO = meshVao(gl, rockVB, rockIB, meshLayout);
  const ringVAO = meshVao(gl, ringVB, ringIB, meshLayout);
  const arrayDiscVAO = meshVao(gl, arrayDiscVB, arrayDiscIB, meshLayout);
  const arrayTadVAO = meshVao(gl, arrayTadpoleVB, arrayTadpoleIB, meshLayout);
  const dysonVAO = meshVao(gl, dysonMeshVB, dysonMeshIB, dysonLayout);
  const hwBoxVAO = meshVao(gl, hwBoxMesh.vb, hwBoxMesh.ib, meshLayout);
  const hwQuadVAO = meshVao(gl, hwQuadMesh.vb, hwQuadMesh.ib, meshLayout);
  const hwDiscVAO = meshVao(gl, hwDiscMesh.vb, hwDiscMesh.ib, meshLayout);

  const orbitVAO = gl.createVertexArray();
  gl.bindVertexArray(orbitVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, orbitVB.id);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, orbitScaleVB.id);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 4, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);

  const helioOrbitVAO = colorLineVao(gl, helioOrbitVB);
  const moonOrbitVAO = colorLineVao(gl, moonOrbitVB);
  const rayVAO = colorLineVao(gl, rayVB);
  const beamVAO = colorLineVao(gl, beamVB);
  const zoneFillVAO = colorLineVao(gl, zoneFillVB);
  const zoneLineVAO = colorLineVao(gl, zoneLineVB);

  const starVAO = gl.createVertexArray();
  gl.bindVertexArray(starVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, starVB.id);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
  gl.bindVertexArray(null);

  const progSphere = linkProgram(gl, SPHERE_VS, SPHERE_FS);
  const progRing = linkProgram(gl, RING_VS, RING_FS);
  const progArray = linkProgram(gl, ARRAY_VS, ARRAY_FS);
  const progDyson = linkProgram(gl, DYSON_VS, DYSON_FS);
  const progHw = linkProgram(gl, HW_VS, HW_FS);
  const progLine = linkProgram(gl, LINE_VS, LINE_FS);
  const progStar = linkProgram(gl, STAR_VS, STAR_FS);
  const progRay = linkProgram(gl, RAY_VS, RAY_FS);

  for (const p of [progSphere, progRing, progArray, progDyson, progHw, progLine, progStar, progRay]) {
    const idx = gl.getUniformBlockIndex(p, "Camera");
    if (idx !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, idx, 0);
  }

  const arrayBaseLoc = gl.getUniformLocation(progArray, "uInstanceBase");
  const hwBaseLoc = gl.getUniformLocation(progHw, "uInstanceBase");

  let pixelW = 0;
  let pixelH = 0;

  function resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (w === pixelW && h === pixelH) return;
    pixelW = w;
    pixelH = h;
    canvas.width = w;
    canvas.height = h;
    gl.viewport(0, 0, w, h);
  }

  function blendAlpha() {
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  function blendAdd() {
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);
  }
  function blendOff() {
    gl.disable(gl.BLEND);
  }

  function render(s) {
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, cameraBuffer.id);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.clearColor(0.01, 0.012, 0.02, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE);

    if (s.showStars) {
      blendOff();
      gl.depthMask(false);
      gl.useProgram(progStar);
      gl.bindVertexArray(starVAO);
      gl.drawArrays(gl.TRIANGLES, 0, starVertCount);
      gl.depthMask(true);
    }

    if (s.showRays && s.rayCount > 0) {
      blendAdd();
      gl.depthMask(false);
      gl.useProgram(progRay);
      gl.bindVertexArray(rayVAO);
      gl.drawArrays(gl.LINES, 0, s.rayCount * 2);
    }

    if (s.showBelts) {
      blendAlpha();
      gl.depthMask(false);
      gl.useProgram(progLine);
      gl.bindVertexArray(orbitVAO);
      gl.drawArraysInstanced(gl.LINE_STRIP, 0, orbit.length / 3, beltScales.length);
    }

    blendAlpha();
    gl.depthMask(false);
    gl.useProgram(progRay);
    gl.bindVertexArray(helioOrbitVAO);
    gl.drawArrays(gl.LINES, 0, s.helioOrbitVerts);
    gl.bindVertexArray(moonOrbitVAO);
    gl.drawArrays(gl.LINES, 0, s.moonOrbitVerts);

    blendOff();
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(progSphere);
    setBodyUniforms(gl, progSphere, bodyBuffer);
    gl.bindVertexArray(sphereVAO);
    gl.drawElementsInstanced(gl.TRIANGLES, sphere.indices.length, gl.UNSIGNED_SHORT, 0, s.bodyCount);

    if (s.showBelts) {
      setBodyUniforms(gl, progSphere, asteroidBuffer);
      gl.bindVertexArray(rockVAO);
      gl.drawElementsInstanced(gl.TRIANGLES, rock.indices.length, gl.UNSIGNED_SHORT, 0, s.rockCount);
    }

    gl.disable(gl.CULL_FACE);
    blendAlpha();
    gl.depthMask(false);
    gl.useProgram(progRing);
    setBodyUniforms(gl, progRing, bodyBuffer);
    gl.bindVertexArray(ringVAO);
    gl.drawElements(gl.TRIANGLES, ring.indices.length, gl.UNSIGNED_SHORT, 0);
    gl.depthMask(true);

    gl.depthFunc(gl.ALWAYS);
    if (s.zoneFillCount > 0) {
      blendAlpha();
      gl.depthMask(false);
      gl.useProgram(progRay);
      gl.bindVertexArray(zoneFillVAO);
      gl.drawArrays(gl.TRIANGLES, 0, s.zoneFillCount);
    }
    if (s.zoneLineCount > 0) {
      blendAlpha();
      gl.depthMask(false);
      gl.useProgram(progRay);
      gl.bindVertexArray(zoneLineVAO);
      gl.drawArrays(gl.LINES, 0, s.zoneLineCount);
    }
    gl.depthFunc(gl.LESS);

    if (s.arrayDiscCount + s.arrayTadCount > 0) {
      blendAlpha();
      gl.depthMask(true);
      gl.useProgram(progArray);
      const baseLoc = setBodyUniforms(gl, progArray, arrayBuffer);
      if (s.arrayDiscCount > 0) {
        if (baseLoc) gl.uniform1i(baseLoc, 0);
        gl.bindVertexArray(arrayDiscVAO);
        gl.drawElementsInstanced(gl.TRIANGLES, arrayDisc.indices.length, gl.UNSIGNED_SHORT, 0, s.arrayDiscCount);
      }
      if (s.arrayTadCount > 0) {
        if (arrayBaseLoc) gl.uniform1i(arrayBaseLoc, s.arrayDiscCount);
        gl.bindVertexArray(arrayTadVAO);
        gl.drawElementsInstanced(gl.TRIANGLES, arrayTadpole.indices.length, gl.UNSIGNED_SHORT, 0, s.arrayTadCount);
        if (arrayBaseLoc) gl.uniform1i(arrayBaseLoc, 0);
      }
    }

    if (s.dysonIndexCount > 0) {
      blendAlpha();
      gl.depthMask(true);
      gl.useProgram(progDyson);
      gl.bindVertexArray(dysonVAO);
      gl.drawElements(gl.TRIANGLES, s.dysonIndexCount, gl.UNSIGNED_SHORT, 0);
    }

    if (s.haloCount > 0) {
      blendAlpha();
      gl.depthMask(true);
      gl.useProgram(progArray);
      setBodyUniforms(gl, progArray, haloBuffer);
      gl.bindVertexArray(hwQuadVAO);
      gl.drawElementsInstanced(gl.TRIANGLES, hwQuadMesh.indices, gl.UNSIGNED_SHORT, 0, s.haloCount);
    }

    if (s.hwBoxCount + s.hwMirrorCount + s.hwPadCount > 0) {
      blendOff();
      gl.depthMask(true);
      gl.useProgram(progHw);
      setBodyUniforms(gl, progHw, hwBuffer);
      if (s.hwBoxCount > 0) {
        if (hwBaseLoc) gl.uniform1i(hwBaseLoc, 0);
        gl.bindVertexArray(hwBoxVAO);
        gl.drawElementsInstanced(gl.TRIANGLES, hwBoxMesh.indices, gl.UNSIGNED_SHORT, 0, s.hwBoxCount);
      }
      if (s.hwMirrorCount > 0) {
        if (hwBaseLoc) gl.uniform1i(hwBaseLoc, s.hwBoxCount);
        gl.bindVertexArray(hwDiscVAO);
        gl.drawElementsInstanced(gl.TRIANGLES, hwDiscMesh.indices, gl.UNSIGNED_SHORT, 0, s.hwMirrorCount);
      }
      if (s.hwPadCount > 0) {
        if (hwBaseLoc) gl.uniform1i(hwBaseLoc, s.hwBoxCount + s.hwMirrorCount);
        gl.bindVertexArray(hwQuadVAO);
        gl.drawElementsInstanced(gl.TRIANGLES, hwQuadMesh.indices, gl.UNSIGNED_SHORT, 0, s.hwPadCount);
      }
      if (hwBaseLoc) gl.uniform1i(hwBaseLoc, 0);
    }

    if (s.beamCount > 0) {
      blendAdd();
      gl.depthMask(false);
      gl.useProgram(progRay);
      gl.bindVertexArray(beamVAO);
      gl.drawArrays(gl.LINES, 0, s.beamCount * 2);
    }

    gl.bindVertexArray(null);
    blendOff();
    gl.depthMask(true);
  }

  return {
    api: "webgl",
    device,
    sphereVB,
    sphereIB,
    rockVB,
    rockIB,
    ringVB,
    ringIB,
    arrayDiscVB,
    arrayDiscIB,
    arrayTadpoleVB,
    arrayTadpoleIB,
    dysonMeshVB,
    dysonMeshIB,
    hwBoxMesh,
    hwQuadMesh,
    hwDiscMesh,
    orbitVB,
    orbitScaleVB,
    orbitScaleData,
    helioOrbitVB,
    moonOrbitVB,
    starBuffer,
    cameraBuffer,
    bodyBuffer,
    asteroidBuffer,
    arrayBuffer,
    haloBuffer,
    hwBuffer,
    rayVB,
    beamVB,
    zoneFillVB,
    zoneLineVB,
    get pixelW() { return pixelW; },
    get pixelH() { return pixelH; },
    resize,
    render,
  };
}
