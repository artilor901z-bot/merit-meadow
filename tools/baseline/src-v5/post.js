// 渲染管线：遮挡 pass（半分辨率）→ 主画面 → 体积光 → 油画感（Kuwahara）→ 泛光 → 调色
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { LAYER, ATMO, world } from './core.js';

const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const GodRays = {
  uniforms: {
    tDiffuse: { value: null },
    tOcc: { value: null },
    uSun: { value: new THREE.Vector2(0.5, 0.8) },
    uAspect: { value: 1 },
    uK: { value: 0 },
    uCol: { value: new THREE.Color('#ffe6b4') },
  },
  vertexShader: VS,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tOcc; uniform vec2 uSun; uniform float uK, uAspect; uniform vec3 uCol;
    varying vec2 vUv;
    void main(){
      vec4 col = texture2D(tDiffuse, vUv);
      if (uK > 0.001) {
        vec2 d = uSun - vUv;
        vec2 stp = d / 56.0;
        vec2 uv = vUv;
        float illum = 0.0, decay = 1.0;
        for (int i = 0; i < 56; i++) {
          uv += stp;
          float m = texture2D(tOcc, clamp(uv, 0.001, 0.999)).r;
          float sd = length((uv - uSun) * vec2(uAspect, 1.0));
          illum += m * exp(-sd * 3.2) * decay;
          decay *= 0.965;
        }
        col.rgb += uCol * (illum / 56.0) * uK;
      }
      // 兜底：NaN/Inf 进入泛光会被扩散成整屏黑
      if (any(isnan(col.rgb)) || any(isinf(col.rgb))) col.rgb = vec3(0.0);
      gl_FragColor = vec4(clamp(col.rgb, vec3(0.0), vec3(64.0)), 1.0);
    }`,
};

const Kuwahara = (R) => ({
  uniforms: { tDiffuse: { value: null }, texel: { value: new THREE.Vector2() }, uSpread: { value: 1 }, uMix: { value: 0.85 } },
  vertexShader: VS,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 texel; uniform float uSpread, uMix;
    varying vec2 vUv;
    void main(){
      vec3 orig = texture2D(tDiffuse, vUv).rgb;
      vec3 m0 = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0), m3 = vec3(0.0);
      vec3 s0 = vec3(0.0), s1 = vec3(0.0), s2 = vec3(0.0), s3 = vec3(0.0);
      vec2 o = texel * uSpread;
      for (int j = 0; j <= ${R}; j++) for (int i = 0; i <= ${R}; i++) {
        vec2 off = vec2(float(i), float(j)) * o;
        vec3 c;
        c = texture2D(tDiffuse, vUv + vec2(-off.x, -off.y)).rgb; m0 += c; s0 += c * c;
        c = texture2D(tDiffuse, vUv + vec2( off.x, -off.y)).rgb; m1 += c; s1 += c * c;
        c = texture2D(tDiffuse, vUv + vec2( off.x,  off.y)).rgb; m2 += c; s2 += c * c;
        c = texture2D(tDiffuse, vUv + vec2(-off.x,  off.y)).rgb; m3 += c; s3 += c * c;
      }
      float n = float((${R} + 1) * (${R} + 1));
      m0 /= n; m1 /= n; m2 /= n; m3 /= n;
      vec3 v0 = abs(s0 / n - m0 * m0), v1 = abs(s1 / n - m1 * m1), v2 = abs(s2 / n - m2 * m2), v3 = abs(s3 / n - m3 * m3);
      float e0 = v0.r + v0.g + v0.b, e1 = v1.r + v1.g + v1.b, e2 = v2.r + v2.g + v2.b, e3 = v3.r + v3.g + v3.b;
      vec3 res = m0; float mn = e0;
      if (e1 < mn) { mn = e1; res = m1; }
      if (e2 < mn) { mn = e2; res = m2; }
      if (e3 < mn) { mn = e3; res = m3; }
      vec3 outc = mix(orig, res, uMix);
      if (any(isnan(outc)) || any(isinf(outc))) outc = vec3(0.0);
      gl_FragColor = vec4(clamp(outc, vec3(0.0), vec3(64.0)), 1.0);
    }`,
});

const Final = {
  uniforms: { tDiffuse: { value: null }, texel: { value: new THREE.Vector2() }, uTime: { value: 0 }, uNight: { value: 0 } },
  vertexShader: VS,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 texel; uniform float uTime, uNight;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      // 暗部偏青蓝、亮部偏暖金，像手绘背景
      vec3 shadowT = mix(vec3(0.9, 0.9, 1.08), vec3(0.82, 0.86, 1.18), uNight);
      vec3 hiT = mix(vec3(1.06, 1.0, 0.88), vec3(0.95, 0.98, 1.05), uNight);
      col = mix(col * shadowT, col * hiT, smoothstep(0.08, 0.75, l));
      // 加深暗部、提饱和，让光影更浓
      col = pow(max(col, 0.0), vec3(1.14)) * 1.08;
      float g = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(g), col, 1.22);
      vec2 q = (vUv - 0.5) * vec2(1.1, 1.25);
      col *= mix(1.0, mix(0.78, 0.62, uNight), smoothstep(0.22, 0.75, dot(q, q)));
      col += (h(vUv / texel + fract(uTime) * 91.0) - 0.5) * 0.008;
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export function createPipeline(renderer, scene, camera) {
  const css = new THREE.Vector2();
  const W = () => Math.floor(renderer.getSize(css).x * renderer.getPixelRatio());
  const H = () => Math.floor(renderer.getSize(css).y * renderer.getPixelRatio());
  const occRT = new THREE.WebGLRenderTarget(Math.ceil(W() / 2), Math.ceil(H() / 2));
  const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W(), H(), { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const rays = new ShaderPass(GodRays);
  rays.uniforms.tOcc.value = occRT.texture;
  composer.addPass(rays);
  const heavy = W() * H() > 3.2e6;
  const paint = new ShaderPass(Kuwahara(heavy ? 2 : 3));
  composer.addPass(paint);
  const bloom = new UnrealBloomPass(new THREE.Vector2(W(), H()), 0.45, 0.7, 0.86);
  composer.addPass(bloom);
  const fin = new ShaderPass(Final);
  composer.addPass(fin);
  composer.addPass(new OutputPass());
  const setUniforms = () => {
    paint.uniforms.texel.value.set(1 / W(), 1 / H());
    paint.uniforms.uSpread.value = Math.max(1, renderer.getPixelRatio() * 0.9);
    fin.uniforms.texel.value.set(1 / W(), 1 / H());
    rays.uniforms.uAspect.value = W() / H();
  };
  setUniforms();
  const white = new THREE.Color(1, 1, 1), clear = new THREE.Color();
  const sp = new THREE.Vector3(), camDir = new THREE.Vector3();
  let frame = 0;
  function render(dt, t, night) {
    fin.uniforms.uTime.value = t;
    fin.uniforms.uNight.value = night;
    bloom.strength = 0.42 + night * 0.5;
    bloom.threshold = 0.86 - night * 0.2;
    // 太阳在屏幕上的位置与可见度
    const sd = ATMO.uSunDir.value;
    sp.copy(camera.position).addScaledVector(sd, 400).project(camera);
    rays.uniforms.uSun.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    camera.getWorldDirection(camDir);
    const facing = THREE.MathUtils.smoothstep(camDir.dot(sd), -0.15, 0.45);
    rays.uniforms.uK.value = facing * (1 - night) * 0.7 * Math.min(1, sd.y * 4 + 0.2);
    rays.uniforms.uCol.value.copy(ATMO.uSunCol.value);
    // 太阳走得很慢、生灵也走得慢：阴影隔帧更新看不出来，省掉一半的阴影 pass
    if (++frame % (world.quality?.shadowEvery ?? 1) === 0) renderer.shadowMap.needsUpdate = true;
    // 遮挡 pass
    if (rays.uniforms.uK.value > 0.001) {
      const bg = scene.background;
      scene.background = null;
      scene.overrideMaterial = black;
      const mask = camera.layers.mask;
      camera.layers.mask = 1 << LAYER.OCCLUDE;
      renderer.getClearColor(clear);
      const ca = renderer.getClearAlpha();
      renderer.setRenderTarget(occRT);
      renderer.setClearColor(white, 1);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setClearColor(clear, ca);
      camera.layers.mask = mask;
      scene.overrideMaterial = null;
      scene.background = bg;
      renderer.setRenderTarget(null);
    }
    composer.render(dt);
  }
  function resize() {
    composer.setPixelRatio(renderer.getPixelRatio());
    renderer.getSize(css);
    composer.setSize(css.x, css.y);
    occRT.setSize(Math.ceil(W() / 2), Math.ceil(H() / 2));
    setUniforms();
  }
  composer.setPixelRatio(renderer.getPixelRatio());
  renderer.getSize(css);
  composer.setSize(css.x, css.y);
  return { render, resize };
}
