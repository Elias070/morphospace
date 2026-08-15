"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type EngineName = "cyclic" | "physarum" | "particle";
type EngineParams = Record<string, number>;

type Specimen = {
  id: string;
  engine: EngineName;
  seed: number;
  palette: number;
  params: EngineParams;
  thumbnail: string;
  savedAt: number;
};

type ParamDefinition = {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
};

const ENGINE_META: Record<
  EngineName,
  { index: string; label: string; short: string; description: string; population: string }
> = {
  cyclic: {
    index: "01",
    label: "Cyclic CA",
    short: "CYCLIC",
    description: "Successor states chase one another through a toroidal lattice.",
    population: "86,400 cells",
  },
  physarum: {
    index: "02",
    label: "Physarum",
    short: "PHYSARUM",
    description: "GPU agents sense, follow and reinforce a diffusing trail field.",
    population: "1,024 agents",
  },
  particle: {
    index: "03",
    label: "Particle Life",
    short: "PARTICLE LIFE",
    description: "Six species form alliances through asymmetric attraction rules.",
    population: "1,024 particles",
  },
};

const PARAM_DEFS: Record<EngineName, ParamDefinition[]> = {
  cyclic: [
    { key: "states", label: "State count", min: 3, max: 12, step: 1, format: (v) => `${v.toFixed(0)}` },
    { key: "threshold", label: "Activation", min: 1, max: 7, step: 1, format: (v) => `${v.toFixed(0)} neighbors` },
    { key: "radius", label: "Neighborhood", min: 1, max: 2, step: 1, format: (v) => `radius ${v.toFixed(0)}` },
    { key: "speed", label: "Time scale", min: 1, max: 6, step: 1, format: (v) => `${v.toFixed(0)}×` },
  ],
  physarum: [
    { key: "sensorAngle", label: "Sensor angle", min: 0.2, max: 1.45, step: 0.01, format: (v) => `${Math.round((v * 180) / Math.PI)}°` },
    { key: "turnRate", label: "Turn rate", min: 0.1, max: 1.3, step: 0.01, format: (v) => v.toFixed(2) },
    { key: "sensorDistance", label: "Sensor reach", min: 0.008, max: 0.08, step: 0.001, format: (v) => v.toFixed(3) },
    { key: "decay", label: "Trail decay", min: 0.004, max: 0.08, step: 0.001, format: (v) => v.toFixed(3) },
  ],
  particle: [
    { key: "interaction", label: "Attraction", min: 0.25, max: 2.5, step: 0.01, format: (v) => v.toFixed(2) },
    { key: "radius", label: "Interaction radius", min: 0.04, max: 0.24, step: 0.002, format: (v) => v.toFixed(3) },
    { key: "damping", label: "Damping", min: 0.84, max: 0.995, step: 0.001, format: (v) => v.toFixed(3) },
    { key: "chaos", label: "Rule asymmetry", min: 0.2, max: 2.2, step: 0.01, format: (v) => v.toFixed(2) },
  ],
};

const INITIAL_PARAMS: Record<EngineName, EngineParams> = {
  cyclic: { states: 7, threshold: 2, radius: 1, speed: 3 },
  physarum: { sensorAngle: 0.68, turnRate: 0.54, sensorDistance: 0.035, decay: 0.024 },
  particle: { interaction: 1.12, radius: 0.12, damping: 0.964, chaos: 1.0 },
};

const PALETTE_NAMES = ["Acid flora", "Signal fire", "Polar bloom", "Ultraviolet"];
const SIM_WIDTH = 360;
const SIM_HEIGHT = 240;
const AGENT_SIDE = 32;
const AGENT_COUNT = AGENT_SIDE * AGENT_SIDE;

function mulberry32(seed: number) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSeed() {
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

function seedLabel(seed: number) {
  return seed.toString(16).toUpperCase().padStart(8, "0");
}

const QUAD_VERTEX = `#version 300 es
layout(location = 0) in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const CA_UPDATE = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_state;
uniform vec2 u_resolution;
uniform float u_states;
uniform float u_threshold;
uniform float u_radius;
uniform vec2 u_pointer;
uniform float u_pointerDown;
uniform float u_time;
out vec4 outColor;

float readState(vec2 offset) {
  vec2 uv = fract(v_uv + offset / u_resolution);
  return floor(texture(u_state, uv).r * (u_states - 1.0) + 0.5);
}

void main() {
  float current = readState(vec2(0.0));
  float target = mod(current + 1.0, u_states);
  float count = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      if (x == 0 && y == 0) continue;
      if (abs(float(x)) > u_radius || abs(float(y)) > u_radius) continue;
      float neighbor = readState(vec2(float(x), float(y)));
      count += 1.0 - step(0.25, abs(neighbor - target));
    }
  }
  float nextState = count >= u_threshold ? target : current;
  float brush = 1.0 - smoothstep(0.0, 0.055, distance(v_uv, u_pointer));
  if (u_pointerDown > 0.5 && brush > 0.01) {
    float ripple = sin(distance(v_uv, u_pointer) * 270.0 - u_time * 0.018);
    nextState = mod(floor((ripple * 0.5 + 0.5) * u_states), u_states);
  }
  outColor = vec4(nextState / max(1.0, u_states - 1.0), 0.0, 0.0, 1.0);
}`;

const FIELD_RENDER = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_field;
uniform float u_mode;
uniform float u_states;
uniform float u_palette;
uniform float u_time;
out vec4 outColor;

vec3 palette(float t, float variant) {
  vec3 a;
  vec3 b;
  vec3 c;
  vec3 d;
  if (variant < 0.5) {
    a = vec3(0.04, 0.055, 0.04); b = vec3(0.22, 0.46, 0.25); c = vec3(1.0, 0.72, 0.44); d = vec3(0.05, 0.18, 0.62);
  } else if (variant < 1.5) {
    a = vec3(0.06, 0.035, 0.025); b = vec3(0.50, 0.25, 0.14); c = vec3(0.90, 0.74, 0.50); d = vec3(0.10, 0.25, 0.54);
  } else if (variant < 2.5) {
    a = vec3(0.025, 0.045, 0.065); b = vec3(0.20, 0.40, 0.48); c = vec3(0.78, 0.95, 1.0); d = vec3(0.42, 0.18, 0.12);
  } else {
    a = vec3(0.045, 0.025, 0.065); b = vec3(0.44, 0.24, 0.46); c = vec3(0.72, 0.96, 0.68); d = vec3(0.62, 0.18, 0.05);
  }
  return a + b * cos(6.28318 * (c * t + d));
}

void main() {
  vec4 sampleValue = texture(u_field, v_uv);
  float value = u_mode < 0.5 ? sampleValue.r : max(sampleValue.r, max(sampleValue.g, sampleValue.b));
  float mapped = u_mode < 0.5 ? value : pow(clamp(value * 1.6, 0.0, 1.0), 0.7);
  vec3 color = palette(mapped + (u_mode > 0.5 ? 0.08 * sampleValue.g : 0.0), u_palette);
  color *= 0.35 + mapped * 1.15;
  float vignette = smoothstep(0.82, 0.28, distance(v_uv, vec2(0.5)));
  outColor = vec4(color * (0.66 + 0.34 * vignette), 1.0);
}`;

const PHYS_AGENT_UPDATE = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_agents;
uniform sampler2D u_trail;
uniform float u_sensorAngle;
uniform float u_turnRate;
uniform float u_sensorDistance;
uniform float u_time;
uniform vec2 u_pointer;
uniform float u_pointerDown;
out vec4 outColor;

float hash(float n) { return fract(sin(n * 91.17 + u_time * 0.013) * 43758.5453); }
float sense(vec2 pos, float angle) {
  vec2 probe = fract(pos + vec2(cos(angle), sin(angle)) * u_sensorDistance);
  vec3 trail = texture(u_trail, probe).rgb;
  return dot(trail, vec3(0.56, 0.31, 0.13));
}

void main() {
  ivec2 coord = ivec2(gl_FragCoord.xy);
  vec4 agent = texelFetch(u_agents, coord, 0);
  vec2 pos = agent.xy;
  float angle = agent.z;
  float left = sense(pos, angle + u_sensorAngle);
  float front = sense(pos, angle);
  float right = sense(pos, angle - u_sensorAngle);
  float jitter = (hash(float(coord.x + coord.y * 32)) - 0.5) * 0.12;
  if (front < left && front < right) angle += (left > right ? 1.0 : -1.0) * u_turnRate;
  else if (left > right) angle += u_turnRate * 0.58;
  else if (right > left) angle -= u_turnRate * 0.58;
  angle += jitter;
  if (u_pointerDown > 0.5) {
    vec2 delta = u_pointer - pos;
    if (length(delta) < 0.22) angle = mix(angle, atan(delta.y, delta.x), 0.12);
  }
  float velocity = 0.0024 + agent.w * 0.0013;
  pos = fract(pos + vec2(cos(angle), sin(angle)) * velocity);
  outColor = vec4(pos, angle, agent.w);
}`;

const TRAIL_UPDATE = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_trail;
uniform vec2 u_resolution;
uniform float u_decay;
uniform vec2 u_pointer;
uniform float u_pointerDown;
out vec4 outColor;
void main() {
  vec2 px = 1.0 / u_resolution;
  vec3 sum = vec3(0.0);
  sum += texture(u_trail, v_uv + px * vec2(-1.0, -1.0)).rgb * 0.06;
  sum += texture(u_trail, v_uv + px * vec2( 0.0, -1.0)).rgb * 0.11;
  sum += texture(u_trail, v_uv + px * vec2( 1.0, -1.0)).rgb * 0.06;
  sum += texture(u_trail, v_uv + px * vec2(-1.0,  0.0)).rgb * 0.11;
  sum += texture(u_trail, v_uv).rgb * 0.32;
  sum += texture(u_trail, v_uv + px * vec2( 1.0,  0.0)).rgb * 0.11;
  sum += texture(u_trail, v_uv + px * vec2(-1.0,  1.0)).rgb * 0.06;
  sum += texture(u_trail, v_uv + px * vec2( 0.0,  1.0)).rgb * 0.11;
  sum += texture(u_trail, v_uv + px * vec2( 1.0,  1.0)).rgb * 0.06;
  sum *= 1.0 - u_decay;
  float brush = 1.0 - smoothstep(0.0, 0.04, distance(v_uv, u_pointer));
  if (u_pointerDown > 0.5) sum += vec3(0.52, 0.27, 0.10) * brush;
  outColor = vec4(clamp(sum, 0.0, 1.0), 1.0);
}`;

const AGENT_POINTS_VERTEX = `#version 300 es
precision highp float;
uniform sampler2D u_agents;
uniform float u_pointSize;
out float v_species;
void main() {
  int x = gl_VertexID % 32;
  int y = gl_VertexID / 32;
  vec4 agent = texelFetch(u_agents, ivec2(x, y), 0);
  gl_Position = vec4(agent.xy * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = u_pointSize;
  v_species = agent.w;
}`;

const AGENT_POINTS_FRAGMENT = `#version 300 es
precision highp float;
in float v_species;
uniform float u_deposit;
uniform float u_palette;
out vec4 outColor;
vec3 speciesColor(float s, float palette) {
  vec3 c1 = palette < 1.5 ? vec3(0.74, 1.0, 0.28) : vec3(0.30, 0.86, 1.0);
  vec3 c2 = palette < 0.5 ? vec3(1.0, 0.40, 0.14) : vec3(1.0, 0.30, 0.66);
  vec3 c3 = palette < 2.5 ? vec3(0.18, 0.72, 0.44) : vec3(0.74, 0.36, 1.0);
  return s < 0.34 ? c1 : (s < 0.67 ? c2 : c3);
}
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float alpha = smoothstep(0.5, 0.05, d);
  vec3 color = speciesColor(v_species, u_palette);
  outColor = vec4(color * alpha * u_deposit, alpha * u_deposit);
}`;

const PARTICLE_UPDATE = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_particles;
uniform float u_matrix[36];
uniform float u_interaction;
uniform float u_radius;
uniform float u_damping;
uniform float u_chaos;
uniform vec2 u_pointer;
uniform float u_pointerDown;
out vec4 outColor;
void main() {
  ivec2 coord = ivec2(gl_FragCoord.xy);
  int index = coord.x + coord.y * 32;
  int kind = index % 6;
  vec4 self = texelFetch(u_particles, coord, 0);
  vec2 force = vec2(0.0);
  float core = u_radius * 0.24;
  for (int i = 0; i < 1024; i++) {
    if (i == index) continue;
    vec4 other = texelFetch(u_particles, ivec2(i % 32, i / 32), 0);
    vec2 delta = other.xy - self.xy;
    delta -= round(delta);
    float distanceTo = length(delta);
    if (distanceTo > 0.0001 && distanceTo < u_radius) {
      float amount;
      if (distanceTo < core) {
        amount = (distanceTo / core - 1.0) * 2.8;
      } else {
        int otherKind = i % 6;
        float affinity = u_matrix[kind * 6 + otherKind];
        amount = affinity * sin(3.14159 * (distanceTo - core) / (u_radius - core)) * u_chaos;
      }
      force += normalize(delta) * amount;
    }
  }
  if (u_pointerDown > 0.5) {
    vec2 delta = u_pointer - self.xy;
    float d = length(delta);
    if (d < 0.24 && d > 0.001) force -= normalize(delta) * (0.24 - d) * 72.0;
  }
  vec2 velocity = (self.zw + force * 0.000028 * u_interaction) * u_damping;
  float maxSpeed = 0.008;
  float speed = length(velocity);
  if (speed > maxSpeed) velocity *= maxSpeed / speed;
  vec2 position = fract(self.xy + velocity);
  outColor = vec4(position, velocity);
}`;

const PARTICLE_VERTEX = `#version 300 es
precision highp float;
uniform sampler2D u_particles;
uniform float u_size;
out float v_kind;
void main() {
  int index = gl_VertexID;
  vec4 particle = texelFetch(u_particles, ivec2(index % 32, index / 32), 0);
  gl_Position = vec4(particle.xy * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = u_size;
  v_kind = float(index % 6);
}`;

const PARTICLE_FRAGMENT = `#version 300 es
precision highp float;
in float v_kind;
uniform float u_palette;
out vec4 outColor;
vec3 colorFor(float k, float p) {
  vec3 colors[6];
  if (p < 0.5) {
    colors[0]=vec3(0.78,1.0,0.24); colors[1]=vec3(0.15,0.84,0.47); colors[2]=vec3(1.0,0.42,0.12);
    colors[3]=vec3(0.95,0.85,0.36); colors[4]=vec3(0.38,0.70,1.0); colors[5]=vec3(0.95,0.30,0.68);
  } else if (p < 1.5) {
    colors[0]=vec3(1.0,0.28,0.13); colors[1]=vec3(1.0,0.72,0.18); colors[2]=vec3(0.95,0.20,0.46);
    colors[3]=vec3(0.32,0.83,0.78); colors[4]=vec3(0.62,0.38,1.0); colors[5]=vec3(0.88,0.90,0.52);
  } else if (p < 2.5) {
    colors[0]=vec3(0.18,0.85,1.0); colors[1]=vec3(0.42,0.60,1.0); colors[2]=vec3(0.70,0.92,1.0);
    colors[3]=vec3(0.20,1.0,0.70); colors[4]=vec3(0.84,0.98,0.35); colors[5]=vec3(1.0,0.52,0.62);
  } else {
    colors[0]=vec3(0.72,0.30,1.0); colors[1]=vec3(1.0,0.25,0.66); colors[2]=vec3(0.40,0.95,0.72);
    colors[3]=vec3(0.95,0.80,0.30); colors[4]=vec3(0.26,0.68,1.0); colors[5]=vec3(0.92,0.45,0.28);
  }
  int index = int(k + 0.5);
  return colors[index];
}
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float alpha = smoothstep(0.50, 0.12, d);
  vec3 color = colorFor(v_kind, u_palette);
  outColor = vec4(color * alpha, alpha * 0.84);
}`;

class MorphoGL {
  private gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private quadVao: WebGLVertexArrayObject;
  private pointsVao: WebGLVertexArrayObject;
  private programs: Record<string, WebGLProgram>;
  private caTextures: WebGLTexture[] = [];
  private caFbos: WebGLFramebuffer[] = [];
  private trailTextures: WebGLTexture[] = [];
  private trailFbos: WebGLFramebuffer[] = [];
  private physTextures: WebGLTexture[] = [];
  private physFbos: WebGLFramebuffer[] = [];
  private particleTextures: WebGLTexture[] = [];
  private particleFbos: WebGLFramebuffer[] = [];
  private caIndex = 0;
  private trailIndex = 0;
  private physIndex = 0;
  private particleIndex = 0;
  private engine: EngineName = "cyclic";
  private params: EngineParams = INITIAL_PARAMS.cyclic;
  private palette = 0;
  private matrix = new Float32Array(36);
  private pointer: [number, number] = [0.5, 0.5];
  private pointerDown = false;
  private paused = false;
  private raf = 0;
  private generation = 0;
  private lastFrame = performance.now();
  private fps = 60;
  private statsAt = 0;
  private onStats: (fps: number, generation: number) => void;

  constructor(canvas: HTMLCanvasElement, onStats: (fps: number, generation: number) => void) {
    this.canvas = canvas;
    this.onStats = onStats;
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error("WebGL 2 is unavailable in this browser.");
    if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("Floating-point GPU buffers are unavailable on this device.");
    this.gl = gl;
    this.quadVao = this.makeQuad();
    this.pointsVao = gl.createVertexArray()!;
    this.programs = {
      ca: this.program(QUAD_VERTEX, CA_UPDATE),
      field: this.program(QUAD_VERTEX, FIELD_RENDER),
      phys: this.program(QUAD_VERTEX, PHYS_AGENT_UPDATE),
      trail: this.program(QUAD_VERTEX, TRAIL_UPDATE),
      agentPoints: this.program(AGENT_POINTS_VERTEX, AGENT_POINTS_FRAGMENT),
      particleUpdate: this.program(QUAD_VERTEX, PARTICLE_UPDATE),
      particles: this.program(PARTICLE_VERTEX, PARTICLE_FRAGMENT),
    };
    this.allocateTargets();
    this.resize();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  private shader(type: number, source: string) {
    const shader = this.gl.createShader(type)!;
    this.gl.shaderSource(shader, source);
    this.gl.compileShader(shader);
    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
      throw new Error(this.gl.getShaderInfoLog(shader) || "GPU shader compilation failed.");
    }
    return shader;
  }

  private program(vertex: string, fragment: string) {
    const program = this.gl.createProgram()!;
    this.gl.attachShader(program, this.shader(this.gl.VERTEX_SHADER, vertex));
    this.gl.attachShader(program, this.shader(this.gl.FRAGMENT_SHADER, fragment));
    this.gl.linkProgram(program);
    if (!this.gl.getProgramParameter(program, this.gl.LINK_STATUS)) {
      throw new Error(this.gl.getProgramInfoLog(program) || "GPU program linking failed.");
    }
    return program;
  }

  private makeQuad() {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return vao;
  }

  private texture(width: number, height: number, data: ArrayBufferView | null, floating = false, linear = false) {
    const gl = this.gl;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    if (floating) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, data as Float32Array | null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data as Uint8Array | null);
    }
    return texture;
  }

  private target(texture: WebGLTexture) {
    const gl = this.gl;
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error("The GPU could not create a simulation buffer.");
    }
    return fbo;
  }

  private allocateTargets() {
    for (let i = 0; i < 2; i++) {
      const ca = this.texture(SIM_WIDTH, SIM_HEIGHT, null);
      this.caTextures.push(ca);
      this.caFbos.push(this.target(ca));
      const trail = this.texture(SIM_WIDTH, SIM_HEIGHT, null, false, true);
      this.trailTextures.push(trail);
      this.trailFbos.push(this.target(trail));
      const phys = this.texture(AGENT_SIDE, AGENT_SIDE, null, true);
      this.physTextures.push(phys);
      this.physFbos.push(this.target(phys));
      const particles = this.texture(AGENT_SIDE, AGENT_SIDE, null, true);
      this.particleTextures.push(particles);
      this.particleFbos.push(this.target(particles));
    }
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  }

  private uniform(program: WebGLProgram, name: string) {
    return this.gl.getUniformLocation(program, name);
  }

  private bindTexture(texture: WebGLTexture, unit: number, program: WebGLProgram, uniform: string) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.uniform(program, uniform), unit);
  }

  private quad() {
    this.gl.bindVertexArray(this.quadVao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 6);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width * dpr));
    const height = Math.max(1, Math.floor(rect.height * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  reset(engine: EngineName, seed: number, params: EngineParams, palette: number) {
    this.engine = engine;
    this.params = { ...params };
    this.palette = palette;
    this.generation = 0;
    const gl = this.gl;
    const random = mulberry32(seed);

    const caData = new Uint8Array(SIM_WIDTH * SIM_HEIGHT * 4);
    const states = params.states || INITIAL_PARAMS.cyclic.states;
    for (let i = 0; i < SIM_WIDTH * SIM_HEIGHT; i++) {
      const value = Math.floor(random() * states) / Math.max(1, states - 1);
      caData[i * 4] = Math.round(value * 255);
      caData[i * 4 + 3] = 255;
    }
    for (const texture of this.caTextures) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIM_WIDTH, SIM_HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, caData);
    }
    this.caIndex = 0;

    const blankTrail = new Uint8Array(SIM_WIDTH * SIM_HEIGHT * 4);
    for (let i = 0; i < SIM_WIDTH * SIM_HEIGHT; i++) blankTrail[i * 4 + 3] = 255;
    for (const texture of this.trailTextures) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIM_WIDTH, SIM_HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, blankTrail);
    }
    this.trailIndex = 0;

    const physData = new Float32Array(AGENT_COUNT * 4);
    for (let i = 0; i < AGENT_COUNT; i++) {
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(random()) * 0.36;
      physData[i * 4] = 0.5 + Math.cos(angle) * radius;
      physData[i * 4 + 1] = 0.5 + Math.sin(angle) * radius;
      physData[i * 4 + 2] = angle + Math.PI + (random() - 0.5) * 1.4;
      physData[i * 4 + 3] = (i % 3) / 2;
    }
    for (const texture of this.physTextures) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, AGENT_SIDE, AGENT_SIDE, gl.RGBA, gl.FLOAT, physData);
    }
    this.physIndex = 0;

    const particleData = new Float32Array(AGENT_COUNT * 4);
    for (let i = 0; i < AGENT_COUNT; i++) {
      particleData[i * 4] = random();
      particleData[i * 4 + 1] = random();
      particleData[i * 4 + 2] = (random() - 0.5) * 0.0003;
      particleData[i * 4 + 3] = (random() - 0.5) * 0.0003;
    }
    for (const texture of this.particleTextures) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, AGENT_SIDE, AGENT_SIDE, gl.RGBA, gl.FLOAT, particleData);
    }
    this.particleIndex = 0;
    for (let i = 0; i < 36; i++) {
      const a = i % 6;
      const b = Math.floor(i / 6);
      this.matrix[i] = a === b ? 0.28 + random() * 0.48 : random() * 2 - 1;
    }
  }

  updateConfig(engine: EngineName, params: EngineParams, palette: number) {
    this.engine = engine;
    this.params = { ...params };
    this.palette = palette;
  }

  setPaused(paused: boolean) {
    this.paused = paused;
  }

  setPointer(x: number, y: number, down: boolean) {
    this.pointer = [x, y];
    this.pointerDown = down;
  }

  stepOnce() {
    this.step(performance.now());
    this.render(performance.now());
  }

  private stepCA(time: number) {
    const gl = this.gl;
    const program = this.programs.ca;
    const steps = Math.round(this.params.speed || 1);
    for (let i = 0; i < steps; i++) {
      const next = 1 - this.caIndex;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.caFbos[next]);
      gl.viewport(0, 0, SIM_WIDTH, SIM_HEIGHT);
      gl.useProgram(program);
      this.bindTexture(this.caTextures[this.caIndex], 0, program, "u_state");
      gl.uniform2f(this.uniform(program, "u_resolution"), SIM_WIDTH, SIM_HEIGHT);
      gl.uniform1f(this.uniform(program, "u_states"), this.params.states);
      gl.uniform1f(this.uniform(program, "u_threshold"), this.params.threshold);
      gl.uniform1f(this.uniform(program, "u_radius"), this.params.radius);
      gl.uniform2f(this.uniform(program, "u_pointer"), this.pointer[0], this.pointer[1]);
      gl.uniform1f(this.uniform(program, "u_pointerDown"), this.pointerDown ? 1 : 0);
      gl.uniform1f(this.uniform(program, "u_time"), time);
      this.quad();
      this.caIndex = next;
      this.generation++;
    }
  }

  private stepPhysarum(time: number) {
    const gl = this.gl;
    const nextAgent = 1 - this.physIndex;
    const agentProgram = this.programs.phys;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.physFbos[nextAgent]);
    gl.viewport(0, 0, AGENT_SIDE, AGENT_SIDE);
    gl.useProgram(agentProgram);
    this.bindTexture(this.physTextures[this.physIndex], 0, agentProgram, "u_agents");
    this.bindTexture(this.trailTextures[this.trailIndex], 1, agentProgram, "u_trail");
    gl.uniform1f(this.uniform(agentProgram, "u_sensorAngle"), this.params.sensorAngle);
    gl.uniform1f(this.uniform(agentProgram, "u_turnRate"), this.params.turnRate);
    gl.uniform1f(this.uniform(agentProgram, "u_sensorDistance"), this.params.sensorDistance);
    gl.uniform1f(this.uniform(agentProgram, "u_time"), time);
    gl.uniform2f(this.uniform(agentProgram, "u_pointer"), this.pointer[0], this.pointer[1]);
    gl.uniform1f(this.uniform(agentProgram, "u_pointerDown"), this.pointerDown ? 1 : 0);
    this.quad();
    this.physIndex = nextAgent;

    const nextTrail = 1 - this.trailIndex;
    const trailProgram = this.programs.trail;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.trailFbos[nextTrail]);
    gl.viewport(0, 0, SIM_WIDTH, SIM_HEIGHT);
    gl.disable(gl.BLEND);
    gl.useProgram(trailProgram);
    this.bindTexture(this.trailTextures[this.trailIndex], 0, trailProgram, "u_trail");
    gl.uniform2f(this.uniform(trailProgram, "u_resolution"), SIM_WIDTH, SIM_HEIGHT);
    gl.uniform1f(this.uniform(trailProgram, "u_decay"), this.params.decay);
    gl.uniform2f(this.uniform(trailProgram, "u_pointer"), this.pointer[0], this.pointer[1]);
    gl.uniform1f(this.uniform(trailProgram, "u_pointerDown"), this.pointerDown ? 1 : 0);
    this.quad();

    const points = this.programs.agentPoints;
    gl.useProgram(points);
    this.bindTexture(this.physTextures[this.physIndex], 0, points, "u_agents");
    gl.uniform1f(this.uniform(points, "u_pointSize"), 2.2);
    gl.uniform1f(this.uniform(points, "u_deposit"), 0.12);
    gl.uniform1f(this.uniform(points, "u_palette"), this.palette);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.pointsVao);
    gl.drawArrays(gl.POINTS, 0, AGENT_COUNT);
    gl.disable(gl.BLEND);
    this.trailIndex = nextTrail;
    this.generation++;
  }

  private stepParticles() {
    const gl = this.gl;
    const next = 1 - this.particleIndex;
    const program = this.programs.particleUpdate;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.particleFbos[next]);
    gl.viewport(0, 0, AGENT_SIDE, AGENT_SIDE);
    gl.useProgram(program);
    this.bindTexture(this.particleTextures[this.particleIndex], 0, program, "u_particles");
    gl.uniform1fv(this.uniform(program, "u_matrix[0]"), this.matrix);
    gl.uniform1f(this.uniform(program, "u_interaction"), this.params.interaction);
    gl.uniform1f(this.uniform(program, "u_radius"), this.params.radius);
    gl.uniform1f(this.uniform(program, "u_damping"), this.params.damping);
    gl.uniform1f(this.uniform(program, "u_chaos"), this.params.chaos);
    gl.uniform2f(this.uniform(program, "u_pointer"), this.pointer[0], this.pointer[1]);
    gl.uniform1f(this.uniform(program, "u_pointerDown"), this.pointerDown ? 1 : 0);
    this.quad();
    this.particleIndex = next;
    this.generation++;
  }

  private step(time: number) {
    if (this.engine === "cyclic") this.stepCA(time);
    else if (this.engine === "physarum") this.stepPhysarum(time);
    else this.stepParticles();
  }

  private renderField(texture: WebGLTexture, mode: number, time: number) {
    const gl = this.gl;
    const program = this.programs.field;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);
    gl.useProgram(program);
    this.bindTexture(texture, 0, program, "u_field");
    gl.uniform1f(this.uniform(program, "u_mode"), mode);
    gl.uniform1f(this.uniform(program, "u_states"), this.params.states || 1);
    gl.uniform1f(this.uniform(program, "u_palette"), this.palette);
    gl.uniform1f(this.uniform(program, "u_time"), time);
    this.quad();
  }

  private render(time: number) {
    const gl = this.gl;
    if (this.engine === "cyclic") {
      this.renderField(this.caTextures[this.caIndex], 0, time);
      return;
    }
    if (this.engine === "physarum") {
      this.renderField(this.trailTextures[this.trailIndex], 1, time);
      const points = this.programs.agentPoints;
      gl.useProgram(points);
      this.bindTexture(this.physTextures[this.physIndex], 0, points, "u_agents");
      gl.uniform1f(this.uniform(points, "u_pointSize"), Math.max(1.5, this.canvas.width / 430));
      gl.uniform1f(this.uniform(points, "u_deposit"), 0.82);
      gl.uniform1f(this.uniform(points, "u_palette"), this.palette);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.bindVertexArray(this.pointsVao);
      gl.drawArrays(gl.POINTS, 0, AGENT_COUNT);
      gl.disable(gl.BLEND);
      return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.012, 0.017, 0.015, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const program = this.programs.particles;
    gl.useProgram(program);
    this.bindTexture(this.particleTextures[this.particleIndex], 0, program, "u_particles");
    gl.uniform1f(this.uniform(program, "u_size"), Math.max(3.2, this.canvas.width / 210));
    gl.uniform1f(this.uniform(program, "u_palette"), this.palette);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.bindVertexArray(this.pointsVao);
    gl.drawArrays(gl.POINTS, 0, AGENT_COUNT);
    gl.disable(gl.BLEND);
  }

  private loop(now: number) {
    this.resize();
    const delta = Math.max(1, now - this.lastFrame);
    this.lastFrame = now;
    this.fps = this.fps * 0.9 + (1000 / delta) * 0.1;
    if (!this.paused) this.step(now);
    this.render(now);
    if (now - this.statsAt > 500) {
      this.statsAt = now;
      this.onStats(Math.round(this.fps), this.generation);
    }
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
  }
}

function ParameterSlider({ definition, value, onChange }: { definition: ParamDefinition; value: number; onChange: (value: number) => void }) {
  const percent = ((value - definition.min) / (definition.max - definition.min)) * 100;
  const inputId = `parameter-${definition.key}`;
  return (
    <div className="parameter">
      <span className="parameter-label">
        <label htmlFor={inputId}>{definition.label}</label>
        <output>{definition.format(value)}</output>
      </span>
      <input
        id={inputId}
        type="range"
        min={definition.min}
        max={definition.max}
        step={definition.step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ "--range-progress": `${percent}%` } as React.CSSProperties}
      />
    </div>
  );
}

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labRef = useRef<MorphoGL | null>(null);
  const [engine, setEngine] = useState<EngineName>("cyclic");
  const [params, setParams] = useState<Record<EngineName, EngineParams>>(INITIAL_PARAMS);
  const [seed, setSeed] = useState(() => makeSeed());
  const [palette, setPalette] = useState(0);
  const [paused, setPaused] = useState(false);
  const [fps, setFps] = useState(60);
  const [generation, setGeneration] = useState(0);
  const [autoMutate, setAutoMutate] = useState(false);
  const [mutationStrength, setMutationStrength] = useState(0.22);
  const [mutationProgress, setMutationProgress] = useState(0);
  const [gallery, setGallery] = useState<Specimen[]>([]);
  const [gpuError, setGpuError] = useState("");
  const activeParams = params[engine];
  const meta = ENGINE_META[engine];

  useEffect(() => {
    const stored = localStorage.getItem("morphospace-specimens");
    if (stored) {
      try {
        const savedGallery = JSON.parse(stored);
        queueMicrotask(() => setGallery(savedGallery));
      } catch {
        localStorage.removeItem("morphospace-specimens");
      }
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const lab = new MorphoGL(canvas, (nextFps, nextGeneration) => {
        setFps(nextFps);
        setGeneration(nextGeneration);
      });
      labRef.current = lab;
      lab.reset(engine, seed, params[engine], palette);
      lab.setPaused(paused);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The GPU simulation could not start.";
      queueMicrotask(() => setGpuError(message));
    }
    return () => labRef.current?.destroy();
    // The simulation is created exactly once; configuration updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    labRef.current?.updateConfig(engine, params[engine], palette);
  }, [engine, params, palette]);

  useEffect(() => {
    labRef.current?.setPaused(paused);
  }, [paused]);

  const resetSimulation = useCallback(
    (nextSeed = seed, nextEngine = engine, nextParams = params[engine], nextPalette = palette) => {
      labRef.current?.reset(nextEngine, nextSeed, nextParams, nextPalette);
      setGeneration(0);
    },
    [engine, palette, params, seed],
  );

  const chooseEngine = (nextEngine: EngineName) => {
    setEngine(nextEngine);
    requestAnimationFrame(() => labRef.current?.reset(nextEngine, seed, params[nextEngine], palette));
  };

  const randomize = useCallback(() => {
    const nextSeed = makeSeed();
    setSeed(nextSeed);
    resetSimulation(nextSeed);
  }, [resetSimulation]);

  const mutate = useCallback(() => {
    const definitions = PARAM_DEFS[engine];
    const random = mulberry32((seed ^ Date.now()) >>> 0);
    const next: EngineParams = { ...params[engine] };
    for (const definition of definitions) {
      const range = definition.max - definition.min;
      const delta = (random() * 2 - 1) * range * mutationStrength;
      const raw = Math.min(definition.max, Math.max(definition.min, next[definition.key] + delta));
      const stepped = Math.round(raw / definition.step) * definition.step;
      next[definition.key] = Number(stepped.toFixed(4));
    }
    const nextSeed = (seed + Math.floor(random() * 1000003)) >>> 0;
    setParams((current) => ({ ...current, [engine]: next }));
    setSeed(nextSeed);
    labRef.current?.reset(engine, nextSeed, next, palette);
    setMutationProgress(0);
  }, [engine, mutationStrength, palette, params, seed]);

  useEffect(() => {
    if (!autoMutate) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const progress = ((Date.now() - started) % 9000) / 9000;
      setMutationProgress(progress);
    }, 100);
    const mutationTimer = window.setInterval(mutate, 9000);
    return () => {
      clearInterval(timer);
      clearInterval(mutationTimer);
    };
  }, [autoMutate, mutate]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === " ") {
        event.preventDefault();
        setPaused((current) => !current);
      }
      if (event.key.toLowerCase() === "m") mutate();
      if (event.key.toLowerCase() === "r") randomize();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [mutate, randomize]);

  const updateParameter = (key: string, value: number) => {
    setParams((current) => ({
      ...current,
      [engine]: { ...current[engine], [key]: value },
    }));
  };

  const setPointer = (event: React.PointerEvent<HTMLCanvasElement>, down: boolean) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = 1 - (event.clientY - rect.top) / rect.height;
    labRef.current?.setPointer(x, y, down);
  };

  const saveSpecimen = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const preview = document.createElement("canvas");
    preview.width = 320;
    preview.height = 190;
    preview.getContext("2d")?.drawImage(canvas, 0, 0, preview.width, preview.height);
    const specimen: Specimen = {
      id: `${Date.now()}-${seed}`,
      engine,
      seed,
      palette,
      params: { ...params[engine] },
      thumbnail: preview.toDataURL("image/jpeg", 0.76),
      savedAt: Date.now(),
    };
    const nextGallery = [specimen, ...gallery].slice(0, 12);
    setGallery(nextGallery);
    try {
      localStorage.setItem("morphospace-specimens", JSON.stringify(nextGallery));
    } catch {
      // If storage is full, the live gallery remains available for this session.
    }
  };

  const loadSpecimen = (specimen: Specimen) => {
    setEngine(specimen.engine);
    setSeed(specimen.seed);
    setPalette(specimen.palette);
    setParams((current) => ({ ...current, [specimen.engine]: { ...specimen.params } }));
    labRef.current?.reset(specimen.engine, specimen.seed, specimen.params, specimen.palette);
  };

  const removeSpecimen = (id: string) => {
    const nextGallery = gallery.filter((item) => item.id !== id);
    setGallery(nextGallery);
    localStorage.setItem("morphospace-specimens", JSON.stringify(nextGallery));
  };

  const downloadImage = () => {
    const link = document.createElement("a");
    link.download = `morphospace-${meta.short.toLowerCase().replaceAll(" ", "-")}-${seedLabel(seed)}.png`;
    link.href = canvasRef.current?.toDataURL("image/png") || "";
    link.click();
  };

  const progressStyle = useMemo(
    () => ({ "--mutation-progress": `${mutationProgress * 100}%` }) as React.CSSProperties,
    [mutationProgress],
  );

  return (
    <main className="lab-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Morphospace home">
          <span className="brand-mark" aria-hidden="true"><i>M</i></span>
          <span>
            <strong>MORPHOSPACE</strong>
            <small>EMERGENCE LABORATORY</small>
          </span>
        </a>
        <nav className="engine-tabs" aria-label="Simulation engine">
          {(Object.keys(ENGINE_META) as EngineName[]).map((name) => (
            <button key={name} className={engine === name ? "active" : ""} onClick={() => chooseEngine(name)}>
              <span>{ENGINE_META[name].index}</span>
              {ENGINE_META[name].short}
            </button>
          ))}
        </nav>
        <div className="gpu-status" aria-live="polite">
          <span className={gpuError ? "status-dot error" : "status-dot"} />
          {gpuError ? "GPU ERROR" : "WEBGL2 ACTIVE"}
          <small>{fps} FPS</small>
        </div>
      </header>

      <section className="workspace" id="top">
        <aside className="control-panel">
          <div className="panel-heading">
            <span className="eyebrow">ACTIVE KERNEL / {meta.index}</span>
            <h1>{meta.label}</h1>
            <p>{meta.description}</p>
          </div>

          <div className="rule-group">
            <div className="section-label">
              <span>RULE PARAMETERS</span>
              <span>LIVE</span>
            </div>
            {PARAM_DEFS[engine].map((definition) => (
              <ParameterSlider
                key={definition.key}
                definition={definition}
                value={activeParams[definition.key]}
                onChange={(value) => updateParameter(definition.key, value)}
              />
            ))}
          </div>

          <div className="seed-block">
            <div className="section-label"><span>GENETIC SEED</span><span>HEX</span></div>
            <button className="seed-display" onClick={randomize} title="Generate a new seed">
              <span>0x{seedLabel(seed)}</span>
              <span aria-hidden="true">↻</span>
            </button>
          </div>

          <div className="palette-block">
            <div className="section-label"><span>CHROMATIC FIELD</span><span>{palette + 1}/4</span></div>
            <button className="palette-button" onClick={() => setPalette((palette + 1) % PALETTE_NAMES.length)}>
              <span className={`palette-chip palette-${palette}`} aria-hidden="true" />
              <span>{PALETTE_NAMES[palette]}</span>
              <span aria-hidden="true">›</span>
            </button>
          </div>

          <div className="mutation-panel" style={progressStyle}>
            <div className="mutation-title">
              <span className="mutation-icon" aria-hidden="true">✣</span>
              <span><strong>EVOLUTION LOOP</strong><small>Mutate the active rule-space</small></span>
            </div>
            <ParameterSlider
              definition={{ key: "mutation", label: "Mutation strength", min: 0.05, max: 0.5, step: 0.01, format: (v) => `${Math.round(v * 100)}%` }}
              value={mutationStrength}
              onChange={setMutationStrength}
            />
            <div className="mutation-actions">
              <button className="primary-button" onClick={mutate}>MUTATE NOW <span aria-hidden="true">↗</span></button>
              <button
                className={`toggle-button ${autoMutate ? "on" : ""}`}
                onClick={() => {
                  setAutoMutate((current) => !current);
                  setMutationProgress(0);
                }}
                aria-pressed={autoMutate}
              >
                <span className="toggle-track"><span /></span>
                AUTO
              </button>
            </div>
            {autoMutate && <div className="mutation-timeline" aria-label={`Next mutation ${Math.round((1 - mutationProgress) * 9)} seconds`} />}
          </div>
        </aside>

        <section className="stage" aria-label={`${meta.label} simulation`}>
          <div className="stage-topline">
            <div>
              <span className="eyebrow">LIVE SPECIMEN</span>
              <strong>{meta.short} / {seedLabel(seed).slice(0, 4)}</strong>
            </div>
            <div className="stage-stats">
              <span><small>POPULATION</small>{meta.population}</span>
              <span><small>GENERATION</small>{generation.toLocaleString()}</span>
              <span><small>STATUS</small>{paused ? "SUSPENDED" : "EVOLVING"}</span>
            </div>
          </div>

          <div className="canvas-frame">
            <canvas
              ref={canvasRef}
              className="simulation-canvas"
              aria-label={`Interactive ${meta.label} simulation. Drag across the field to disturb it.`}
              tabIndex={0}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                setPointer(event, true);
              }}
              onPointerMove={(event) => setPointer(event, event.buttons > 0)}
              onPointerUp={(event) => setPointer(event, false)}
              onPointerCancel={(event) => setPointer(event, false)}
            />
            <div className="canvas-grid" aria-hidden="true" />
            {gpuError && (
              <div className="gpu-error">
                <strong>GPU kernel unavailable</strong>
                <span>{gpuError}</span>
              </div>
            )}
            <div className="canvas-corner top-left" aria-hidden="true" />
            <div className="canvas-corner top-right" aria-hidden="true" />
            <div className="canvas-corner bottom-left" aria-hidden="true" />
            <div className="canvas-corner bottom-right" aria-hidden="true" />
            <div className="interaction-hint">DRAG TO DISTURB THE FIELD</div>
          </div>

          <div className="transport-bar">
            <div className="transport-controls">
              <button onClick={() => setPaused((current) => !current)} aria-label={paused ? "Play simulation" : "Pause simulation"}>
                <span aria-hidden="true">{paused ? "▶" : "Ⅱ"}</span>
              </button>
              <button onClick={() => labRef.current?.stepOnce()} aria-label="Advance one generation"><span aria-hidden="true">›|</span></button>
              <button onClick={() => resetSimulation()} aria-label="Restart current seed"><span aria-hidden="true">↻</span></button>
              <span className="keyboard-hint"><kbd>SPACE</kbd> PAUSE <kbd>M</kbd> MUTATE <kbd>R</kbd> RESEED</span>
            </div>
            <div className="capture-actions">
              <button className="secondary-button" onClick={downloadImage}>EXPORT PNG</button>
              <button className="save-button" onClick={saveSpecimen}><span aria-hidden="true">＋</span> SAVE SPECIMEN</button>
            </div>
          </div>
        </section>

        <aside className="gallery-panel">
          <div className="gallery-header">
            <div>
              <span className="eyebrow">LOCAL ARCHIVE</span>
              <h2>Specimens</h2>
            </div>
            <span className="specimen-count">{gallery.length.toString().padStart(2, "0")}</span>
          </div>
          <p className="gallery-copy">Save an interesting state, then branch from it later. Seeds stay on this device.</p>
          <div className="gallery-list">
            {gallery.map((specimen, index) => (
              <article className="specimen-card" key={specimen.id}>
                <button className="specimen-load" onClick={() => loadSpecimen(specimen)} aria-label={`Load ${ENGINE_META[specimen.engine].label} seed ${seedLabel(specimen.seed)}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={specimen.thumbnail} alt="" />
                  <span className="specimen-overlay">
                    <small>{ENGINE_META[specimen.engine].short}</small>
                    <strong>SP-{(gallery.length - index).toString().padStart(3, "0")}</strong>
                  </span>
                </button>
                <div className="specimen-meta">
                  <span><strong>0x{seedLabel(specimen.seed).slice(0, 6)}</strong><small>{new Date(specimen.savedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</small></span>
                  <button onClick={() => removeSpecimen(specimen.id)} aria-label="Remove specimen">×</button>
                </div>
              </article>
            ))}
            {gallery.length === 0 && (
              <div className="empty-gallery">
                <span className="empty-orbit" aria-hidden="true"><i /></span>
                <strong>NO SPECIMENS YET</strong>
                <p>When the field surprises you, save it here.</p>
                <button onClick={saveSpecimen}>SAVE CURRENT STATE</button>
              </div>
            )}
          </div>
          <div className="archive-footer">
            <span><i className="status-dot" /> DEVICE STORAGE</span>
            <span>{gallery.length}/12 SLOTS</span>
          </div>
        </aside>
      </section>
    </main>
  );
}
