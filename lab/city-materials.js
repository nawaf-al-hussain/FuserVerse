// Starfall City, shaded (fv-68).
//
// What is the game's: the submesh → material assignment of every combined
// mesh (read from the scene file by SpideyReverseEng/scripts/
// city_scene_materials.py), each material's shader name and parameters
// (lab-assets/city/materials.json), the sky cubemap and its Skybox/Cubemap
// settings (_Exposure 0.9, _Tint 0.5 → ×1.0, _Rotation 261°), the reflection
// cubemap, the room interiors shown behind windows and the directional light's
// color, intensity and orientation.
//
// What is recreation (the game's shaders are shipped only as compiled
// programs, so their exact look could not be ported): the facade pattern
// (window pitch and floor height in world space, the window rectangle, the
// hue variation per building block), the ground colors (the puddle shader's
// base color is not among its serialized properties), the fog and the ambient
// light. Each recreation is marked below with the observation that sets it.
import * as T from 'three'

const DEG = Math.PI / 180
const CITY_BASE = '/lab-assets/city/'
const MESH_OF = { city: 'Combined Mesh (root: scene)', 'city-2': 'Combined Mesh (root: scene) 2', 'city-3': 'Combined Mesh (root: scene) 3', 'city-4': 'Combined Mesh (root: scene) 4' }

const c3 = (v) => new T.Color(v[0], v[1], v[2])

// a hash → [0, 1) for vec2 / vec3 seeds
const GLSL_HASH = `
float fv_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fv_hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
// hue rotation of a color (Rodrigues rotation about the grey axis)
vec3 fv_hue(vec3 c, float a) { const vec3 k = vec3(0.57735); float ca = cos(a); return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca); }
`

// 'R-USER Games/SpiderFuser/Buildings/High' (Downtown / Highrise / Storefront)
function facadeMaterial(p, textures) {
  const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.0 })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uInterior = { value: textures.interior }
    shader.uniforms.uTint = { value: c3(p.colors._VariationTint || [1, 1, 1]) }
    shader.uniforms.uBase = { value: c3(p.colors._Color || [1, 1, 1]) }
    shader.uniforms.uGlass = { value: c3(p.colors._Color2 || [0.3, 0.69, 1]) }
    shader.uniforms.uHueRange = { value: p.floats._HueRange ?? 0.15 }
    shader.uniforms.uRooms = { value: new T.Vector4(...(p.colors._Rooms || [2, 2, 30, 0.4])) }
    shader.uniforms.uReflect = { value: p.floats._ReflectValue ?? 0.2 }
    shader.uniforms.uRefl = { value: textures.refl }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNor;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNor = normalize(mat3(modelMatrix) * objectNormal);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos; varying vec3 vWNor;
uniform sampler2D uInterior; uniform samplerCube uRefl; uniform vec3 uTint, uBase, uGlass; uniform float uHueRange, uReflect; uniform vec4 uRooms;
${GLSL_HASH}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 N = normalize(vWNor);
  float wall = 1.0 - smoothstep(0.35, 0.65, abs(N.y));          // 1 on a vertical facade, 0 on a roof/ledge
  float u = mix(vWPos.x, vWPos.z, step(abs(N.z), abs(N.x)));      // metres along the facade
  float v = vWPos.y;
  // RECREATION of the window grid: _Rooms.w (0.4) is the window fraction of a
  // cell; the pitch (3.2 m × 3.0 m floor) is observed, not serialized
  vec2 g = vec2(u / 3.2, v / 3.0);
  vec2 cell = floor(g), f = fract(g);
  float fr = uRooms.w;
  float win = step(0.5 - fr * 0.62, f.x) * step(f.x, 0.5 + fr * 0.62) * step(0.5 - fr * 0.8, f.y) * step(f.y, 0.5 + fr * 0.8);
  win *= wall * step(39.6, v);                                     // none at street level
  // per-building hue variation (RECREATION: the block hash stands in for the
  // game's per-object variation; _HueRange is the serialized spread)
  float h = fv_hash(floor(vWPos.xz / 11.0) + floor(vWPos.y / 70.0));
  vec3 base = fv_hue(uBase * uTint, (h - 0.5) * 2.0 * uHueRange * 6.2832);
  // the room behind a window: one of the atlas interiors, shifted by the view
  // for depth (the game uses interior mapping against _RoomTex)
  vec3 V = normalize(cameraPosition - vWPos);
  float side = step(abs(N.z), abs(N.x));
  vec2 into = mix(V.xz, V.zx, side) * 0.18;
  vec2 ruv = fract(g * 0.5 + h) * 0.5 + vec2(step(0.5, fv_hash(cell + 7.0)), step(0.5, fv_hash(cell + 3.0))) * 0.5;
  vec3 room = texture2D(uInterior, clamp(ruv + into, 0.0, 1.0)).rgb;
  // glass: the room seen through the game's reflection cubemap (_Cube, blended by
  // _ReflectValue) with the _Color2 tint; stronger at grazing angles
  vec3 refl = textureCube(uRefl, reflect(-V, N)).rgb;
  vec3 glass = mix(room * 0.9, refl, uReflect + 0.3 * pow(1.0 - max(dot(N, V), 0.0), 3.0)) + uGlass * 0.08;
  diffuseColor.rgb = mix(base, glass, win);
}`)
  }
  m.customProgramCacheKey = () => 'fv-facade'
  return m
}

// 'Custom/RotateUVs' (Fan)
function fanMaterial(p, textures) {
  const m = new T.MeshStandardMaterial({ map: textures.fan, color: c3(p.colors._Color || [0.5, 0.5, 0.5]), roughness: 0.6, metalness: 0.3, transparent: true })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSpin = { value: 0 }
    m.userData.shader = shader
    shader.uniforms.uSpeed = { value: (p.floats._RotationSpeed || 150) * DEG }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSpin, uSpeed;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n{ float a = uSpin * uSpeed; float c = cos(a), s = sin(a); vMapUv = mat2(c, -s, s, c) * (vMapUv - 0.5) + 0.5; }')
  }
  m.customProgramCacheKey = () => 'fv-fan'
  return m
}

export async function shadeCity(scene, parts, { base = CITY_BASE } = {}) {
  const data = await (await fetch(base + 'materials.json')).json()
  // --- sky: Skybox/Cubemap with the game's `Sunny` cubemap
  const sky = await new T.CubeTextureLoader().setPath(base + 'sky/').loadAsync(['sunny-0.jpg', 'sunny-1.jpg', 'sunny-2.jpg', 'sunny-3.jpg', 'sunny-4.jpg', 'sunny-5.jpg'])
  sky.colorSpace = T.SRGBColorSpace
  scene.background = sky
  scene.backgroundRotation = new T.Euler(0, 261 * DEG, 0)
  scene.backgroundIntensity = 0.9
  const env = await new T.CubeTextureLoader().setPath(base + 'env/').loadAsync(['ref-0.jpg', 'ref-1.jpg', 'ref-2.jpg', 'ref-3.jpg', 'ref-4.jpg', 'ref-5.jpg'])
  env.colorSpace = T.SRGBColorSpace
  // the reflection cubemap is sampled by the facade shader only: a full
  // image-based-lighting pass costs several times the frame on weak GPUs
  // RECREATION: distance haze the color of the sky's horizon (RenderSettings
  // were not in the exported set)
  scene.fog = new T.Fog(0xb9c0cc, 160, 1100)

  // --- light: the scene's directional light (color, intensity, orientation)
  const L = data.lights[1] || data.lights[0]
  const q = new T.Quaternion(L.rotation[0], L.rotation[1], L.rotation[2], L.rotation[3])
  const dir = new T.Vector3(0, 0, 1).applyQuaternion(q)
  const sun = new T.DirectionalLight(c3(L.color), L.intensity * 1.4)
  sun.position.copy(dir).multiplyScalar(-300).add(new T.Vector3(413, 40, -795))
  sun.target.position.set(413, 40, -795)
  scene.add(sun, sun.target)
  // RECREATION: the sky's own color as the ambient fill
  const hemi = new T.HemisphereLight(0x9fb3d6, 0x8f8a82, 0.75)
  scene.add(hemi)

  // --- textures
  const load = (url) => new T.TextureLoader().loadAsync(url).then((t) => { t.colorSpace = T.SRGBColorSpace; return t })
  const textures = { interior: await load(base + 'tex/interior.jpg'), fan: await load(base + 'tex/fan.jpg'), refl: env }
  textures.interior.wrapS = textures.interior.wrapT = T.ClampToEdgeWrapping

  // --- one material per named material, from its parameters
  const P = data.materials
  const ground = (rgb, rough = 0.9) => new T.MeshStandardMaterial({ color: c3(rgb), roughness: rough, metalness: 0 })
  const mats = {
    // RECREATION: the puddle shader's asphalt tone is observed from the game's
    // screenshots (its _Color is white with 0 alpha — a mask, not a tint)
    Asphalt: ground([0.27, 0.28, 0.30]),
    Pavement: ground(P.Pavement.colors._Color.slice(0, 3).map((v) => v * 0.92)),
    Floor: ground(P.Floor.colors._FloorColor.slice(0, 3)),
    Roof: ground(P.Roof.colors._Color.slice(0, 3), 0.8),
    Props: ground(P.Props.colors._Color.slice(0, 3).map((v, i) => v * P.Props.colors._VariationTint[i]), 0.7),
    Downtown: facadeMaterial(P.Downtown, textures),
    Highrise: facadeMaterial(P.Highrise, textures),
    Storefront: facadeMaterial(P.Storefront, textures),
    Fan: fanMaterial(P.Fan, textures),
  }
  // the ground beyond the loaded block: the game's streets continue into other
  // chunks that are not extracted; the lab extends the street level instead of
  // leaving the block floating
  const far = new T.Mesh(new T.PlaneGeometry(4000, 4000), mats.Asphalt)
  far.rotation.x = -Math.PI / 2
  far.position.set(413, 38.72, -795)
  far.name = 'street-beyond'
  scene.add(far)
  const byName = {}
  for (const part of parts) {
    const slots = data.slots[MESH_OF[part.name] || MESH_OF[part.name.replace(/_[0-9]+$/, '')]]
    // GLTFLoader nests a multi-primitive mesh one level down: scene → mesh group → one Mesh per primitive
    const meshGroup = part.children.find((o) => o.children.some((c) => c.isMesh)) || part
    const children = meshGroup.children.filter((o) => o.isMesh)
    children.forEach((o, i) => {
      const name = slots && slots[String(i)]
      const m = name && mats[name]
      if (!m) return
      o.material = m
      o.geometry.computeBoundingSphere()
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals()
      byName[name] = (byName[name] || 0) + 1
    })
  }
  return {
    materials: byName,
    update(dt) { const s = mats.Fan.userData.shader; if (s) s.uniforms.uSpin.value = (s.uniforms.uSpin.value + dt) % 1000 },
  }
}
