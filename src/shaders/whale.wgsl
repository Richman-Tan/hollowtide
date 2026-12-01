#include "common/scene.wgsl"

// A humpback whale and her calf. Not in the original. Where she is and how she heads comes from the page
// (life/whale.ts: she is not always here); how she moves is worked out here: a wave down the spine that grows
// towards the tail, the flukes following it, the long fins sculling. The mesh tells each vertex whether a long
// fin (1) or the flukes (2) move it, and how much. The numbers below are that file's, and a test holds them equal.
const SHOULDER = vec3f(1.2, -.8, 2.3); // what a long fin turns about (x mirrored for the left one)
const STOCK = vec3f(0., .05, -5.25); // and the flukes
const EYE = vec3f(1.13, -.42, 4.25);

struct WhaleVertex {
  @location(0) position: vec3f, // x to her right, y up, z the way she swims
  @location(1) normal: vec4f,
  @location(2) rig: vec4u, // 1 a long fin, 2 the flukes; -; how much, in 255ths; -
  // per animal
  @location(3) place: vec4f, // where she is, and her size (1: thirteen metres)
  @location(4) heading: vec4f, // the way she swims, and how far she is rolled
  @location(5) motion: vec4f, // the tail's beat, how hard, the fins' beat, a seed
}
struct WhaleVarying {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) local: vec3f, // as sculpted: what is drawn on her stays put as she moves
  @location(3) bindNormal: vec3f,
  @location(4) fin: f32,
  @location(5) @interpolate(flat) seed: f32,
}

fn pitch(p: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }
fn roll(p: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(p.x * c - p.y * s, p.x * s + p.y * c, p.z); }

@vertex
fn whaleVertex(v: WhaleVertex) -> WhaleVarying {
  var o: WhaleVarying;
  let T = normalize(v.heading.xyz);
  var S = normalize(cross(vec3f(0., 1., 0.), T)); var Up = cross(T, S);
  let lean = v.heading.w;
  let S2 = S * cos(lean) + Up * sin(lean); Up = Up * cos(lean) - S * sin(lean); S = S2;
  let beat = v.motion.x; let effort = v.motion.y; let share = f32(v.rig.z) / 255.;
  var l = v.position; var n = v.normal.xyz;
  // the spine: nothing ahead of the shoulders, most at the flukes, each part a little after the one before it
  let back = clamp01((2. - l.z) / 8.5);
  let swing = .9 * back * back * effort;
  let wave = beat - back * 2.5;
  if (v.rig.x == 2u) {
    // the flukes lead the stroke: turned against the water at each end of the beat
    let turn = .55 * effort * cos(wave) * share;
    l = STOCK + pitch(l - STOCK, turn); n = pitch(n, turn);
  } else if (v.rig.x == 1u) {
    // a long fin sculls: up and down from the shoulder, more towards the tip, and swept a little
    let side = select(-1., 1., l.x > 0.);
    let pivot = SHOULDER * vec3f(side, 1., 1.);
    let lift = (.2 * sin(v.motion.z + share) + .08) * share * side;
    l = pivot + roll(l - pivot, lift); n = roll(n, lift);
  }
  l.y += swing * sin(wave) - .16 * effort * sin(beat + .9);
  // the surface leans as the spine does (the slope of the line above)
  let slope = -(1.8 * back * effort * sin(wave) - 2.5 * swing * cos(wave)) / 8.5;
  n = normalize(vec3f(n.x, n.y - slope * n.z, n.z + slope * n.y));
  let world = v.place.xyz + (S * l.x + Up * l.y + T * l.z) * v.place.w;
  o.clip = frame.viewProj * vec4f(world, 1.); o.world = world; o.normal = S * n.x + Up * n.y + T * n.z;
  o.local = v.position; o.bindNormal = v.normal.xyz; o.fin = f32(v.rig.x == 1u) * share; o.seed = v.motion.w;
  return o;
}

@fragment
fn whaleFragment(v: WhaleVarying) -> @location(0) vec4f {
  let dist = length(v.world - frame.camPos);
  let caustic = caustics(v.world, dist);
  let mottle = textureSample(detailTexture, repeatSampler, v.local.zy * .21 + v.local.x * .13 + v.seed);
  let fine = textureSample(detailTexture, repeatSampler, v.local.zx * 1.3 + v.local.y * .7);
  let n = normalize(v.normal + (vec3f(fine.r, fine.g, fine.b) - .5) * .16);
  let L = frame.sunDir; let V = normalize(frame.camPos - v.world);
  let zone = zoneAt(v.world); let around = volume(v.world);

  // slate above, pale below, the line between them ragged; the throat in long pleats
  let below = smoothRamp(.12, -.55, v.bindNormal.y + (mottle.r - .5) * .2 - smoothRamp(1., 5.5, v.local.z) * .25);
  var skin = mix(vec3f(.04, .055, .075) * (.7 + .6 * mottle.g), vec3f(.52, .55, .55) * (.8 + .2 * mottle.b), below);
  let throat = smoothRamp(-.2, -.8, v.local.y) * smoothRamp(-.6, .8, v.local.z) * (1. - v.fin);
  let pleat = abs(fract(v.local.x * 3.4 + .5) - .5);
  skin *= 1. - .45 * throat * smoothRamp(.16, .04, pleat);
  // the long fins are white, as a humpback's are, grey along the leading edge and where they join her
  skin = mix(skin, vec3f(.6, .63, .64) * (.72 + .28 * mottle.a), smoothRamp(.1, .6, v.fin) * (.55 + .45 * smoothRamp(.3, .7, mottle.r)));
  // scars and barnacles: pale flecks, more of them about the head and the edges of the fins
  skin = mix(skin, vec3f(.5, .5, .46), smoothRamp(.74, .82, fine.a) * (.25 + .5 * smoothRamp(2., 5.5, v.local.z)));
  let eye = smoothRamp(.13, .09, length(vec3f(abs(v.local.x), v.local.yz) - EYE));
  let albedo = mix(skin, vec3f(.006), eye);

  let sun = sunlight(v.world.y, zone) * shadow4(v.world + n * .4);
  let ndv = clamp01(dot(n, V));
  let fillNormal = vec3f(n.x, abs(n.y) * .55 + .25, n.z);
  let sky = ambient(v.world, vec3f(0., 1., 0.), around.g, zone);
  var c = albedo * (sun * clamp01(dot(n, L)) * (.3 + caustic) + ambient(v.world, fillNormal, around.g, zone) * 1.1 + sideGlow(v.world, n, 1., zone) * .8);
  // wet skin: a broad shine from the sun, and the sky caught where she curves away
  c += sun * pow(clamp01(dot(n, normalize(V + L))), 38.) * .16 * (.3 + caustic) * (1. + 5. * eye);
  c += albedo * sky * caustic * .4 * smoothRamp(.2, -.4, n.y) + sky * pow(1. - ndv, 3.) * .3;
  c += albedo * lampLight(v.world, n) * 1.4;
  return hdrOutput(applyFog(c, v.world, zone));
}
