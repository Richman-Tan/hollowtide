#include "common/scene.wgsl"

// A humpback whale and her calf. Not in the original. Where she is and how she heads comes from the page
// (life/whale.ts: she is not always here); how she moves is worked out here: her spine bending to a stroke
// that runs back along it, the flukes turned against the water, the long fins sculling. The mesh tells each vertex whether a long
// fin (1) or the flukes (2) move it, and how much. The numbers below are that file's, and a test holds them equal.
const SHOULDER = vec3f(1.25, -.95, 2.3); // what a long fin turns about (x mirrored for the left one)
const STOCK = vec3f(0., .02, -5.45); // and the flukes
const EYE = vec3f(1.36, -.5, 3.2);
// the line of her mouth: where it begins at the snout, over how long it runs, its height there, how far it
// falls, and how late (life/whale.ts sculpts a ledge along the same line)
const MOUTH = array<f32, 5>(6.1, 2.7, .06, .72, 2.6);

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
  @location(4) limb: vec2f, // how far out along a long fin, and along the flukes (0: not on one)
  @location(5) @interpolate(flat) seed: f32, // 0 her, 1 her calf
}

fn pitch(p: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }
fn roll(p: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(p.x * c - p.y * s, p.x * s + p.y * c, p.z); }
fn yaw(p: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }

// How she swims. A whale's stroke is up and down: a wave runs back along her spine, hardly there a quarter of the
// way along her, where she pivots, a little at the head, which nods against it, and all of it at the flukes.
const LENGTH = 13.1; // from her snout to the tips of her flukes, metres
const REACH = 1.45; // how far the flukes swing either way, at an easy stroke
const LAG = 2.1; // how much later in the stroke the tail is than the head, radians
// the share of the tail's swing at a place along her (0 at the snout, 1 at the flukes), and how that changes along her
fn swing(u: f32) -> f32 { return .22 - 1.113 * u + 1.893 * u * u; }
fn swingSlope(u: f32) -> f32 { return -1.113 + 3.786 * u; }

@vertex
fn whaleVertex(v: WhaleVertex) -> WhaleVarying {
  var o: WhaleVarying;
  let T = normalize(v.heading.xyz);
  var S = normalize(cross(vec3f(0., 1., 0.), T)); var Up = cross(T, S);
  let lean = v.heading.w;
  let S2 = S * cos(lean) + Up * sin(lean); Up = Up * cos(lean) - S * sin(lean); S = S2;
  let beat = v.motion.x; let effort = v.motion.y; let share = f32(v.rig.z) / 255.;
  var l = v.position; var n = v.normal.xyz;
  if (v.rig.x == 2u) {
    // the flukes are turned against the water: tips trailing as the tail comes down, and as it goes up
    let turn = .6 * effort * cos(beat - LAG + .35) * share;
    l = STOCK + pitch(l - STOCK, turn); n = pitch(n, turn);
  } else if (v.rig.x == 1u) {
    // a long fin sculls from the shoulder, the tip following the root, and sweeps forward and back as it does
    let side = select(-1., 1., l.x > 0.);
    let pivot = SHOULDER * vec3f(side, 1., 1.);
    let stroke = v.motion.z - 1.1 * share + side * .4;
    let lift = (.36 * sin(stroke) + .1) * share * side;
    let sweep = .22 * sin(stroke + 1.3) * share * side;
    l = pivot + yaw(roll(l - pivot, lift), sweep); n = yaw(roll(n, lift), sweep);
  }
  // The spine bends. Each slice of her rises and falls a little after the slice ahead of it, and stands square
  // to the line through her there, so she curves like one animal and is not sheared like a pack of cards.
  let u = (6.2 - l.z) / LENGTH;
  let wave = beat - LAG * u;
  let far = REACH * effort * swing(u);
  let tilt = atan(-(REACH * effort * swingSlope(u) * sin(wave) - far * LAG * cos(wave)) / LENGTH);
  l = vec3f(l.x, far * sin(wave) + l.y * cos(tilt), l.z - l.y * sin(tilt));
  n = pitch(n, -tilt);
  let world = v.place.xyz + (S * l.x + Up * l.y + T * l.z) * v.place.w;
  o.clip = frame.viewProj * vec4f(world, 1.); o.world = world; o.normal = S * n.x + Up * n.y + T * n.z;
  o.local = v.position; o.bindNormal = v.normal.xyz; o.seed = v.motion.w;
  o.limb = vec2f(f32(v.rig.x == 1u), f32(v.rig.x == 2u)) * share;
  return o;
}

@fragment
fn whaleFragment(v: WhaleVarying) -> @location(0) vec4f {
  let l = v.local; let ax = abs(l.x);
  let dist = length(v.world - frame.camPos);
  let caustic = caustics(v.world, dist);
  let mottle = textureSample(detailTexture, repeatSampler, l.zy * .19 + l.x * .11 + v.seed);
  let fine = textureSample(detailTexture, repeatSampler, l.zx * 1.3 + l.y * .7);
  // long scratches, lying along her: every whale carries the marks of what it has brushed past
  let scratch = textureSample(detailTexture, repeatSampler, vec2f(l.z * .045 + l.y * .6, l.y * 2.3 + l.x * 1.7)).g;
  let fin = v.limb.x; let tail = v.limb.y; let trunk = 1. - step(.001, fin + tail);

  // ---- what is drawn on her
  let head = smoothRamp(3.3, 3.9, l.z) * trunk;
  let mouth = -MOUTH[2] - MOUTH[3] * pow(clamp01((MOUTH[0] - l.z) / MOUTH[1]), MOUTH[4]);
  let side = smoothRamp(.2, .45, ax);
  let lip = smoothRamp(.07, .012, abs(l.y - mouth)) * head * side;
  // the knobs of a humpback's head: rows of them along the top of the snout, and one along the lower jaw
  let row = l.x / .36;
  let top = vec2f(fract(row + .5) - .5, fract(l.z / .33 + .5 * floor(row + .5)) - .5) * vec2f(.36, .33);
  let chin = vec2f(fract(l.z / .34) - .5, 0.) * .34 + vec2f(0., l.y - mouth + .2);
  let knob = head * max(
    smoothRamp(.1, .03, length(top)) * smoothRamp(.3, .6, v.bindNormal.y) * smoothRamp(3.9, 4.3, l.z),
    smoothRamp(.095, .03, length(chin)) * side * smoothRamp(5.9, 5.5, l.z));
  // the pleats of her throat: they fan out from under the chin and run back to the navel
  let round = atan2(l.x, .35 - l.y);
  let pleat = abs(fract(round * 7.2 + .5) - .5);
  let throat = trunk * smoothRamp(mouth - .08, mouth - .3, l.y) * smoothRamp(.3, 1.4, l.z) * smoothRamp(6.15, 5.6, l.z)
    * smoothRamp(1.5, 1.2, abs(round));
  let groove = throat * smoothRamp(.17, .03, pleat);
  // what stands out or lies in is seen by the way it catches the light
  // (not where she is seen edge on, nor by more than a surface can lean: there the slopes of it are all noise)
  let L = frame.sunDir; let V = normalize(frame.camPos - v.world);
  let relief = knob * .9 - groove * .6 - lip;
  var lean = (frame.right * dpdx(relief) + frame.up * dpdy(relief)) * dist * 1.2 * smoothRamp(.15, .5, dot(normalize(v.normal), V));
  lean /= max(1., length(lean) / .45);
  let n = normalize(v.normal + lean + (vec3f(fine.r, fine.g, fine.b) - .5) * .1);
  let zone = zoneAt(v.world); let around = volume(v.world);

  // ---- her colours: slate above and white below, the line between them low on her flank and ragged
  let edge = -.42 - .3 * head + smoothRamp(-1., -4.5, l.z) * .5 + (mottle.r - .5) * .34;
  let below = smoothRamp(edge + .14, edge - .1, l.y) * trunk;
  let slate = vec3f(.034, .044, .058) * (.82 + .36 * mottle.g);
  let white = vec3f(.58, .61, .6) * (.84 + .16 * mottle.b);
  var skin = mix(slate, white, below);
  skin *= 1. - .5 * groove;
  // the long fins are white, as a humpback's are, slate where they join her; the flukes white underneath
  skin = mix(skin, white, smoothRamp(.08, .5, fin) * (.6 + .4 * smoothRamp(.25, .6, mottle.r)));
  skin = mix(skin, white * (.7 + .3 * mottle.a), tail * smoothRamp(-.15, -.6, v.bindNormal.y) * smoothRamp(.35, .6, mottle.r + tail * .3));
  // scratches and barnacles: pale lines along her, pale flecks about the knobs, the chin and the fins' edges
  skin = mix(skin, vec3f(.3, .32, .33), smoothRamp(.86, .92, scratch) * (1. - below) * .3 * (1. - v.seed));
  skin = mix(skin, vec3f(.5, .5, .46), max(smoothRamp(.74, .82, fine.a) * (.2 + .4 * head + .3 * fin), knob * .3));
  skin *= 1. - .82 * lip;
  // her calf is paler and unmarked
  skin = mix(skin, skin * 1.5 + .03, v.seed * .5);
  let toEye = length(vec3f(ax, l.yz) - EYE);
  let eye = smoothRamp(.1, .07, toEye);
  let albedo = mix(skin * (1. - .4 * smoothRamp(.22, .1, toEye)), vec3f(.006), eye);

  // ---- and how she is lit. The shadows of the rock and the kelp are taken from a few places round the point:
  // on something her size, sharp ones read as spots on her hide.
  let at = v.world + n * .4; const SOFT = 1.7;
  let shade = (shadow4(at + vec3f(SOFT, 0., 0.)) + shadow4(at - vec3f(SOFT, 0., 0.)) + shadow4(at + vec3f(0., 0., SOFT)) + shadow4(at - vec3f(0., 0., SOFT))) * .25;
  let sun = sunlight(v.world.y, zone) * mix(1., shade, .75);
  let ndv = clamp01(dot(n, V));
  let fillNormal = vec3f(n.x, abs(n.y) * .55 + .25, n.z);
  let sky = ambient(v.world, vec3f(0., 1., 0.), around.g, zone);
  var c = albedo * (sun * clamp01(dot(n, L)) * (.3 + caustic) + ambient(v.world, fillNormal, around.g, zone) * 1.1 + sideGlow(v.world, n, 1., zone) * .8);
  // wet skin: a broad shine from the sun, and the sky caught where she curves away
  c += sun * pow(clamp01(dot(n, normalize(V + L))), 38.) * .16 * (.3 + caustic) * (1. + 6. * eye);
  c += albedo * sky * caustic * .4 * smoothRamp(.2, -.4, n.y) + sky * pow(1. - ndv, 3.) * .3;
  c += albedo * lampLight(v.world, n) * 1.4;
  return hdrOutput(applyFog(c, v.world, zone));
}
