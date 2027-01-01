// Shared uniforms + shader patches. Every lit material goes through enhance() so that fog, sun shadows,
// cloud shadows, wetness and night lighting stay consistent across the whole world.
import * as THREE from 'three';
import { TEX, CUT } from './textures.js';
import { WB, SDF, SDFW, SDFH, tidalFlat, SDFC } from './geo.js';

const blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); blank.needsUpdate = true;
export const U = {
  uTime: { value: 0 }, uNight: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 },
  uSkyA: { value: blank }, uSkyB: { value: blank }, uSkyMix: { value: 0 },
  uFogDen: { value: 0.00006 }, uFogB: { value: 1 / 700 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
  uNoise: { value: blank }, uCloudSh: { value: new THREE.Vector4(0, 0, 0, 1 / 5200) },
  uLampCol: { value: new THREE.Color(1.5, 1.02, 0.58) },
  uAlb: { value: null }, uNrm: { value: null }, uCutA: { value: null }, uCutN: { value: null },
  uWind: { value: 0.5 }, uCabin: { value: 0 },
};

const SKYFN = /* glsl */ `
uniform sampler2D uSkyA; uniform sampler2D uSkyB; uniform float uSkyMix; uniform float uFogDen; uniform float uFogB;
vec2 skyUV(vec3 d){ return vec2(atan(d.z,d.x)*0.15915494+0.5, sqrt(asin(clamp(d.y,0.,1.))/1.5707963)); }
vec4 skyLod(vec3 d,float lod){ vec2 u=skyUV(d); u.y=clamp(u.y,.004,.996); return mix(textureLod(uSkyA,u,lod),textureLod(uSkyB,u,lod),uSkyMix); }
float fogAmount(vec3 dir,float len){
  float k=dir.y*uFogB, t=uFogDen*exp(-max(cameraPosition.y,0.)*uFogB);
  t*= abs(k*len)<1e-3 ? len : (1.-exp(-clamp(k*len,-4.,50.)))/k;
  return 1.-exp(-t);
}
vec3 fogColorFor(vec3 dir){ return skyLod(normalize(vec3(dir.x,max(dir.y,0.)*.6+.03,dir.z)),4.5).rgb; }
`;
export const SKY_GLSL = SKYFN;

// --------------------------------------------------------------- global chunk overrides
const SC = THREE.ShaderChunk;
SC.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vFogView;\n#endif`;
SC.fog_vertex = `#ifdef USE_FOG\n vFogView = mvPosition.xyz;\n#endif`;
SC.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vFogView;\n${SKYFN}\n#endif`;
SC.fog_fragment = `#ifdef USE_FOG
  { vec3 fd=(vec4(vFogView,0.)*viewMatrix).xyz; float fl=length(fd); fd/=fl; float ff=fogAmount(fd,fl);
  #ifdef FOG_ADD
    gl_FragColor.rgb*=1.-ff;
  #else
    gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColorFor(fd),ff);
  #endif
  }
#endif`;
{
  const src = SC.lights_fragment_begin, a = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'), b = src.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  SC.lights_fragment_begin = src.slice(0, a) + /* glsl */ `
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  DirectionalLight directionalLight = directionalLights[ 0 ];
  getDirectionalLightInfo( directionalLight, directLight );
  float sunVis = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  if ( receiveShadow ) {
    vec3 sc0 = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w;
    float se = max( abs( sc0.x - .5 ), abs( sc0.y - .5 ) );
    float w0 = 1. - smoothstep( .42, .49, se );
    float s0 = 1., s1 = 1.;
    if ( w0 > 0. ) s0 = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, 1., directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
    if ( w0 < 1. ) s1 = getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, 1., directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] );
    sunVis = mix( s1, s0, w0 );
  }
  #endif
  #ifdef ENH
    vec3 wpL = cameraPosition + ( vec4( geometryPosition, 0. ) * viewMatrix ).xyz;
    sunVis *= 1. - uCloudSh.z * smoothstep( .45, .7, texture2D( uNoise, wpL.xz * uCloudSh.w + uCloudSh.xy ).r );
  #endif
  directLight.color *= sunVis;
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #ifdef LEAF
    float back = saturate( .55 - .45 * dot( geometryNormal, directLight.direction ) );
    float vs = pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 4. );
    reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * vec3( 1., 1.06, .5 ) * RECIPROCAL_PI * back * ( .2 + .7 * vs ) * vLeaf;
  #endif
#endif
` + src.slice(b);
}

const ENV_PARS = /* glsl */ `
#define ENH
uniform sampler2D uNoise; uniform vec4 uCloudSh; uniform float uNight; uniform float uWet; uniform float uTime; uniform vec3 uLampCol;
`;
const SHARED = ['uTime', 'uNight', 'uWet', 'uRain', 'uSkyA', 'uSkyB', 'uSkyMix', 'uFogDen', 'uFogB', 'uSunDir', 'uSunCol', 'uNoise', 'uCloudSh', 'uLampCol', 'uAlb', 'uNrm', 'uCutA', 'uCutN', 'uWind'];
let keyN = 0;
/** Adds the shared environment to a material. `patch(shader)` may customise further. */
export function enhance(mat, patch, key) {
  const k = key || `enh${keyN++}`;
  mat.onBeforeCompile = (sh) => {
    for (const u of SHARED) sh.uniforms[u] = U[u];
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${ENV_PARS}`);
    if (patch) patch(sh);
  };
  mat.customProgramCacheKey = () => k;
  return mat;
}

// --------------------------------------------------------------- the array-textured "surface" material
const WORLD_FRAG = /* glsl */ `
  vec3 wP = cameraPosition + ( vec4( -vViewPosition, 0. ) * viewMatrix ).xyz;
  vec3 wN = normalize( ( vec4( normalize( vNormal ), 0. ) * viewMatrix ).xyz );
  float mac = texture2D( uNoise, wP.xz * .011 + wP.y * .013 ).r * .55 + texture2D( uNoise, wP.xz * .0023 + .3 ).g * .45;
`;
const WET_FRAG = /* glsl */ `
  float puddle = 0.;
  if ( uWet > .01 ) {
    float up = smoothstep( .55, .95, wN.y );
    float pn = texture2D( uNoise, wP.xz * .037 ).g;
    puddle = uWet * up * smoothstep( .6, .74, pn + ( 1. - hgt ) * .12 ) * PUDDLE * .55;
    diffuseColor.rgb *= 1. - uWet * ( .12 + .36 * up );
    roughnessFactor = mix( roughnessFactor, min( roughnessFactor, .34 ), uWet * ( .25 + .5 * up ) );
    roughnessFactor = mix( roughnessFactor, .04, puddle );
  }
`;
function surfacePatch({ cut = false, sway = false, anim = '' } = {}) {
  return (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aTint; attribute vec4 aData; varying vec2 vTUv; flat varying float vLayer; varying vec3 vTint; varying vec3 vMisc;
uniform float uTime; uniform float uWind; ${cut ? 'varying float vLeaf;' : ''}
#ifdef USE_INSTANCING
  #ifdef INST_TINT
  attribute vec3 iTint;
  #endif
#endif`)
      .replace('#include <uv_vertex>', `vTUv = uv; vLayer = aData.x; vTint = aTint.rgb * aTint.rgb; vMisc = vec3( aData.y, aData.z, aData.w ) / 255.;
#if defined( USE_INSTANCING ) && defined( INST_TINT )
  vTint = mix( vTint, vTint * iTint, aTint.a );
#endif
${cut ? 'vLeaf = aTint.a;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${sway ? `{ float amt = aData.w / 255.; vec3 wo = ( modelMatrix * vec4( position, 1. ) ).xyz;
  #ifdef USE_INSTANCING
    wo = ( modelMatrix * instanceMatrix * vec4( position, 1. ) ).xyz;
  #endif
  float g = .5 + .5 * sin( uTime * .6 + wo.x * .02 + wo.z * .013 );
  transformed.x += amt * uWind * ( sin( uTime * 1.7 + wo.x * .31 + wo.y * .2 ) * .12 + sin( uTime * 4.3 + wo.z * 1.3 + wo.y ) * .035 + g * .12 );
  transformed.z += amt * uWind * ( cos( uTime * 1.4 + wo.z * .27 ) * .1 + sin( uTime * 5.1 + wo.x * 1.7 ) * .03 ); }` : ''}${anim}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
#define PUDDLE ${cut ? '0.' : '1.'}
uniform highp sampler2DArray ${cut ? 'uCutA' : 'uAlb'}; uniform highp sampler2DArray ${cut ? 'uCutN' : 'uNrm'};
varying vec2 vTUv; flat varying float vLayer; varying vec3 vTint; varying vec3 vMisc; ${cut ? 'varying float vLeaf;' : ''}`)
      .replace('#include <map_fragment>', `
  vec4 tA = texture( ${cut ? 'uCutA' : 'uAlb'}, vec3( vTUv, vLayer ) ); vec4 tN = texture( ${cut ? 'uCutN' : 'uNrm'}, vec3( vTUv, vLayer ) );
${WORLD_FRAG}
  float hgt = tN.a; float glassM = ${cut ? '0.' : 'tA.a'};
  ${cut ? `{ vec2 ts = vec2( textureSize( uCutA, 0 ).xy ); vec2 dx = dFdx( vTUv * ts ), dy = dFdy( vTUv * ts ); float ml = max( 0., .5 * log2( max( dot( dx, dx ), dot( dy, dy ) ) ) );
    float al = tA.a * ( 1. + min( ml, 2. ) * .17 ); float far = ${sway ? 'smoothstep( .9, 2.6, ml )' : '0.'}; vec2 hq = floor( vTUv * ts * exp2( - floor( ml + .35 ) ) ); float hh = fract( sin( dot( hq, vec2( 12.9898, 78.233 ) ) + vLayer * 3.1 ) * 43758.5453 );
    
    #ifdef ALPHA_TO_COVERAGE
    diffuseColor.a = mix( clamp( ( al - .5 ) / max( fwidth( al ), .0001 ) + .5, 0., 1. ), clamp( ( tA.a - .30 ) * 1.9 + ( hh - .5 ) * 1.25 + .5, 0., 1. ), far ); if ( diffuseColor.a < .02 ) discard;
    #else
    if ( mix( al, tA.a + ( hh - .5 ) * .6 + .15, far ) < .5 ) discard;
    #endif
  }` : ''}
  ${cut ? '' : `if ( abs( vLayer - ${TEX.sand}. ) < .5 ) diffuseColor.rgb *= mix( vec3( 1. ), vec3( .52, .5, .5 ), smoothstep( .9, .1, wP.y ) );`}
  diffuseColor.rgb *= tA.rgb * mix( vTint, vec3( 1. ), glassM ) * mix( 1., .62 + .76 * mac, ${cut ? '.9' : '.8'} );
  ${cut ? '' : `{ float vert = 1. - smoothstep( .2, .6, abs( wN.y ) ); float al2 = abs( wN.x ) > abs( wN.z ) ? wP.z : wP.x; float gs = texture2D( uNoise, vec2( al2 * .13, wP.y * .035 + al2 * .003 ) ).b * .6 + texture2D( uNoise, vec2( al2 * .043, wP.y * .05 ) ).g * .4; diffuseColor.rgb *= 1. - vert * ( 1. - glassM ) * .15 * smoothstep( .45, .85, gs ) * vec3( .9, 1., 1.15 ); diffuseColor.rgb *= mix( vec3( 1. ), vec3( .8, .78, .72 ), vert * ( 1. - smoothstep( .6, 1., vMisc.y ) ) * .5 ); }`}`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * tN.b;\n${WET_FRAG}`)
      .replace('#include <normal_fragment_maps>', `
  { vec3 mN = vec3( tN.xy * 2. - 1., 0. ); mN.xy *= 1. - puddle; mN.z = sqrt( max( .05, 1. - dot( mN.xy, mN.xy ) ) );
    vec3 q0 = dFdx( -vViewPosition ), q1 = dFdy( -vViewPosition ); vec2 st0 = dFdx( vTUv ), st1 = dFdy( vTUv );
    vec3 N = normal, q1p = cross( q1, N ), q0p = cross( N, q0 ); vec3 T = q1p * st0.x + q0p * st1.x, B = q1p * st0.y + q0p * st1.y;
    float det = max( dot( T, T ), dot( B, B ) ); float sc = det == 0. ? 0. : inversesqrt( det );
    normal = normalize( T * sc * mN.x + B * sc * mN.y + N * mN.z ); }`)
      .replace('#include <emissivemap_fragment>', `
  totalEmissiveRadiance += diffuseColor.rgb * uLampCol * vMisc.x * uNight;
  ${cut ? '' : `if ( uNight > .01 && glassM > .4 ) {
    vec2 cell = floor( vTUv + .0001 ); float hh = fract( sin( dot( cell + floor( vMisc.z * 255. + .5 ) * 1.37, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
    float on = step( hh, .46 ); vec3 lc = mix( vec3( 1., .58, .24 ), vec3( .82, .92, 1. ), step( .72, fract( hh * 17.31 ) ) );
    totalEmissiveRadiance += lc * on * uNight * smoothstep( .4, .9, glassM ) * ( .22 + dot( tA.rgb, vec3( 2.6 ) ) ) * ( .5 + .9 * fract( hh * 91.7 ) );
  }`}`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  material.specularColor = mix( material.specularColor, vec3( .13, .15, .17 ), glassM );`)
      .replace('#include <aomap_fragment>', `
  { float ao = vMisc.y * mix( 1., hgt, .7 ); reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao;
    reflectedLight.directDiffuse *= mix( 1., hgt, .55 ); }`);
  };
}

const M = {};
export function buildMaterials(q) {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  M.surface = enhance(std({ roughness: 1 }), surfacePatch(), 'surface');
  M.surface2 = enhance(std({ roughness: 1, side: THREE.DoubleSide }), surfacePatch(), 'surface2');
  M.surfaceInst = enhance(std({ roughness: 1 }), surfacePatch(), 'surfaceInst'); M.surfaceInst.defines = { ...M.surfaceInst.defines, INST_TINT: '' };
  const cutBase = { roughness: 1, side: THREE.DoubleSide, alphaToCoverage: q.msaa > 0 };
  M.cut = enhance(std(cutBase), surfacePatch({ cut: true }), 'cut');
  M.leaf = enhance(std(cutBase), surfacePatch({ cut: true, sway: true }), 'leaf');
  for (const m of [M.cut, M.leaf]) { m.defines = { ...m.defines, LEAF: '' }; if (q.msaa > 0) m.defines.ALPHA_TO_COVERAGE = ''; }

  // depth material for cut-outs so that foliage casts leafy shadows
  const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  dm.onBeforeCompile = (sh) => {
    sh.uniforms.uCutA = U.uCutA;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aData; varying vec2 vTUv; flat varying float vLayer;').replace('#include <uv_vertex>', 'vTUv = uv; vLayer = aData.x;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform highp sampler2DArray uCutA; varying vec2 vTUv; flat varying float vLayer;').replace('#include <map_fragment>', 'if ( texture( uCutA, vec3( vTUv, vLayer ) ).a < .42 ) discard;');
  };
  dm.customProgramCacheKey = () => 'cutdepth';
  M.cutDepth = dm;

  M.terrain = enhance(std({ roughness: 1 }), (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSplat; attribute float aLat; varying vec4 vSplat; varying float vLat;')
      .replace('#include <uv_vertex>', 'vSplat = aSplat; vLat = aLat;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
#define PUDDLE .6
uniform highp sampler2DArray uAlb; uniform highp sampler2DArray uNrm; varying vec4 vSplat; varying float vLat;
float h21( vec2 p ){ return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }`)
      .replace('#include <map_fragment>', `
  if ( vLat < 36.5 ) discard;
${WORLD_FRAG}
  float vd = length( vViewPosition ), farw = smoothstep( 25., 160., vd );
  vec2 q = wP.xz; vec4 sw = vSplat; float sws = sw.x + sw.y + sw.z + sw.w, base = smoothstep( .2, .5, 1. - sws + ( texture2D( uNoise, q * .03 ).g - .5 ) * .16 ); sw *= ( 1. - base ) / max( sws, .001 );
  #define LAY( L, S ) mix( texture( uAlb, vec3( q / S, L ) ).rgb, texture( uAlb, vec3( q / ( S * 7.3 ) + .37, L ) ).rgb, .3 + .5 * farw )
  vec3 grassC = LAY( ${TEX.grass}., 3. );
  vec2 fq = vec2( q.x * .94 + q.y * .34, -q.x * .34 + q.y * .94 ) / vec2( 170., 120. ); vec2 fc = floor( fq ); float fh = h21( fc );
  vec3 heath = mix( vec3( .8, .78, .62 ), vec3( 1.06, 1.04, 1. ), mac ); vec3 farmC = texture( uAlb, vec3( ( fh > .5 ? fq.yx * 5. : fq * 7. ), ${TEX.farm}. ) ).rgb;
  farmC = mix( farmC, grassC, .45 ); farmC *= fh < .16 ? vec3( 1.7, 1.42, 1.1 ) : fh < .26 ? vec3( 1.1, .86, .74 ) : mix( vec3( .8, .92, .82 ), vec3( 1.12, 1.12, .92 ), fract( fh * 7. ) );
  vec3 sandC = LAY( ${TEX.sand}., 5. ); 
  vec2 rq = abs( wN.x ) > abs( wN.z ) ? wP.zy : wP.xy; if ( wN.y > .8 ) rq = wP.xz;
  vec3 rockC = mix( texture( uAlb, vec3( rq / 7., ${TEX.rock}. ) ).rgb, texture( uAlb, vec3( rq / 31., ${TEX.rock}. ) ).rgb, .5 );
  vec3 urbC = LAY( ${TEX.asphalt}., 4. ) * 1.25; { vec2 ub = abs( fract( vec2( q.x * .92 + q.y * .39, -q.x * .39 + q.y * .92 ) / vec2( 74., 46. ) ) - .5 ) * vec2( 74., 46. ); float road = 1. - smoothstep( 4.2, 4.8, min( 37. - ub.x, 23. - ub.y ) ), path = 1. - smoothstep( 7., 7.5, min( 37. - ub.x, 23. - ub.y ) ); vec3 yard = mix( LAY( ${TEX.gravel}., 3. ) * 1.2, grassC, smoothstep( .45, .55, mac ) ); urbC = mix( mix( yard, LAY( ${TEX.paving}., 3. ) * 1.05, path ), urbC * .8, road ); }
  // wet sand close to the tide line
  float tide = smoothstep( .9, .1, wP.y ); sandC *= mix( vec3( 1. ), vec3( .52, .5, .5 ), tide );
  vec3 col = grassC * sw.x + farmC * sw.y + sandC * sw.z + rockC * sw.w + urbC * base;
  diffuseColor.rgb *= col * ( .55 + .9 * mac ) * mix( vec3( 1. ), heath, sw.x );
  vec4 tN = texture( uNrm, vec3( sw.w > .5 ? rq / 7. : q / 3., sw.w > .5 ? ${TEX.rock}. : sw.z > .5 ? ${TEX.sand}. : ${TEX.grass}. ) ); float hgt = tN.a;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix( .95, .2, sw.z * tide );\n${WET_FRAG}`)
      .replace('#include <normal_fragment_maps>', `{ vec3 wn2 = normalize( wN + vec3( tN.x * 2. - 1., 0., -( tN.y * 2. - 1. ) ) * .8 * ( 1. - farw ) * ( 1. - puddle ) ); normal = normalize( ( viewMatrix * vec4( wn2, 0. ) ).xyz ); }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uLampCol * uNight * base * .12;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= mix( 1., hgt, .6 );');
  }, 'terrain');

  // train paint / generic solid materials
  M.paint = enhance(std({ vertexColors: true, roughness: 0.28, metalness: 0.05 }), null, 'paint');
  M.matte = enhance(std({ vertexColors: true, roughness: 0.8, metalness: 0.0 }), null, 'matte');
  M.metal = enhance(std({ vertexColors: true, roughness: 0.4, metalness: 0.75 }), null, 'metal');
  M.glass = enhance(std({ color: 0x0c1214, roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.42, depthWrite: false }), (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor = vec3( .12 );')
      .replace('#include <opaque_fragment>', 'diffuseColor.a = clamp( diffuseColor.a + dot( totalSpecular, vec3( .33 ) ), 0., 1. );\n#include <opaque_fragment>');
  }, 'glass');

  // architectural glass built with MB (array-surface attributes are ignored)
  M.glassArr = enhance(std({ color: 0x9fb4b8, roughness: 0.05, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }), (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor = vec3( .1 );')
      .replace('#include <opaque_fragment>', 'diffuseColor.a = clamp( diffuseColor.a + dot( totalSpecular, vec3( .33 ) ), 0., 1. );\n#include <opaque_fragment>');
  }, 'glassarr');

  // camera-facing wires: never thinner than a pixel, fade instead of aliasing
  M.wire = new THREE.ShaderMaterial({
    uniforms: { uRes: { value: new THREE.Vector2(1920, 1080) }, uSkyA: U.uSkyA, uSkyB: U.uSkyB, uSkyMix: U.uSkyMix, uFogDen: U.uFogDen, uFogB: U.uFogB, uWireCol: { value: new THREE.Color(0.03, 0.03, 0.032) } },
    vertexShader: /* glsl */ `attribute vec3 iA; attribute vec3 iB; attribute float iW; uniform vec2 uRes; varying float vA; varying vec3 vW;
      void main(){ vec3 a=( modelMatrix*vec4(iA,1.) ).xyz, b=( modelMatrix*vec4(iB,1.) ).xyz; vec3 p=mix(a,b,position.y); vW=p; vec4 c=projectionMatrix*viewMatrix*vec4(p,1.);
      vec4 ca=projectionMatrix*viewMatrix*vec4(a,1.), cb=projectionMatrix*viewMatrix*vec4(b,1.);
      float nz=.3; if(ca.w<nz){ ca=mix(ca,cb,clamp((nz-ca.w)/(cb.w-ca.w+1e-5),0.,1.)); } if(cb.w<nz){ cb=mix(cb,ca,clamp((nz-cb.w)/(ca.w-cb.w+1e-5),0.,1.)); }
      c=mix(ca,cb,position.y); vec2 sa=ca.xy/ca.w*uRes, sb=cb.xy/cb.w*uRes, d=sb-sa; float l=length(d); d=l>1e-4?d/l:vec2(1.,0.); vec2 n=vec2(-d.y,d.x);
      float px=iW*projectionMatrix[1][1]*uRes.y/c.w; float w=max(px,1.1); vA=clamp(px/w,.0,1.); c.xy+=n*position.x*w/uRes*c.w; gl_Position=c; }`,
    fragmentShader: /* glsl */ `precision highp float; varying float vA; varying vec3 vW; uniform vec3 uWireCol; ${SKYFN}
      void main(){ vec3 d=vW-cameraPosition; float l=length(d); d/=l; float f=fogAmount(d,l); gl_FragColor=vec4(mix(uWireCol*(.3+2.5*fogColorFor(vec3(0.,1.,0.))),fogColorFor(d),f),sqrt(vA)*.95); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });

  // additive glows (lamp heads, signal lights, light pools)
  M.glow = new THREE.ShaderMaterial({
    uniforms: { uNight: U.uNight, uFogDen: U.uFogDen, uFogB: U.uFogB, uSkyA: U.uSkyA, uSkyB: U.uSkyB, uSkyMix: U.uSkyMix },
    vertexShader: `attribute vec4 aCol; varying vec4 vC; varying vec2 vU; varying vec3 vW; void main(){ vC=aCol; vU=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `precision highp float; varying vec4 vC; varying vec2 vU; varying vec3 vW; uniform float uNight; ${SKYFN}
      void main(){ vec2 p=vU*2.-1.; float r=dot(p,p); float a=exp(-r*3.2)-.04; if(a<=0.) discard; vec3 d=vW-cameraPosition; float l=length(d); gl_FragColor=vec4(vC.rgb*a*vC.a*uNight*(1.-fogAmount(d/l,l)),1.); }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  return M;
}
export { M };

// --------------------------------------------------------------- water
export function buildWater(waterN) {
  const W = SDFW, H = SDFH, d = new Uint8Array(W * H * 2);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const o = j * W + i, s = SDF[o];
    d[o * 2] = Math.max(0, Math.min(255, 128 + s * 0.5));
    d[o * 2 + 1] = s < 40 ? tidalFlat(WB.x0 + i * SDFC, WB.z0 + j * SDFC) * 255 : 0;
  }
  const bed = new THREE.DataTexture(d, W, H, THREE.RGFormat); bed.minFilter = bed.magFilter = THREE.LinearFilter; bed.unpackAlignment = 1; bed.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uBed: { value: bed }, uWN: { value: waterN }, uTime: U.uTime, uSkyA: U.uSkyA, uSkyB: U.uSkyB, uSkyMix: U.uSkyMix, uFogDen: U.uFogDen, uFogB: U.uFogB, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uNoise: U.uNoise, uWind: U.uWind, uNight: U.uNight, uRain: U.uRain, uCloudSh: U.uCloudSh,
      uWB: { value: new THREE.Vector4(WB.x0 - SDFC / 2, WB.z0 - SDFC / 2, W * SDFC, H * SDFC) } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `precision highp float; varying vec3 vW; uniform sampler2D uBed; uniform sampler2D uWN; uniform sampler2D uNoise; uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec4 uWB; uniform float uWind; uniform float uNight; uniform float uRain; uniform vec4 uCloudSh; ${SKYFN}
    void main(){
      vec2 p=vW.xz; vec3 V=cameraPosition-vW; float dist=length(V); V/=dist;
      vec2 bd=texture2D(uBed,(p-uWB.xy)/uWB.zw).rg; float sd=(bd.r*255.-128.)*2.; if(sd>24.) discard;
      float riv=smoothstep(500.,100.,p.x)*step(-250.,p.y)*step(p.y,1200.); float calm=max(smoothstep(-90.,-10.,sd),riv);
      vec2 w1=vec2(.8,.6), w2=vec2(-.5,.86); float t=uTime;
      vec3 a=texture2D(uWN,p*.0095+w1*t*.011).xyz, b=texture2D(uWN,p*.031+w2*t*.021).xyz, c=texture2D(uWN,p*.113-w1*t*.055).xyz, e=texture2D(uWN,p.yx*.0021+w2*t*.0031).xyz;
      float nearw=1.-smoothstep(60.,700.,dist);
      vec2 n=(a.xy-.5)*.75+(b.xy-.5)*.7+(c.xy-.5)*.5*nearw+(e.xy-.5)*.5; n*=(.12+.3*uWind)*mix(1.,.45,calm);
      n/=1.+dist*.00035;
      vec3 N=normalize(vec3(n.x,1.,n.y));
      vec3 R=reflect(-V,N); R.y=abs(R.y)+.01; float lod=1.5+2.*uWind+smoothstep(100.,2500.,dist)*1.5;
      vec3 sky=skyLod(normalize(R),lod).rgb;
      float F=.02+.98*pow(1.-max(dot(N,V),0.),5.); F=mix(F,.55*F+.12,smoothstep(300.,4000.,dist));
      vec3 amb=skyLod(vec3(0.,1.,0.),6.).rgb; float sunUp=max(uSunDir.y,0.);
      vec3 lit=amb*1.1+uSunCol*sunUp*.16;
      float flat_=bd.g; float depth=max(0.,-sd)*mix(.07,.006,flat_)+.05;
      vec3 deep=vec3(.012,.05,.062), shal=vec3(.07,.17,.15), sand=vec3(.3,.25,.17);
      vec3 body=mix(sand,shal,1.-exp(-depth*1.6)); body=mix(body,deep,1.-exp(-depth*.32)); body*=lit;
      vec3 col=mix(body,sky,F);
      vec3 Hv=normalize(V+uSunDir); float nh=max(dot(N,Hv),0.); float cs=1.-uCloudSh.z*smoothstep(.45,.7,texture2D(uNoise,p*uCloudSh.w+uCloudSh.xy).r);
      float g=pow(nh,900.)*16.+pow(nh,160.)*1.1; float spark=smoothstep(.5,.8,c.z)*.8+.5;
      col+=uSunCol*g*spark*.55*cs*step(0.,uSunDir.y);
      // breaking waves & foam along the shore
      float shore=-sd; float wn=texture2D(uNoise,p*.02).g; float ph=shore*.2+wn*5.+t*.55; float band=smoothstep(.86,1.,sin(ph))*exp(-shore*.055)*step(0.,shore);
      float ft=texture2D(uNoise,p*.11+vec2(t*.012,0.)).b*texture2D(uNoise,p*.37-vec2(0.,t*.02)).a; float foam=band*smoothstep(.16,.42,ft)*1.3+smoothstep(7.,0.,shore)*smoothstep(.2,.45,ft)*.8;
      foam*=1.-.9*riv; foam+=smoothstep(.34,.52,length(a.xy-.5)+length(b.xy-.5))*smoothstep(.35,1.,uWind)*.7*smoothstep(.15,.4,ft)*nearw*(1.-riv);
      col=mix(col,(amb*1.5+uSunCol*sunUp*.3)*.85,clamp(foam,0.,.9));
      float alpha=smoothstep(0.,.35,depth-.02)*.35+.65; alpha=mix(alpha,1.,smoothstep(.2,1.2,depth));
      col+=vec3(1.,.55,.22)*uNight*.012*smoothstep(-400.,0.,sd);
      float ff=fogAmount(-V,dist); col=mix(col,fogColorFor(-V),ff);
      gl_FragColor=vec4(col,max(alpha,ff));
    }`,
    transparent: true, depthWrite: true,
  });
  const g = new THREE.PlaneGeometry(90000, 90000, 60, 60); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 2; m.position.y = 0;
  return m;
}
export const LAYER_OF = TEX, CUT_OF = CUT;
