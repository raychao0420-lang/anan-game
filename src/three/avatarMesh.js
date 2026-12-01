// 安安的 3D 化身：跟寵物（petMesh.js）走同一套「賽璐璐卡通＋黑色描邊」風格，
// 用基本幾何體程式化組出來，不需要準備模型檔。這樣捏臉／捏身材只是改參數，
// 不用重新建模——跟寵物進化換色是同一個道理。
//
// 可調參數（AvatarCreatorScreen 的滑桿／色票都是在改這個 config）：
//   skin       膚色（hex）
//   height     身高倍率（0.85~1.15）
//   build      體型胖瘦倍率（0.85~1.15，只影響軀幹／四肢粗細，不影響身高）
//   hairStyle  'long' | 'short' | 'ponytail' | 'twintails'
//   hairColor  髮色（hex）
//   outfitColor 上衣顏色（hex）
//   skirtColor 裙子顏色（hex，跟上衣分開一件事——參考皮克敏webapp的Mii，上衣/裙子本來就不同色）
//   shoeColor  鞋子顏色（hex）
//
// ⚠️ 預設長髮：使用者偏好安安的造型一律是長髮（見 [[user_anan]] 記憶），
//    這裡只是「可以自訂」，不是把長髮拿掉——DEFAULT_CONFIG 仍然是長髮。
import * as THREE from 'three'

const BASE = 0.62   // 跟 petMesh.js 的 BASE 對齊，同一個房間裡身高比例才合理

export const DEFAULT_AVATAR = {
  skin: '#FFD9B5',
  height: 1,
  build: 1,
  hairStyle: 'long',
  hairColor: '#3B2A1E',
  eyeStyle: 'round',
  outfitColor: '#FF8FA3',
  skirtColor: '#7B6FCB',
  shoeColor: '#5A4632',
  accessories: { head: null, face: null, neck: null },
}

// ── 跟 petMesh.js 相同手法的小工具（各自獨立一份，避免把 avatar 耦合進寵物的 EVO 系統）──
const GRADIENT = (() => {
  // 暗部調亮一點（80→120）：原本跟寵物共用的暗部數值在安安臉上顯得暗沉悶悶的，
  // 這裡是獨立一份貼圖，調亮不會影響寵物
  const tex = new THREE.DataTexture(new Uint8Array([120, 185, 255]), 3, 1, THREE.RedFormat)
  tex.minFilter = tex.magFilter = THREE.NearestFilter
  tex.needsUpdate = true
  return tex
})()
const shared = (m) => { m.userData.shared = true; return m }
const matCache = new Map()
// emissive 給一個保底亮度：toon 材質在背光/陰影面只靠環境光，angle 不好或描邊疊起來的地方
// 容易暗到看起來像黑的——膚色反覆被說偏暗偏黑，這裡直接用 emissive 墊一層膚色自己的亮度，
// 不管光線角度或描邊怎麼疊，膚色都不會死黑下去（其他部位沒加，維持原本的光影層次）
const toon = (color, emissive = 0) => {
  const key = `${color}|${emissive}`
  if (!matCache.has(key)) {
    const m = new THREE.MeshToonMaterial({ color, gradientMap: GRADIENT })
    if (emissive > 0) { m.emissive = new THREE.Color(color); m.emissiveIntensity = emissive }
    matCache.set(key, shared(m))
  }
  return matCache.get(key)
}
const OUTLINE_MAT = shared(new THREE.MeshBasicMaterial({ color: 0x2a1e14, side: THREE.BackSide }))
const EYE_HILIGHT = shared(new THREE.MeshBasicMaterial({ color: 0xffffff }))
const blushMat = shared(new THREE.MeshBasicMaterial({ color: 0xff9db0, transparent: true, opacity: 0.5 }))

const ball = (r, s = 14) => new THREE.SphereGeometry(r, s, Math.max(8, s - 4))
const capsule = (r, len, s = 10) => new THREE.CapsuleGeometry(r, len, 3, s)

// 顏色加深/加亮：用來從衣服色自動算出領口／滾邊／蝴蝶結的搭配色，
// 不用在 config 裡多開欄位——跟其他可愛風遊戲（動森、Toca）常見的「主色＋滾邊色」穿搭同一招。
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  const t = amt < 0 ? 0 : 255
  const k = Math.min(1, Math.abs(amt))
  const mix = (v) => Math.round(v + (t - v) * k)
  return `#${((1 << 24) + (mix(r) << 16) + (mix(g) << 8) + mix(b)).toString(16).slice(1)}`
}

function put(parent, geo, material, x, y, z, scale, rot) {
  const m = new THREE.Mesh(geo, material)
  m.position.set(x, y, z)
  if (scale) m.scale.set(scale[0], scale[1], scale[2])
  if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0)
  parent.add(m)
  return m
}

// OUTLINE_W 是「固定世界單位」的黑邊厚度，對手腳這種細長的小零件來說，半徑 r 很小，
// 1+OUTLINE_W/r 這個比例會爆大——黑邊佔掉整條手臂/小腿一大截，看起來膚色就會偏暗偏黑。
// 跟寵物用的粗短肢體不一樣，安安是細手細腳，這裡數值調小一點，並加一個上限封頂，
// 避免鼻子這種極小的零件（半徑更小）黑邊比例失控整顆變黑球
const OUTLINE_W = 0.009
function outline(mesh, thickness = 1.07) {
  const o = new THREE.Mesh(mesh.geometry, OUTLINE_MAT)
  const geo = mesh.geometry
  if (!geo.boundingSphere) geo.computeBoundingSphere()
  const r = geo.boundingSphere.radius * Math.max(mesh.scale.x, mesh.scale.y, mesh.scale.z)
  o.scale.setScalar(Math.min(1.3, Math.max(thickness, 1 + OUTLINE_W / Math.max(r, 0.02))))
  o.position.copy(mesh.position)
  o.rotation.copy(mesh.rotation)
  o.scale.multiply(mesh.scale)
  mesh.parent.add(o)
  return o
}

// 斑塊／臉貼片：跟 petMesh.js 的 patch() 一樣，貼在球面上的一小片球殼。
// phi=π/2 是正前方（+z）、theta 從 0（頭頂）到 π（下巴）。
function patch(parent, r, mat, phi, phiLen, theta, thetaLen, cx = 0, cy = 0, cz = 0) {
  const geo = new THREE.SphereGeometry(r * 1.015, 16, 12, phi - phiLen / 2, phiLen, theta - thetaLen / 2, thetaLen)
  const m = new THREE.Mesh(geo, mat)
  m.position.set(cx, cy, cz)
  parent.add(m)
  return m
}
const FRONT = Math.PI / 2

export function buildAvatar(config = {}) {
  const c = { ...DEFAULT_AVATAR, ...config }
  const s = BASE * (c.height ?? 1)
  const build = c.build ?? 1

  const g = new THREE.Group()
  g.userData.pick = { type: 'avatar', id: 'anan' }
  const parts = { legs: [] }
  g.userData.parts = parts

  const mSkin = toon(c.skin, 0.22)
  const mHair = toon(c.hairColor)
  const mOutfit = toon(c.outfitColor)
  const mSkirt = toon(c.skirtColor)
  const mShoe = toon(c.shoeColor)

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(s * 0.46, 18),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false })
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.01
  g.add(shadow)
  parts.shadow = shadow

  const body = new THREE.Group()
  g.add(body)
  parts.body = body

  // ── 腿：故意縮短（跟寵物一樣「大頭短腿」才可愛，不要畫成寫實比例的人）──
  // 原本用膠囊（整條粗細一樣），跟手臂改之前一樣是根圓柱——改成上粗下細的錐度圓柱
  // （大腿根部粗、腳踝細），銜接裙子那端再補一顆球蓋住圓柱平的切面，參考皮克敏的腿有自然的錐形
  const legR = s * 0.09 * build
  const legLen = s * 0.26
  const legY = legLen * 0.5 + legR
  for (const sx of [-1, 1]) {
    const legTopR = legR * 1.15, legBotR = legR * 0.78
    const legH = legLen * 0.62
    const leg = put(body, new THREE.CylinderGeometry(legTopR, legBotR, legH, 12, 1), mSkin,
      sx * s * 0.095, legY, 0)
    outline(leg, 1.08)
    parts.legs.push(leg)
    put(body, ball(legTopR * 0.9, 10), mSkin, sx * s * 0.095, legY + legH * 0.5, 0)
    // 鞋子：腳掌貼地的小橢圓＋一條深色鞋帶橫條，看起來才像「一雙鞋」不是一個色塊
    put(body, ball(legR * 1.3, 10), mShoe, sx * s * 0.095, s * 0.035, s * 0.04, [1.2, 0.68, 1.4])
    put(body, new THREE.BoxGeometry(legR * 2, legR * 0.32, legR * 0.7), toon(shade(c.shoeColor, -0.3)),
      sx * s * 0.095, s * 0.058, s * 0.07)
  }

  // ── 軀幹（裙裝一體成形：上半身膠囊＋裙擺是加大的下半段，同一塊顏色就不用拼接）──
  // 軀幹也跟著縮短，身高的「份量」讓給頭——大頭才是可愛的關鍵，不是腿長
  const torsoR = s * 0.185 * build
  const torsoLen = s * 0.24
  const torsoY = legLen + legR + torsoLen * 0.5 + torsoR * 0.3
  const torso = put(body, capsule(torsoR, torsoLen), mOutfit, 0, torsoY, 0)
  outline(torso, 1.07)
  parts.torso = torso
  // 裙擺：原本用一顆寬寬的球貼在軀幹中段，等於軀幹外面多凸一圈，看起來像游泳圈——
  // 改用圓錐，錐尖藏在軀幹裡面（半徑小於軀幹，不會外露），往下慢慢放寬到裙擺，
  // 是真正「從軀幹長出來」的裙子輪廓，不是另外貼一圈凸起的球。
  // 顏色也跟上衣分開（裙子色 skirtColor），參考皮克敏 Mii 上衣/裙子本來就是不同色塊，
  // 不是整套同一個顏色穿到底，上下兩色才看得出「穿搭」的層次
  const skirt = put(body, new THREE.ConeGeometry(torsoR * 1.3, torsoLen * 0.75, 14),
    mSkirt, 0, torsoY - torsoLen * 0.37, 0)
  outline(skirt, 1.08)

  // 領口滾邊＋胸前蝴蝶結：用衣服色自動算出的搭配色，衣服才不會是單一色塊——
  // 這是動森／Toca 那種「主色＋滾邊」穿搭感的最低成本做法
  const mTrim = toon(shade(c.outfitColor, 0.35))
  put(body, ball(torsoR * 0.5, 10), mTrim, 0, torsoY + torsoLen * 0.43, torsoR * 0.7, [1, 0.38, 0.55])
  const mBow = toon(shade(c.outfitColor, -0.25))
  const bowY = torsoY + torsoLen * 0.08, bowZ = torsoR * 0.95
  for (const sx of [-1, 1]) {
    const wing = put(body, ball(torsoR * 0.22, 8), mBow, sx * torsoR * 0.17, bowY, bowZ, [1, 0.58, 0.5])
    outline(wing, 1.1)
  }
  put(body, ball(torsoR * 0.1, 6), toon(shade(c.outfitColor, -0.4)), 0, bowY, bowZ)

  // ── 手臂：原本用膠囊（粗細整條一樣），看起來跟樂高一樣是一根圓柱——
  // 改用上粗下細的圓錐柱（肩膀粗、手腕細，真正手臂的錐度），肩膀再補一顆圓球
  // 蓋住圓柱頂端那個平面切口，跟軀幹銜接才圓滑，不會露出一截硬邦邦的管子 ──
  const armR = s * 0.065 * build
  const armLen = s * 0.22
  const shoulderY = torsoY + torsoLen * 0.46
  for (const sx of [-1, 1]) {
    const armTopR = armR * 1.2, armBotR = armR * 0.68
    const arm = put(body, new THREE.CylinderGeometry(armTopR, armBotR, armLen * 0.68, 12, 1), mSkin,
      sx * (torsoR + armR * 0.9), shoulderY - armLen * 0.42, 0, null, [0, 0, sx * 0.16])
    outline(arm, 1.1)
    put(body, ball(armTopR * 0.9, 10), mSkin, sx * (torsoR + armR * 0.85), shoulderY - armLen * 0.08, 0)
    // 手：小圓球貼在手臂末端，手腕加一圈淺色袖口
    const handX = sx * (torsoR + armR * 0.9 + Math.sin(sx * 0.16) * armLen * 0.36)
    const handY = shoulderY - armLen * 0.78
    put(body, ball(armR * 1.25, 8), mSkin, handX, handY, 0)
    // 袖口半徑配合手臂新的錐度收窄（原本是配粗細一樣的膠囊，手腕變細後袖口會太鬆像手鐲）
    const cuff = put(body, new THREE.TorusGeometry(armBotR * 1.1, armR * 0.35, 6, 12), mTrim,
      handX, handY + armR * 1.3, 0, null, [Math.PI / 2, 0, 0])
    outline(cuff, 1.12)
  }

  // ── 頭：故意放到接近身體一半高的「巨頭」比例（跟寵物的 headR≈legH 同一套可愛公式），
  //    臉是膚色球，頭髮是外層稍大的球（整顆先當頭皮），臉用 patch 挖出一塊膚色的臉 ──
  const headR = s * 0.33 * (0.92 + 0.08 * build)
  const neckY = shoulderY + headR * 0.22
  const head = new THREE.Group()
  head.position.set(0, neckY + headR * 0.95, s * 0.012)
  // 整顆頭用 group scale 壓一下：原本是正圓球，看起來像球不像臉——
  // 參考動森（臉偏扁平、正面看圓但深度較薄）跟皮克敏（頭偏蛋形，直向比橫向長一點），
  // 深度壓扁＋略瘦略高，頭裡所有東西（五官/頭髮/配件）跟著等比例縮放，不用逐個重新算位置
  head.scale.set(0.94, 1.04, 0.88)
  body.add(head)
  parts.head = head
  outline(put(body, capsule(torsoR * 0.42, headR * 0.5), mSkin,
    0, (shoulderY + head.position.y) / 2, head.position.z * 0.5), 1.08)

  const skin = put(head, ball(headR, 16), mSkin, 0, 0, 0)
  outline(skin, 1.06)
  // 頭皮（頭髮）：比頭骨大一圈的球當頭髮的「厚度」（之前只大 3%，髮際線貼太緊看起來像貼紙，
  // 改大到 8% 才有頭髮蓋在頭骨外面一層的蓬鬆感，使用者有抓到這個問題）
  const scalpR = headR * 1.05
  const scalp = put(head, ball(scalpR, 16), mHair, 0, headR * 0.02, 0)
  outline(scalp, 1.06)
  // 臉：貼在正前方的膚色大橢圓，寬度蓋到耳朵、長度蓋到下巴——
  // 之前髮際線太低、頭髮幾乎包到眉毛，整顆頭像戴了一頂黑色安全帽，臉只剩下巴那一小塊露出來，
  // 這才是「跟皮克敏差太多」的主因：參考 Mii 的瀏海是貼著額頭上緣一條，不是整顆頭包到眼睛上面。
  // 把髮際線往上提（theta 起點從 1.0 提到 0.85）、左右也多露一點臉頰，額頭跟臉頰都要看得到膚色
  patch(head, scalpR, mSkin, FRONT, 2.5, 1.975, 2.25)

  // 眼睛：之前兩顆純黑眼球靠得太近，距離一近看起來像中間連在一起的一條黑色面罩，
  // 不像「兩隻眼睛」——參考皮克敏 Mii，眼睛是黑色瞳孔+明顯的白眼白，兩顆分得開、臉看得見，
  // 這裡改成「白眼白墊底＋小一點的黑瞳孔疊上去」，眼距也拉開一點（0.38→0.42）
  // 眼睛形式：round(預設圓眼) / sparkle(閃亮大眼多反光) / sleepy(彎彎笑眼) / cat(貓系上揚眼)
  const eyeStyle = c.eyeStyle || 'round'
  const eyeX = headR * 0.42
  const scleraR = headR * 0.2
  const pupilR = headR * 0.125
  const mPupil = toon('#2A1E14')
  for (const sx of [-1, 1]) {
    if (eyeStyle === 'sleepy') {
      // 瞇眼笑：不畫眼球，用一道上彎的粗弧線代表閉起來的笑眼
      const e = put(head, new THREE.TorusGeometry(scleraR * 0.85, scleraR * 0.19, 6, 10, Math.PI * 0.85),
        mPupil, sx * eyeX, headR * 0.02, headR * 0.96, null, [0, 0, Math.PI * 0.08])
      outline(e, 1.15)
    } else if (eyeStyle === 'cat') {
      // 貓系眼：白眼白打底成扁長杏仁形，外眼角往上翹，瞳孔直立一條縫疊在上面
      const white = put(head, ball(scleraR, 12), EYE_HILIGHT,
        sx * eyeX, -headR * 0.02, headR * 0.93, [1.3, 0.62, 0.55], [0, 0, sx * 0.32])
      outline(white, 1.08)
      const e = put(head, ball(pupilR, 12), mPupil,
        sx * eyeX, -headR * 0.02, headR * 0.97, [1.15, 0.72, 0.6], [0, 0, sx * 0.32])
      put(e, ball(pupilR * 0.35, 8), EYE_HILIGHT, pupilR * 0.2, pupilR * 0.4, pupilR * 0.75)
    } else {
      // round／sparkle 共用：白眼白墊底，黑瞳孔縮小疊在上面，臉才看得出「眼睛」而不是一片黑
      const white = put(head, ball(scleraR, 12), EYE_HILIGHT, sx * eyeX, -headR * 0.015, headR * 0.92, [1, 1.08, 0.6])
      outline(white, 1.1)
      const e = put(head, ball(pupilR, 12), mPupil, sx * eyeX, -headR * 0.02, headR * 0.97)
      put(e, ball(pupilR * 0.42, 8), EYE_HILIGHT, pupilR * 0.3, pupilR * 0.38, pupilR * 0.7)
      put(e, ball(pupilR * 0.2, 6), EYE_HILIGHT, -pupilR * 0.32, -pupilR * 0.22, pupilR * 0.7)
      if (eyeStyle === 'sparkle') {
        put(e, ball(pupilR * 0.17, 6), EYE_HILIGHT, pupilR * 0.08, -pupilR * 0.55, pupilR * 0.75)
        put(e, ball(pupilR * 0.26, 6), EYE_HILIGHT, -pupilR * 0.06, pupilR * 0.6, pupilR * 0.62)
      }
    }
    // 眉毛：細長膠囊橫放在眼睛上方，有眉毛表情才會活起來，不是面具臉
    put(head, capsule(headR * 0.04, headR * 0.3, 6), mHair,
      sx * eyeX, headR * 0.26, headR * 0.97, null, [0, 0, Math.PI / 2 + sx * 0.18])
  }
  // 腮紅：加大、加深一點，才會在縮圖大小也看得出來
  for (const sx of [-1, 1]) {
    put(head, ball(headR * 0.15, 8), blushMat, sx * headR * 0.52, -headR * 0.16, headR * 0.84, [1.3, 0.8, 0.5])
  }
  // 鼻子：一個很小的膚色凸點，眼睛跟嘴巴中間——參考皮克敏 Mii 的臉，鼻子雖然小但有一點立體感，
  // 完全沒鼻子的臉會太平太卡通，加這一點點就比較像「真的有一張臉」
  const nose = put(head, ball(headR * 0.075, 8), toon(shade(c.skin, -0.08)), 0, -headR * 0.22, headR * 1.02)
  outline(nose, 1.12)
  // 嘴巴：半圈圓環取下半弧當微笑，比什麼都沒畫的「面具臉」生動很多
  const mouth = put(head, new THREE.TorusGeometry(headR * 0.14, headR * 0.035, 6, 10, Math.PI * 0.7),
    toon(shade(c.skin, -0.35)), 0, -headR * 0.42, headR * 0.95, null, [0, 0, Math.PI * 1.15])
  outline(mouth, 1.1)

  // ── 頭髮款式：預設長髮，其餘款式可自訂 ──
  const hairStyle = c.hairStyle || 'long'
  const mTie = toon(shade(c.outfitColor, 0.2)) // 髮束固定用搭配色的小橡皮筋/飾結，跟衣服滾邊同一色系才不會各自為政
  if (hairStyle === 'long' || hairStyle === 'ponytail' || hairStyle === 'half') {
    // 長髮／馬尾都先有一片貼背的長髮簾，差別在馬尾另外多一截束起來的尾巴
    // （上次為了不穿過裙子，整片用中心對稱縮小，結果髮根也跟著往下縮，
    // 變成貼在後腦中段的一小截，看起來像短髮。這次改成只往上移中心點、
    // 髮根留在接近頭頂的位置，髮尾一樣停在裙子上緣以上，長度感才會回來）
    const back = put(head, capsule(headR * 0.55, headR * 0.9), mHair,
      0, -headR * 0.15, -headR * 0.55, [0.82, 0.75, 0.5])
    outline(back, 1.08)
    // 臉頰兩側垂下的鬢髮：加粗一點、往後貼近後腦勺那片頭髮，兩塊才會連成一個完整的髮型輪廓，
    // 不是細細一條浮在臉旁邊的管子（參考皮克敏 Mii 的頭髮是一整塊乾淨的形狀，不是拼湊的零件）
    for (const sx of [-1, 1]) {
      const lock = put(head, capsule(headR * 0.13, headR * 0.6, 6), mHair,
        sx * headR * 0.76, -headR * 0.36, headR * 0.42, null, [0, 0, sx * 0.1])
      outline(lock, 1.1)
    }
  }
  if (hairStyle === 'short') {
    // 短髮就只有頭皮那顆球，稍微加一點鬢角感：在耳朵旁補一小塊
    for (const sx of [-1, 1]) put(head, ball(headR * 0.22, 8), mHair, sx * headR * 0.92, -headR * 0.05, headR * 0.1, [0.7, 1.3, 0.9])
  }
  if (hairStyle === 'ponytail') {
    // 長度跟角度都收短一點：原本太長，馬尾尾端會穿過裙子再冒出來，縮短＋角度收一點才會停在裙子上緣以上
    const tail = put(head, capsule(headR * 0.16, headR * 0.85), mHair,
      0, -headR * 0.3, -headR * 1.0, [1, 1, 1], [0.42, 0, 0])
    outline(tail, 1.1)
    // 綁髮的小結：尾巴冒出頭皮的那一點加顆小球，看起來才像「綁起來」而不是插在頭上的一截棍子
    put(head, ball(headR * 0.18, 8), mTie, 0, headR * 0.1, -headR * 0.65, [1, 0.6, 1])
  }
  if (hairStyle === 'twintails') {
    for (const sx of [-1, 1]) {
      const tail = put(head, capsule(headR * 0.16, headR * 0.75), mHair,
        sx * headR * 0.95, -headR * 0.3, -headR * 0.12, [1, 1, 1], [0.24, 0, sx * 0.18])
      outline(tail, 1.1)
      put(head, ball(headR * 0.17, 8), mTie, sx * headR * 0.9, -headR * 0.02, 0.02, [1, 0.6, 1])
    }
  }
  if (hairStyle === 'half') {
    // 公主頭：長髮打底（上面那個 if 已經加了），頭頂再夾起一截翹在後腦，用髮束固定
    const halfTail = put(head, capsule(headR * 0.13, headR * 0.5, 6), mHair,
      0, headR * 0.5, -headR * 0.6, [1, 1, 1], [0.32, 0, 0])
    outline(halfTail, 1.1)
    put(head, ball(headR * 0.15, 8), mTie, 0, headR * 0.73, -headR * 0.42, [1, 0.6, 1])
  }
  if (hairStyle === 'bun') {
    // 丸子頭：頭頂一顆圓滾滾的髮包，底部一圈髮束固定
    const bun = put(head, ball(headR * 0.4, 10), mHair, 0, headR * 0.98, -headR * 0.12, [1, 0.88, 1])
    outline(bun, 1.08)
    const tie = put(head, new THREE.TorusGeometry(headR * 0.3, headR * 0.075, 6, 12), mTie,
      0, headR * 0.7, -headR * 0.08, null, [Math.PI / 2, 0, 0])
    outline(tie, 1.1)
  }
  if (hairStyle === 'braid') {
    // 麻花辮：一截垂在背後的粗辮子，中間幾道深色細環暗示編織紋路，尾端一顆髮束結
    // （原本太長會穿過裙子，收短到 0.9 倍頭半徑，編織環跟尾端結跟著比例收近）
    const braid = put(head, capsule(headR * 0.17, headR * 0.9), mHair, 0, -headR * 0.42, -headR * 0.7, null, [0.14, 0, 0])
    outline(braid, 1.1)
    const mWeave = toon(shade(c.hairColor, -0.18))
    for (let i = 0; i < 3; i++) {
      const ry = -headR * (0.08 + i * 0.28)
      const weave = put(head, new THREE.TorusGeometry(headR * 0.19, headR * 0.045, 6, 10), mWeave,
        0, ry, -headR * 0.68 - i * 0.012, null, [Math.PI / 2, 0, 0])
      outline(weave, 1.1)
    }
    put(head, ball(headR * 0.14, 8), mTie, 0, -headR * 0.9, -headR * 0.64, [1, 0.6, 1])
  }

  // ── 商店買的「安安穿搭」配件（shop.js category:'anan'，id 要對得上）──
  // 三個獨立槽位可以同時戴（帽子/眼鏡/圍巾），款式跟商店描述對應，顏色固定、不跟著髮色/衣服變，
  // 這樣在商店縮圖跟戴上去才會是同一個東西。
  for (const slotId of Object.values(c.accessories || {})) {
    if (slotId) buildAccessory(head, body, headR, torsoR, neckY, slotId)
  }

  parts.standY = legLen + legR
  parts.canSit = false   // 安安站著走動就好，不套寵物的坐下動畫
  return g
}

function buildAccessory(head, body, headR, torsoR, neckY, id) {
  switch (id) {
    case 'anan_bow': {
      // 頭頂偏一側的蝴蝶結：兩片壓扁的球當作蝴蝶結的兩瓣，中間一顆小球當結
      const mBow = toon('#FF6FA5')
      const bx = headR * 0.55, by = headR * 0.85, bz = -headR * 0.15
      for (const sx of [-1, 1]) {
        const wing = put(head, ball(headR * 0.26, 10), mBow, bx + sx * headR * 0.22, by, bz, [1, 0.62, 0.75])
        outline(wing, 1.1)
      }
      put(head, ball(headR * 0.12, 8), toon('#D44A80'), bx, by, bz)
      break
    }
    case 'anan_beret': {
      // 貝雷帽：壓得很扁的圓柱，微微側傾
      const mBeret = toon('#7A2E3A')
      const beret = put(head, new THREE.CylinderGeometry(headR * 1.0, headR * 0.92, headR * 0.34, 16),
        mBeret, headR * 0.1, headR * 0.92, -headR * 0.05, null, [0.12, 0, 0.1])
      outline(beret, 1.08)
      put(head, ball(headR * 0.08, 6), toon('#5A1E28'), headR * 0.1, headR * 1.12, -headR * 0.05)
      break
    }
    case 'anan_flower': {
      // 花冠：一圈小花（每朵五片花瓣圍一顆花心），貼著頭頂邊緣排成一圈
      const petalColors = ['#FF8FA3', '#FFD36E', '#B48BE0', '#8FD17A']
      const n = 7
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2
        const fx = Math.sin(a) * headR * 0.98, fz = Math.cos(a) * headR * 0.98
        const mPetalColor = toon(petalColors[i % petalColors.length])
        for (let k = 0; k < 5; k++) {
          const pa = (k / 5) * Math.PI * 2
          put(head, ball(headR * 0.1, 6), mPetalColor,
            fx + Math.sin(pa) * headR * 0.1, headR * 0.62, fz + Math.cos(pa) * headR * 0.1, [1, 0.6, 1])
        }
        put(head, ball(headR * 0.06, 6), toon('#FFE98A'), fx, headR * 0.66, fz)
      }
      break
    }
    case 'anan_tiara': {
      // 小皇冠：前額一道弧形底座 + 三顆往上尖的小三角（用壓扁的圓錐）
      const mGold = toon('#FFD700')
      for (const [sx, h] of [[-1, 0.5], [0, 0.78], [1, 0.5]]) {
        const spike = put(head, new THREE.ConeGeometry(headR * 0.14, headR * h, 8), mGold,
          sx * headR * 0.32, headR * (0.78 + h * 0.5), headR * 0.86)
        outline(spike, 1.1)
      }
      const band = put(head, new THREE.TorusGeometry(headR * 0.5, headR * 0.05, 8, 16, Math.PI * 0.9),
        mGold, 0, headR * 0.72, headR * 0.80, null, [Math.PI / 2, 0, Math.PI * 1.05])
      outline(band, 1.1)
      break
    }
    case 'anan_sunglass': {
      // 太陽眼鏡：一塊深色扁平方塊貼在眼睛前方，剛好蓋住兩顆眼睛
      const mLens = toon('#2A2A2E')
      const glasses = put(head, new THREE.BoxGeometry(headR * 1.0, headR * 0.26, headR * 0.1),
        mLens, 0, -headR * 0.02, headR * 0.98)
      outline(glasses, 1.05)
      break
    }
    case 'anan_scarf': {
      // 圍巾：脖子位置一圈胖胖的圓環（掛在 body 上，不是 head，才不會跟著轉頭）
      const mScarf = toon('#C9524A')
      const scarf = put(body, new THREE.TorusGeometry(torsoR * 0.56, torsoR * 0.3, 8, 16),
        mScarf, 0, neckY, torsoR * 0.1, [1, 1, 0.6], [Math.PI / 2, 0, 0])
      outline(scarf, 1.1)
      break
    }
    default: break
  }
}
