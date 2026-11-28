// Cloak Cards — 3D intro (about 6.3s). Privacy rings assemble, the card flies
// through them, then lands exactly on the hero card and hands off to the page.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const api = window.ccIntro;
if (api && api.active) start().catch((e) => { console.warn('[intro]', e); api.release(300); });

// ---------- timeline (seconds) ----------
const T = {
  ringsIn: 0.15, ringsDone: 1.9,
  wordIn: 0.85, wordOut: 2.25,
  cardIn: 1.95, cardArrive: 3.7,
  sheen: 3.95,
  hand: 4.75, handEnd: 5.65,
  release: 5.75, fade: 600,
};
const TOTAL = T.release + T.fade / 1000;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const prog = (t, a, b) => clamp((t - a) / (b - a));
const lerp = (a, b, k) => a + (b - a) * k;
const eOutExpo = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
const eOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const eInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const eOutBack = (x) => { const c = 1.4; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

// ---------- paint the hero card into a canvas, read straight from the DOM ----------
function rr(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function radial(ctx, cx, cy, rx, ry, stops) {
  ctx.save(); ctx.translate(cx, cy); ctx.scale(rx / ry, 1);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, ry);
  stops.forEach(([o, c]) => g.addColorStop(o, c));
  ctx.fillStyle = g; ctx.fillRect(-cx * ry / rx - 10, -cy - 10, 1e4, 1e4); ctx.restore();
}
async function svgImage(svg, w, h) {
  const c = svg.cloneNode(true);
  c.setAttribute('width', w); c.setAttribute('height', h);
  c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.removeAttribute('class');
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(c));
  await img.decode();
  return img;
}
const isClear = (c) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);

async function paintCard(card) {
  const r = card.getBoundingClientRect();
  const W = r.width, H = r.height;
  const scale = Math.min(4, 2048 / W);
  const cv = document.createElement('canvas');
  cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
  const ctx = cv.getContext('2d');
  ctx.scale(scale, scale);
  const rad = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 16;

  rr(ctx, 0, 0, W, H, rad); ctx.save(); ctx.clip();
  // linear-gradient(150deg, #18181D 0%, #0D0D10 55%, #09090B 100%)
  const a = (150 * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a);
  const len = Math.abs(W * dx) + Math.abs(H * dy);
  const g = ctx.createLinearGradient(W / 2 - (dx * len) / 2, H / 2 - (dy * len) / 2, W / 2 + (dx * len) / 2, H / 2 + (dy * len) / 2);
  g.addColorStop(0, '#18181D'); g.addColorStop(0.55, '#0D0D10'); g.addColorStop(1, '#09090B');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  radial(ctx, W * 0.92, H * 0.06, W * 1.1, H * 0.9, [[0, 'rgba(232,65,37,0.20)'], [0.38, 'rgba(232,65,37,0.04)'], [0.65, 'rgba(232,65,37,0)']]);
  radial(ctx, W * 0.88, H * 0.12, W * 0.65, H * 0.55, [[0, 'rgba(232,65,37,0.11)'], [0.7, 'rgba(232,65,37,0)']]);

  const skip = (el) => el.closest('.card-sheen, .card-ambient-glow, .card-rim-glint');
  for (const el of card.querySelectorAll('*')) {
    if (skip(el)) continue;
    if (el.ownerSVGElement) continue; // inside an svg: drawn with its root
    const cs = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    const x = b.left - r.left, y = b.top - r.top;
    if (el.tagName.toLowerCase() === 'svg') {
      if (!b.width) continue;
      const img = await svgImage(el, b.width, b.height);
      ctx.globalAlpha = parseFloat(cs.opacity) || 1;
      ctx.drawImage(img, x, y, b.width, b.height);
      ctx.globalAlpha = 1;
      continue;
    }
    const br = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, b.width / 2, b.height / 2);
    const bgi = cs.backgroundImage;
    if (bgi && bgi.includes('linear-gradient')) {
      const cols = bgi.match(/rgba?\([^)]+\)/g) || [];
      if (cols.length >= 2) {
        const diag = /to right bottom|to bottom right/.test(bgi);
        const lg = ctx.createLinearGradient(x, y, diag ? x + b.width : x, y + b.height);
        cols.forEach((c, i) => lg.addColorStop(i / (cols.length - 1), c));
        rr(ctx, x, y, b.width, b.height, br); ctx.fillStyle = lg; ctx.fill();
      }
    }
    if (!isClear(cs.backgroundColor)) { rr(ctx, x, y, b.width, b.height, br); ctx.fillStyle = cs.backgroundColor; ctx.fill(); }
    const bw = parseFloat(cs.borderTopWidth) || 0;
    if (bw > 0 && cs.borderTopStyle !== 'none' && !isClear(cs.borderTopColor)) {
      rr(ctx, x + bw / 2, y + bw / 2, b.width - bw, b.height - bw, Math.max(0, br - bw / 2));
      ctx.lineWidth = bw; ctx.strokeStyle = cs.borderTopColor; ctx.stroke();
    }
  }

  const tw = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = tw.nextNode())) {
    const p = n.parentElement;
    if (!p || p.closest('svg') || skip(p)) continue;
    const raw = n.nodeValue, s = raw.search(/\S/);
    if (s < 0) continue;
    const e = raw.replace(/\s+$/, '').length;
    const range = document.createRange(); range.setStart(n, s); range.setEnd(n, e);
    const rc = range.getClientRects()[0];
    if (!rc) continue;
    const cs = getComputedStyle(p);
    let txt = raw.slice(s, e).replace(/\s+/g, ' ');
    if (cs.textTransform === 'uppercase') txt = txt.toUpperCase();
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    ctx.fillStyle = cs.color;
    const m = ctx.measureText(txt);
    const asc = m.fontBoundingBoxAscent ?? parseFloat(cs.fontSize) * 0.8;
    const desc = m.fontBoundingBoxDescent ?? parseFloat(cs.fontSize) * 0.2;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(txt, rc.left - r.left, rc.top - r.top + (rc.height - (asc + desc)) / 2 + asc);
  }
  ctx.restore();
  rr(ctx, 0.5, 0.5, W - 1, H - 1, rad - 0.5);
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.stroke();
  return { canvas: cv, W, H, rad };
}

function paintBack(w, h, rad) {
  const s = 1024 / w;
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = Math.round(h * s);
  const ctx = cv.getContext('2d'); ctx.scale(s, s);
  rr(ctx, 0, 0, w, h, rad); ctx.clip();
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#141418'); g.addColorStop(1, '#0A0A0C'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 0.05; ctx.strokeStyle = '#fff';
  for (let i = 0; i < h; i += 2) { ctx.beginPath(); ctx.moveTo(0, i + 0.5); ctx.lineTo(w, i + 0.5); ctx.stroke(); }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000'; ctx.fillRect(0, h * 0.14, w, h * 0.17);
  const cx = w / 2, cy = h * 0.62, R = h * 0.16;
  ctx.lineWidth = R * 0.2; ctx.strokeStyle = '#F4F4F6'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([R * 0.46, R * 0.31]); ctx.lineWidth = R * 0.15; ctx.strokeStyle = '#E84125';
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.54, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.lineCap = 'round'; ctx.strokeStyle = '#0d0d10'; ctx.lineWidth = R * 0.5;
  ctx.beginPath(); ctx.moveTo(cx - R, cy + R); ctx.lineTo(cx + R, cy - R); ctx.stroke();
  ctx.strokeStyle = '#E84125'; ctx.lineWidth = R * 0.24;
  ctx.beginPath(); ctx.moveTo(cx - R * 0.92, cy + R * 0.92); ctx.lineTo(cx + R * 0.92, cy - R * 0.92); ctx.stroke();
  return cv;
}

function roundedShape(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function shapeGeo(shape, w, h) {
  const geo = new THREE.ShapeGeometry(shape, 16);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + w / 2) / w, (pos.getY(i) + h / 2) / h);
  return geo;
}

// ---------- scramble text for the wordmark ----------
function scrambleIn(el, final, dur) {
  const chars = '&z)!#^*0123456789AbCdEf', t0 = performance.now();
  const parts = [...el.querySelectorAll('[data-s]')];
  const step = () => {
    const k = clamp((performance.now() - t0) / dur);
    parts.forEach((p) => {
      const f = p.dataset.s;
      p.textContent = f.split('').map((c, i) => (c === ' ' || c === '/' ? c : i < k * f.length ? c : chars[(Math.random() * chars.length) | 0])).join('');
    });
    if (k < 1) requestAnimationFrame(step);
  };
  step();
}

// ---------- main ----------
async function start() {
  const overlay = document.getElementById('cc-intro');
  const heroCard = document.getElementById('hero-card');
  const canvasEl = document.createElement('canvas');
  overlay.prepend(canvasEl);

  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { api.release(300); return; }

  if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r, { once: true }));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.scrollTo(0, 0);

  const face = await paintCard(heroCard);
  const CW = 3.172, CH = (CW * face.H) / face.W, CR = (face.rad / face.W) * CW;

  const vw = () => overlay.clientWidth, vh = () => overlay.clientHeight;
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(DPR);
  renderer.setSize(vw(), vh(), false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#090909');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const FOV = 35, CAMZ = 10;
  const camera = new THREE.PerspectiveCamera(FOV, vw() / vh(), 0.1, 100);
  camera.position.set(0, 0, CAMZ);
  const visH = (z) => 2 * (CAMZ - z) * Math.tan(THREE.MathUtils.degToRad(FOV / 2));

  // lights
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));
  const key = new THREE.DirectionalLight(0xffe2d2, 1.6); key.position.set(4, 5, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0xff6a3d, 2.2); rim.position.set(-5, -2, -4); scene.add(rim);
  const core = new THREE.PointLight(0xff5a28, 30, 14, 1.6); core.position.set(0, 0, -2); scene.add(core);

  // ---- privacy rings ----
  const ringsG = new THREE.Group(); ringsG.position.z = -2; scene.add(ringsG);
  const metal = new THREE.MeshStandardMaterial({ color: 0x1b1b20, metalness: 1, roughness: 0.3, transparent: true });
  const radii = [1.55, 2.15, 2.8, 3.5, 4.25];
  const rings = radii.map((R, i) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.TorusGeometry(R, 0.05 + i * 0.008, 24, 220), metal);
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.26, 0.045), transparent: true, toneMapped: false });
    const arc = Math.PI * (1.1 + ((i * 0.37) % 0.7));
    const glow = new THREE.Mesh(new THREE.TorusGeometry(R - 0.07, 0.011, 8, 260, arc), glowMat);
    const glow2 = new THREE.Mesh(new THREE.TorusGeometry(R + 0.07, 0.007, 8, 200, Math.PI * 0.35), glowMat);
    glow2.rotation.z = Math.PI * (0.9 + i * 0.3);
    g.add(body, glow, glow2);
    g.userData = { glowMat, spin: (i % 2 ? -1 : 1) * (0.35 + i * 0.09), from: new THREE.Euler(1.2 - i * 0.35, -1.6 + i * 0.5, i * 0.8), delay: i * 0.13 };
    ringsG.add(g);
    return g;
  });
  // dashed inner ring (logo motif)
  const dash = new THREE.Group();
  for (let k = 0; k < 18; k++) {
    const seg = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.012, 6, 24, (Math.PI * 2) / 18 * 0.6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 0.22, 0.04), transparent: true, toneMapped: false }));
    seg.rotation.z = (k / 18) * Math.PI * 2; dash.add(seg);
  }
  ringsG.add(dash);

  // dust
  const N = 420, pg = new THREE.BufferGeometry(), pp = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { pp[i * 3] = (Math.random() - 0.5) * 22; pp[i * 3 + 1] = (Math.random() - 0.5) * 13; pp[i * 3 + 2] = -10 + Math.random() * 14; }
  pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xffb08a, size: 0.03, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const dust = new THREE.Points(pg, dustMat); scene.add(dust);

  // ---- card ----
  const card = new THREE.Group(); scene.add(card);
  const shape = roundedShape(CW, CH, CR);
  const faceTex = new THREE.CanvasTexture(face.canvas);
  faceTex.colorSpace = THREE.SRGBColorSpace; faceTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, toneMapped: false });
  const faceMesh = new THREE.Mesh(shapeGeo(shape, CW, CH), faceMat);
  const backTex = new THREE.CanvasTexture(paintBack(face.W, face.H, face.rad)); backTex.colorSpace = THREE.SRGBColorSpace;
  const backMat = new THREE.MeshBasicMaterial({ map: backTex, toneMapped: false });
  const backMesh = new THREE.Mesh(shapeGeo(shape, CW, CH), backMat);
  const DEPTH = 0.045;
  backMesh.rotation.y = Math.PI; backMesh.position.z = -DEPTH - 0.004;
  const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: DEPTH, bevelEnabled: false, curveSegments: 16 });
  bodyGeo.translate(0, 0, -DEPTH - 0.002);
  const capMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0f, metalness: 0.8, roughness: 0.4 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xb8461f, metalness: 1, roughness: 0.25, emissive: 0xE84125, emissiveIntensity: 0.8 });
  const bodyMesh = new THREE.Mesh(bodyGeo, [capMat, edgeMat]);
  // sweeping sheen
  const sheenMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uP: { value: -1 }, uA: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform float uP; uniform float uA; varying vec2 vUv; void main(){ float d=(vUv.x*0.8+vUv.y*0.45)-uP; float b=exp(-d*d*140.); vec3 c=mix(vec3(1.,.55,.38),vec3(1.),b); gl_FragColor=vec4(c*b*0.15*uA,1.); }',
  });
  const sheen = new THREE.Mesh(shapeGeo(shape, CW, CH), sheenMat); sheen.position.z = 0.002;
  card.add(bodyMesh, faceMesh, backMesh, sheen);
  card.visible = false;

  // ---- post ----
  const rt = new THREE.WebGLRenderTarget(vw() * DPR, vh() * DPR, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(DPR); composer.setSize(vw(), vh());
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(vw() / 2, vh() / 2), 0.9, 0.5, 0.7);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const onResize = () => {
    camera.aspect = vw() / vh(); camera.updateProjectionMatrix();
    renderer.setSize(vw(), vh(), false); composer.setSize(vw(), vh());
  };
  addEventListener('resize', onResize);

  // ---- target: where the DOM hero card sits, in world units at z = 0 ----
  const target = () => {
    const rc = heroCard.getBoundingClientRect();
    const ppu = vh() / visH(0);
    return {
      x: (rc.left + rc.width / 2 - vw() / 2) / ppu,
      y: -(rc.top + rc.height / 2 - vh() / 2) / ppu,
      s: rc.width / ppu / CW,
    };
  };
  // the "hero beat" pose in the middle of the screen
  const CZ = 1.7;
  const centerScale = () => {
    const hW = visH(CZ) * (vw() / vh());
    return Math.min(1.08, (hW * 0.74) / CW, (visH(CZ) * 0.5) / CH);
  };

  const word = overlay.querySelector('.cc-intro-word');
  const bar = overlay.querySelector('.cc-intro-bar i');
  let wordStarted = false, handed = false, released = false, stopped = false;

  const skipBtn = overlay.querySelector('.cc-intro-skip');
  const finish = (ms) => { if (released) return; released = true; api.handoff(); api.release(ms); setTimeout(stop, ms + 80); };
  api.skip = () => finish(380);
  skipBtn && skipBtn.addEventListener('click', api.skip);

  function stop() {
    if (stopped) return; stopped = true;
    removeEventListener('resize', onResize);
    renderer.setAnimationLoop(null);
    composer.dispose?.(); rt.dispose(); pmrem.dispose(); renderer.dispose();
  }

  const t0 = performance.now();
  window.__ccIntroStarted = true;
  overlay.classList.add('is-running');

  renderer.setAnimationLoop(() => {
    const t = typeof window.__ccIntroT === 'number' ? window.__ccIntroT : (performance.now() - t0) / 1000;

    // wordmark
    if (!wordStarted && t >= T.wordIn) { wordStarted = true; word.classList.add('in'); scrambleIn(word, null, 700); }
    const wo = prog(t, T.wordOut, T.wordOut + 0.4);
    word.style.opacity = wordStarted ? String(1 - wo) : '0';
    word.style.filter = `blur(${wo * 8}px)`;
    word.style.transform = `translate(-50%,-50%) scale(${1 + wo * 0.12})`;
    if (bar) bar.style.transform = `scaleX(${clamp(t / T.release)})`;

    // rings
    const handK = eInOutCubic(prog(t, T.hand, T.handEnd));
    const passK = Math.exp(-Math.pow((t - 2.75) / 0.35, 2)); // card passing through
    rings.forEach((g, i) => {
      const u = g.userData;
      const k = eOutCubic(prog(t, T.ringsIn + u.delay, T.ringsIn + u.delay + 1.35));
      g.rotation.set(u.from.x * (1 - k), u.from.y * (1 - k), u.from.z * (1 - k) + t * u.spin * (1 + passK * 1.5));
      const sc = lerp(0.35, 1, k) * (1 + passK * 0.06 * (i + 1) / 3);
      g.scale.setScalar(sc);
      const lit = k * (1 - prog(t, 3.5, 4.6) * 0.35) * (1 + passK * 0.8);
      u.glowMat.opacity = clamp(lit * (1 - handK));
      g.children[0].material.opacity = clamp(k * (1 - handK));
    });
    const dk = eOutCubic(prog(t, 0.7, 1.7));
    dash.scale.setScalar(lerp(0.2, 1, dk)); dash.rotation.z = -t * 0.9;
    dash.children.forEach((m) => (m.material.opacity = dk * (1 - prog(t, 2.2, 2.7))));
    const hWfar = visH(-4) * (vw() / vh());
    ringsG.rotation.set(lerp(0.18, 0.05, prog(t, 0, 4)), lerp(0.42, -0.25, eInOutCubic(prog(t, 0, 4.7))), 0);
    ringsG.position.set(lerp(0, vw() > vh() ? hWfar * 0.26 : 0, handK), 0, lerp(-2, -4, handK) + passK * 0.4);
    core.intensity = (18 + passK * 60) * (1 - handK) * eOutCubic(prog(t, 0.2, 1.4));
    dustMat.opacity = 0.55 * eOutCubic(prog(t, 0.2, 1.5)) * (1 - handK);
    dust.rotation.y = t * 0.02; dust.position.z = t * 0.25;

    // card
    if (t >= T.cardIn) card.visible = true;
    const fk = prog(t, T.cardIn, T.cardArrive);
    const fp = eOutExpo(fk), fr = eOutCubic(fk);
    const cs = centerScale();
    let px = 0, py = lerp(-0.15, 0, fp), pz = lerp(-17, CZ, fp);
    let rx = lerp(0.55, -0.1, fr), ry = lerp(-Math.PI * 2.6, 0.34, fr), rz = lerp(0.5, -0.05, fr), s = cs;
    if (t > T.cardArrive) {
      const hk = eInOutCubic(prog(t, T.cardArrive, T.hand));
      ry = lerp(0.34, -0.16, hk); rx = lerp(-0.1, 0.06, hk);
      py = Math.sin((t - T.cardArrive) * 2.2) * 0.04;
    }
    if (t > T.hand) {
      const tg = target();
      px = lerp(px, tg.x, handK); py = lerp(py, tg.y, handK); pz = lerp(CZ, 0, handK);
      rx = lerp(rx, 0, handK); ry = lerp(ry, 0, handK); rz = lerp(rz, 0, handK); s = lerp(cs, tg.s, handK);
    }
    card.position.set(px, py, pz); card.rotation.set(rx, ry, rz); card.scale.setScalar(s);
    edgeMat.emissiveIntensity = (1.6 + passK * 2.5) * (1 - handK);
    edgeMat.color.setHex(handK > 0.98 ? 0x111114 : 0xb8461f);
    sheenMat.uniforms.uP.value = lerp(-0.4, 1.7, eInOutCubic(prog(t, T.sheen, T.sheen + 0.85)));
    sheenMat.uniforms.uA.value = 1 - handK;

    bloom.strength = 0.9 * (1 - handK);
    const lum = lerp(0.76, 1, handK); faceMat.color.setScalar(lum); backMat.color.setScalar(lum);
    composer.render();

    if (!handed && t >= T.handEnd - 0.05) { handed = true; api.handoff(); }
    if (!released && t >= T.release) finish(T.fade);
    if (t > TOTAL + 0.3) stop();
  });
}
