import { BODY_FLOATS, MAX_BODIES, ROCK_COUNT } from "./scene.js";
import { MAX_ARRAYS, MAX_HW, MAX_BEAM_SEGS } from "./arrays.js";
import { MAX_DYSON_VERTS, MAX_DYSON_INDICES, MAX_DYSON_BEAM_SEGS } from "./dyson.js";
import { MAX_HALO, MAX_HALO_BEAM_SEGS } from "./halo.js";
import { MAX_ZONE_FILL, MAX_ZONE_LINE } from "./zones.js";
import {
  SPHERE_SHADER, RING_SHADER, ARRAY_SHADER, DYSON_SHADER, HW_SHADER,
  LINE_SHADER, STAR_SHADER, RAY_SHADER,
} from "./shaders.js";

/**
 * Prefer this engine when navigator.gpu is available.
 * @returns {Promise<object|null>}
 */
export async function createWebGpuEngine(canvas, assets, onDeviceLost) {
  if (!navigator.gpu) return null;

  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) return null;

  const device = await adapter.requestDevice();
  const context = canvas.getContext("webgpu");
  if (!context) return null;

  const format = navigator.gpu.getPreferredCanvasFormat();
  const sampleCount = 4;

  if (onDeviceLost) {
    device.lost.then(onDeviceLost);
  }

  const {
    sphere, rock, ring, arrayDisc, arrayTadpole,
    hwBox, hwQuad, hwDisc, orbit, stars,
    helioOrbitData, beltScales, maxVisRays,
  } = assets;

  function createBuf(size, usage, data) {
    const buf = device.createBuffer({ size, usage });
    if (data) device.queue.writeBuffer(buf, 0, data);
    return buf;
  }

  const sphereVB = createBuf(sphere.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, sphere.vertices);
  const sphereIB = createBuf(sphere.indices.byteLength, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, sphere.indices);
  const rockVB = createBuf(rock.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, rock.vertices);
  const rockIB = createBuf(rock.indices.byteLength, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, rock.indices);
  const ringVB = createBuf(ring.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, ring.vertices);
  const ringIB = createBuf(ring.indices.byteLength, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, ring.indices);
  const arrayDiscVB = createBuf(arrayDisc.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, arrayDisc.vertices);
  const arrayDiscIB = createBuf(arrayDisc.indices.byteLength, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, arrayDisc.indices);
  const arrayTadpoleVB = createBuf(arrayTadpole.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, arrayTadpole.vertices);
  const arrayTadpoleIB = createBuf(arrayTadpole.indices.byteLength, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, arrayTadpole.indices);

  const dysonMeshVB = createBuf(MAX_DYSON_VERTS * 9 * 4, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);
  const dysonMeshIB = createBuf(MAX_DYSON_INDICES * 2, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST);

  function uploadMesh(mesh) {
    return {
      vb: createBuf(mesh.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, mesh.vertices),
      ib: createBuf(mesh.indices.byteLength, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, mesh.indices),
      indices: mesh.indices.length,
    };
  }
  const hwBoxMesh = uploadMesh(hwBox);
  const hwQuadMesh = uploadMesh(hwQuad);
  const hwDiscMesh = uploadMesh(hwDisc);

  const orbitVB = createBuf(orbit.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, orbit);
  const orbitScaleData = new Float32Array(beltScales);
  const orbitScaleVB = createBuf(orbitScaleData.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, orbitScaleData);
  const helioOrbitVB = createBuf(helioOrbitData.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, helioOrbitData);
  const moonOrbitVB = createBuf(160 * 2 * 8 * 4, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);

  const starBuffer = createBuf(stars.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, stars);
  const cameraBuffer = createBuf(96, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  const bodyBuffer = createBuf(MAX_BODIES * BODY_FLOATS * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const asteroidBuffer = createBuf(ROCK_COUNT * BODY_FLOATS * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const arrayBuffer = createBuf(MAX_ARRAYS * BODY_FLOATS * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const haloBuffer = createBuf(MAX_HALO * BODY_FLOATS * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const hwBuffer = createBuf(MAX_HW * BODY_FLOATS * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const rayVB = createBuf(maxVisRays * 2 * 8 * 4, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);
  const beamVB = createBuf((MAX_BEAM_SEGS + MAX_DYSON_BEAM_SEGS + MAX_HALO_BEAM_SEGS) * 2 * 8 * 4, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);
  const zoneFillVB = createBuf(MAX_ZONE_FILL * 8 * 4, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);
  const zoneLineVB = createBuf(MAX_ZONE_LINE * 8 * 4, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);

  const meshLayout = {
    arrayStride: 24,
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x3" },
      { shaderLocation: 1, offset: 12, format: "float32x3" },
    ],
  };
  const dysonMeshLayout = {
    arrayStride: 36,
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x3" },
      { shaderLocation: 1, offset: 12, format: "float32x3" },
      { shaderLocation: 2, offset: 24, format: "float32x2" },
      { shaderLocation: 3, offset: 32, format: "float32" },
    ],
  };

  const bindGroupLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
    ],
  });
  const cameraOnlyLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
    ],
  });

  const bodyBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: bodyBuffer } },
    ],
  });
  const asteroidBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: asteroidBuffer } },
    ],
  });
  const arrayBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: arrayBuffer } },
    ],
  });
  const haloBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: haloBuffer } },
    ],
  });
  const hwBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: hwBuffer } },
    ],
  });
  const starBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: starBuffer } },
    ],
  });
  const lineBindGroup = device.createBindGroup({
    layout: cameraOnlyLayout,
    entries: [{ binding: 0, resource: { buffer: cameraBuffer } }],
  });

  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });
  const linePipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [cameraOnlyLayout] });

  const alphaBlend = {
    color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  };
  const addBlend = {
    color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
  };

  const spherePipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: { module: device.createShaderModule({ code: SPHERE_SHADER }), entryPoint: "vs", buffers: [meshLayout] },
    fragment: { module: device.createShaderModule({ code: SPHERE_SHADER }), entryPoint: "fs", targets: [{ format }] },
    primitive: { topology: "triangle-list", cullMode: "back" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const ringPipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: { module: device.createShaderModule({ code: RING_SHADER }), entryPoint: "vs", buffers: [meshLayout] },
    fragment: { module: device.createShaderModule({ code: RING_SHADER }), entryPoint: "fs", targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const arrayPipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: { module: device.createShaderModule({ code: ARRAY_SHADER }), entryPoint: "vs", buffers: [meshLayout] },
    fragment: { module: device.createShaderModule({ code: ARRAY_SHADER }), entryPoint: "fs", targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const dysonPipeline = device.createRenderPipeline({
    layout: linePipelineLayout,
    vertex: { module: device.createShaderModule({ code: DYSON_SHADER }), entryPoint: "vs", buffers: [dysonMeshLayout] },
    fragment: { module: device.createShaderModule({ code: DYSON_SHADER }), entryPoint: "fs", targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const hwPipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: { module: device.createShaderModule({ code: HW_SHADER }), entryPoint: "vs", buffers: [meshLayout] },
    fragment: { module: device.createShaderModule({ code: HW_SHADER }), entryPoint: "fs", targets: [{ format }] },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const linePipeline = device.createRenderPipeline({
    layout: linePipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: LINE_SHADER }),
      entryPoint: "vs",
      buffers: [
        { arrayStride: 12, stepMode: "vertex", attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }] },
        { arrayStride: 4, stepMode: "instance", attributes: [{ shaderLocation: 1, offset: 0, format: "float32" }] },
      ],
    },
    fragment: { module: device.createShaderModule({ code: LINE_SHADER }), entryPoint: "fs", targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: "line-strip" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const starPipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: { module: device.createShaderModule({ code: STAR_SHADER }), entryPoint: "vs" },
    fragment: { module: device.createShaderModule({ code: STAR_SHADER }), entryPoint: "fs", targets: [{ format }] },
    primitive: { topology: "triangle-list" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const colorLineBuffers = [{
    arrayStride: 32,
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x3" },
      { shaderLocation: 1, offset: 16, format: "float32x4" },
    ],
  }];

  const rayPipeline = device.createRenderPipeline({
    layout: linePipelineLayout,
    vertex: { module: device.createShaderModule({ code: RAY_SHADER }), entryPoint: "vs", buffers: colorLineBuffers },
    fragment: { module: device.createShaderModule({ code: RAY_SHADER }), entryPoint: "fs", targets: [{ format, blend: addBlend }] },
    primitive: { topology: "line-list" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const overlayDepth = { format: "depth24plus", depthWriteEnabled: false, depthCompare: "always" };
  const zonePipeline = device.createRenderPipeline({
    layout: linePipelineLayout,
    vertex: { module: device.createShaderModule({ code: RAY_SHADER }), entryPoint: "vs", buffers: colorLineBuffers },
    fragment: { module: device.createShaderModule({ code: RAY_SHADER }), entryPoint: "fs", targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: overlayDepth,
    multisample: { count: sampleCount },
  });

  const overlayLinePipeline = device.createRenderPipeline({
    layout: linePipelineLayout,
    vertex: { module: device.createShaderModule({ code: RAY_SHADER }), entryPoint: "vs", buffers: colorLineBuffers },
    fragment: { module: device.createShaderModule({ code: RAY_SHADER }), entryPoint: "fs", targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: "line-list" },
    depthStencil: overlayDepth,
    multisample: { count: sampleCount },
  });

  let colorTarget;
  let depthTarget;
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
    context.configure({ device, format, alphaMode: "opaque" });
    colorTarget?.destroy();
    depthTarget?.destroy();
    colorTarget = device.createTexture({
      size: [w, h],
      sampleCount,
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    depthTarget = device.createTexture({
      size: [w, h],
      sampleCount,
      format: "depth24plus",
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
  }

  function render(s) {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: colorTarget.createView(),
        resolveTarget: context.getCurrentTexture().createView(),
        clearValue: { r: 0.01, g: 0.012, b: 0.02, a: 1 },
        loadOp: "clear",
        storeOp: "discard",
      }],
      depthStencilAttachment: {
        view: depthTarget.createView(),
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "discard",
      },
    });

    if (s.showStars) {
      pass.setPipeline(starPipeline);
      pass.setBindGroup(0, starBindGroup);
      pass.draw(1800 * 6);
    }

    if (s.showRays && s.rayCount > 0) {
      pass.setPipeline(rayPipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, rayVB);
      pass.draw(s.rayCount * 2);
    }

    if (s.showBelts) {
      pass.setPipeline(linePipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, orbitVB);
      pass.setVertexBuffer(1, orbitScaleVB);
      pass.draw(orbit.length / 3, beltScales.length);
    }

    pass.setPipeline(rayPipeline);
    pass.setBindGroup(0, lineBindGroup);
    pass.setVertexBuffer(0, helioOrbitVB);
    pass.draw(s.helioOrbitVerts);
    pass.setVertexBuffer(0, moonOrbitVB);
    pass.draw(s.moonOrbitVerts);

    pass.setPipeline(spherePipeline);
    pass.setBindGroup(0, bodyBindGroup);
    pass.setVertexBuffer(0, sphereVB);
    pass.setIndexBuffer(sphereIB, "uint16");
    pass.drawIndexed(sphere.indices.length, s.bodyCount);

    if (s.showBelts) {
      pass.setPipeline(spherePipeline);
      pass.setBindGroup(0, asteroidBindGroup);
      pass.setVertexBuffer(0, rockVB);
      pass.setIndexBuffer(rockIB, "uint16");
      pass.drawIndexed(rock.indices.length, s.rockCount);
    }

    pass.setPipeline(ringPipeline);
    pass.setBindGroup(0, bodyBindGroup);
    pass.setVertexBuffer(0, ringVB);
    pass.setIndexBuffer(ringIB, "uint16");
    pass.drawIndexed(ring.indices.length);

    if (s.zoneFillCount > 0) {
      pass.setPipeline(zonePipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, zoneFillVB);
      pass.draw(s.zoneFillCount);
    }
    if (s.zoneLineCount > 0) {
      pass.setPipeline(overlayLinePipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, zoneLineVB);
      pass.draw(s.zoneLineCount);
    }

    if (s.arrayDiscCount + s.arrayTadCount > 0) {
      pass.setPipeline(arrayPipeline);
      pass.setBindGroup(0, arrayBindGroup);
      if (s.arrayDiscCount > 0) {
        pass.setVertexBuffer(0, arrayDiscVB);
        pass.setIndexBuffer(arrayDiscIB, "uint16");
        pass.drawIndexed(arrayDisc.indices.length, s.arrayDiscCount, 0, 0, 0);
      }
      if (s.arrayTadCount > 0) {
        pass.setVertexBuffer(0, arrayTadpoleVB);
        pass.setIndexBuffer(arrayTadpoleIB, "uint16");
        pass.drawIndexed(arrayTadpole.indices.length, s.arrayTadCount, 0, 0, s.arrayDiscCount);
      }
    }

    if (s.dysonIndexCount > 0) {
      pass.setPipeline(dysonPipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, dysonMeshVB);
      pass.setIndexBuffer(dysonMeshIB, "uint16");
      pass.drawIndexed(s.dysonIndexCount);
    }

    if (s.haloCount > 0) {
      pass.setPipeline(arrayPipeline);
      pass.setBindGroup(0, haloBindGroup);
      pass.setVertexBuffer(0, hwQuadMesh.vb);
      pass.setIndexBuffer(hwQuadMesh.ib, "uint16");
      pass.drawIndexed(hwQuadMesh.indices, s.haloCount, 0, 0, 0);
    }

    if (s.hwBoxCount + s.hwMirrorCount + s.hwPadCount > 0) {
      pass.setPipeline(hwPipeline);
      pass.setBindGroup(0, hwBindGroup);
      if (s.hwBoxCount > 0) {
        pass.setVertexBuffer(0, hwBoxMesh.vb);
        pass.setIndexBuffer(hwBoxMesh.ib, "uint16");
        pass.drawIndexed(hwBoxMesh.indices, s.hwBoxCount, 0, 0, 0);
      }
      if (s.hwMirrorCount > 0) {
        pass.setVertexBuffer(0, hwDiscMesh.vb);
        pass.setIndexBuffer(hwDiscMesh.ib, "uint16");
        pass.drawIndexed(hwDiscMesh.indices, s.hwMirrorCount, 0, 0, s.hwBoxCount);
      }
      if (s.hwPadCount > 0) {
        pass.setVertexBuffer(0, hwQuadMesh.vb);
        pass.setIndexBuffer(hwQuadMesh.ib, "uint16");
        pass.drawIndexed(hwQuadMesh.indices, s.hwPadCount, 0, 0, s.hwBoxCount + s.hwMirrorCount);
      }
    }

    if (s.beamCount > 0) {
      pass.setPipeline(rayPipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, beamVB);
      pass.draw(s.beamCount * 2);
    }

    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  return {
    api: "webgpu",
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
