#include "common/scene.wgsl"

// Reef sharks. Not in the original. Where each is and how it heads comes from the page (life/shark.ts); how it
// swims is worked out here: the whole body swinging from side to side in a wave that grows to the tail, the head
// answering the other way, the tail fin trailing, the body bent into a turn. The mesh tells each vertex whether
// it is on a fin (1) or the tail fin (2), how far out along it, and how much of the tail fin's own swing moves
// it. The numbers below are that file's, and a test holds them equal.
//
// And the nurse sharks asleep on the sand (life/nurse.ts), which are sculpted to the same length from other
// numbers: an animal whose own number is 1 or more is one of those. It lies curled as it is told to, only its
// tail sways, and its gills work.
const LENGTH = 1.63; // from the snout to the tip of the tail, metres
const NOSE = .76; // where the snout is along z
const STOCK = vec3f(0., 0., -.5); // what the tail fin swings about
const EYE = vec3f(.074, .024, .585);
const GILLS = vec2f(.37, .03); // where the first gill slit is along z, and how far apart they are
const NURSE_EYE = vec3f(.106, .022, .6); // a nurse shark's: small, and far out on its broad head

struct SharkVertex {
  @location(0) position: vec3f, // x to its right, y up, z the way it swims
  @location(1) normal: vec4f,
  @location(2) rig: vec4u, // 1 a fin, 2 the tail fin; how far out along it, in 255ths; how much the tail's swing moves it; -
  // per animal
  @location(3) place: vec4f, // where it is, and its size
  @location(4) heading: vec4f, // the way it swims, and how far it is rolled
  @location(5) motion: vec4f, // the tail's beat, how it is bent into a turn, how hard it swims, a number of its own
}
// how far a nurse shark's gills are open: they pump water over them where a swimming shark has no need to
fn pump(seed: f32) -> f32 { return .5 + .5 * sin(frame.time * 2.4 + seed * 23.); }
struct SharkVarying {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) local: vec3f, // as sculpted: what is drawn on it stays put as it moves
  @location(3) bindNormal: vec3f,
  @location(4) limb: vec2f, // on a fin (1) or not (0), and how far out along it
  @location(5) @interpolate(flat) seed: f32,
}

fn yaw(p: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }

// How it swims. A shark's stroke is from side to side: a wave runs back along it, least a fifth of the way
// along, where it pivots, a little at the head, which swings against it, and all of it at the tail.
const REACH = .21; // how far the tail swings either way at an easy pace, metres
const LAG = 4.4; // how much later in the stroke the tail is than the head, radians
const BEND = .34; // how far the ends of it are carried into a turn, metres, at the sharpest
// the share of the tail's swing at a place along it (0 at the snout, 1 at the tail's tip), and how that changes along it
fn swing(u: f32) -> f32 { return .13 - .56 * u + 1.43 * u * u; }
fn swingSlope(u: f32) -> f32 { return -.56 + 2.86 * u; }

@vertex
fn sharkVertex(v: SharkVertex) -> SharkVarying {
  var o: SharkVarying;
  let T = normalize(v.heading.xyz);
  var S = normalize(cross(vec3f(0., 1., 0.), T)); var Up = cross(T, S);
  let lean = v.heading.w;
  let S2 = S * cos(lean) + Up * sin(lean); Up = Up * cos(lean) - S * sin(lean); S = S2;
  let beat = v.motion.x; let turn = v.motion.y; let effort = v.motion.z;
  var l = v.position; var n = v.normal.xyz;
  let nurse = step(1., v.motion.w);
  // (its gills: the sides of the head behind the eye swell and fall)
  l.x += sign(l.x) * nurse * .011 * pump(v.motion.w) * smoothRamp(.2, .3, l.z) * smoothRamp(.5, .4, l.z) * smoothRamp(.04, .09, abs(l.x)) * f32(v.rig.x == 0u);
  if (v.rig.x == 2u) {
    // the tail fin trails: it is turned against the water as the stock carries it across
    let trail = .5 * effort * cos(beat - LAG + .6) * f32(v.rig.z) / 255.;
    l = STOCK + yaw(l - STOCK, trail); n = yaw(n, trail);
  }
  // The spine bends. Each slice of it swings a little after the slice ahead of it, and stands square to the line
  // through the animal there. On top of the stroke, both ends are carried into the turn it is making.
  let u = (NOSE - l.z) / LENGTH;
  let wave = beat - LAG * u;
  // (one that lies on the sand keeps its head still: only the hind half of it sways)
  let far = REACH * effort * swing(u) * mix(1., smoothRamp(.42, .85, u), nurse);
  let into = u - .36;
  let across = far * sin(wave) + BEND * turn * into * into * 4.;
  let slope = -(REACH * effort * swingSlope(u) * sin(wave) - far * LAG * cos(wave) + BEND * turn * into * 8.) / LENGTH;
  let tilt = atan(slope);
  l = vec3f(across + l.x * cos(tilt), l.y, l.z - l.x * sin(tilt));
  n = yaw(n, tilt);
  let world = v.place.xyz + (S * l.x + Up * l.y + T * l.z) * v.place.w;
  o.clip = frame.viewProj * vec4f(world, 1.); o.world = world; o.normal = S * n.x + Up * n.y + T * n.z;
  o.local = v.position; o.bindNormal = v.normal.xyz; o.seed = v.motion.w;
  o.limb = vec2f(f32(v.rig.x > 0u), f32(v.rig.y) / 255.);
  return o;
}

@fragment
fn sharkFragment(v: SharkVarying) -> @location(0) vec4f {
  let l = v.local; let ax = abs(l.x);
  let dist = length(v.world - frame.camPos);
  let caustic = caustics(v.world, dist);
  let mottle = textureSample(detailTexture, repeatSampler, l.zy * 1.1 + l.x * .6 + v.seed);
  let fine = textureSample(detailTexture, repeatSampler, l.zx * 7. + l.y * 4.);
  let fin = v.limb.x; let tip = v.limb.y * fin;

  // ---- what it is: bronze-grey above and white below, the line between them sharp and low on the flank; from
  // behind the pectoral fins a pale wedge runs back along the flank into the grey, as a blacktip's does
  let line = -.022 - .03 * smoothRamp(.3, .6, l.z) + (mottle.r - .5) * .012;
  let below = smoothRamp(line + .012, line - .012, l.y) * (1. - fin);
  let wedge = smoothRamp(.03, .006, abs(l.y - (.012 + (l.z - .05) * .06))) * smoothRamp(.16, -.02, l.z) * smoothRamp(-.42, -.2, l.z) * (1. - fin);
  let grey = vec3f(.15, .128, .1) * (.8 + .4 * mottle.g) * (.9 + .2 * fine.b);
  let white = vec3f(.62, .63, .6);
  var skin = mix(grey, white, max(below, wedge * .75));
  // the fins are the colour of the back, paler underneath; their tips are black, with a pale band under the black
  skin = mix(skin, white * .8, fin * smoothRamp(.2, -.5, v.bindNormal.y) * .5);
  skin = mix(skin, white, smoothRamp(.16, .04, abs(tip - .58)) * .55);
  skin = mix(skin, vec3f(.008), smoothRamp(.66, .8, tip + (mottle.b - .5) * .1));
  // a nurse shark is the colour of wet sand all over: tawny above with darker clouding, paler under the chin
  // and the belly with no line between, its fins a little darker at the edge
  let nurse = step(1., v.seed);
  let tawny = mix(vec3f(.3, .19, .085), vec3f(.4, .285, .14), mottle.g) * (.86 + .28 * fine.b) * (1. - .3 * smoothRamp(.45, .7, mottle.r));
  var sandy = mix(tawny, vec3f(.5, .43, .32), smoothRamp(.01, -.09, l.y) * (1. - fin) * .8);
  sandy *= 1. - .3 * smoothRamp(.55, .95, tip);
  skin = mix(skin, sandy, nurse);
  // five gill slits before the pectoral fin (a nurse shark's open and close as it pumps)
  let gill = (GILLS.x - l.z) / GILLS.y;
  let slit = smoothRamp(.2, .07, abs(fract(gill + .5) - .5)) * step(-.5, gill) * step(gill, 4.5)
    * smoothRamp(mix(.062, .026, nurse), mix(.03, .012, nurse), abs(l.y - mix(.012, -.012, nurse))) * step(.05, ax) * (1. - fin);
  skin *= 1. - mix(.7, .2 + .4 * pump(v.seed), nurse) * slit;
  // the eye: round and black, in a pale ring (a nurse shark's is small and pale-rimmed)
  let toEye = length(vec3f(ax, l.yz) - mix(EYE, NURSE_EYE, nurse)) * mix(1., 1.9, nurse);
  let eye = smoothRamp(.017, .012, toEye);
  let albedo = mix(mix(skin, mix(white * .9, skin * 1.5, nurse), smoothRamp(.026, .019, toEye) * .35), vec3f(.004), eye);

  // ---- and how it is lit
  let L = frame.sunDir; let V = normalize(frame.camPos - v.world);
  let n = normalize(v.normal + (vec3f(fine.r, fine.g, fine.b) - .5) * .08);
  let zone = zoneAt(v.world); let around = volume(v.world);
  let sun = sunlight(v.world.y, zone) * shadow4(v.world + n * .15);
  let ndv = clamp01(dot(n, V));
  let fillNormal = vec3f(n.x, abs(n.y) * .55 + .25, n.z);
  let sky = ambient(v.world, vec3f(0., 1., 0.), around.g, zone);
  var c = albedo * (sun * clamp01(dot(n, L)) * (.3 + caustic) + ambient(v.world, fillNormal, around.g, zone) * 1.15 + sideGlow(v.world, n, 1., zone) * .8);
  // a shark's skin is matt: a broad dull shine from the sun, and the sky caught where it curves away
  c += sun * pow(clamp01(dot(n, normalize(V + L))), 22.) * .1 * (.3 + caustic) * (1. + 8. * eye);
  c += albedo * sky * caustic * .4 * smoothRamp(.2, -.4, n.y) + sky * pow(1. - ndv, 3.) * .22;
  c += albedo * lampLight(v.world, n) * 1.4;
  return hdrOutput(applyFog(c, v.world, zone));
}
