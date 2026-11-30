// 3D 世界：把「溫暖的家」與「秘密庭園」畫成等角 3D 場景。
// 遊戲狀態一律由外面（HomeRoomScreen）傳進來，這裡只負責畫與回報互動 —— gameStore 完全不動。
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { createEngine, clearGroup, toWorldX, toWorldZ, isWallItem, toWallHeight, U } from './engine'
import { buildPet } from './petMesh'
import { buildAvatar } from './avatarMesh'
import { buildDeco } from './decoMesh'
import { buildRoom, buildGarden, buildPlant, buildFlowerDeco, buildWeather, buildFireflies, PHASE_LIGHT } from './worldMesh'
import { chasesToy, wanderBounds } from '../data/roomRules'
import { plantView } from '../data/garden'

const WALK_SPEED = 9          // 每秒走幾 %
const REACH = 2.5             // 走到多近算抵達（%）
const TOY_REACH = 4

const rnd = (a, b) => a + Math.random() * (b - a)
// 有窩的寵物只在窩附近挑目標（規則跟 2D 共用 wanderBounds，不要兩邊各寫一份）
const pickTarget = (nest) => {
  const b = wanderBounds(nest)
  return { x: rnd(b.xMin, b.xMax), y: rnd(b.yMin, b.yMax) }
}

export default function RoomWorld3D({
  scene, theme, phase, weather, lamp = null,   // lamp: true 開／false 關／null 照晝夜自動
  pets = [], petMoods = {}, decos = [], garden = [], flowerDecos = [], nests = {}, toy = null, tool = null,
  avatar = null,   // 安安的化身造型設定（null＝不顯示），見 avatarMesh.js 的 DEFAULT_AVATAR
  onPetClick, onDecoMove, onPlantTap, onFlowerTap, onFloorTap, onWindowTap, onToyReach, onPetPos, onPetNest, onAvatarPos,
}) {
  const canvasRef = useRef(null)
  const engineRef = useRef(null)
  const worldRef = useRef({ pets: new Map(), decos: new Map(), plants: new Map(), flowers: new Map(), fx: [], toy: null, avatar: null })
  // 回呼與「當下狀態」放進 ref，這樣 render loop 不必因為 props 變動而重建
  const cb = useRef({})
  const live = useRef({ toy: null, tool: null })
  useEffect(() => {
    cb.current = { onPetClick, onDecoMove, onPlantTap, onFlowerTap, onFloorTap, onWindowTap, onToyReach, onPetPos, onPetNest, onAvatarPos }
    live.current = { toy, tool, weather, phase, scene, nests }
  })

  // ── 引擎只建一次 ──
  useEffect(() => {
    const engine = createEngine(canvasRef.current)
    engineRef.current = engine
    const W = worldRef.current

    const stop = engine.onTick((dt, t) => {
      // 寵物：走向目標、上下擺動、搖尾巴、眨眼
      for (const [id, p] of W.pets) {
        const activeToy = live.current.toy
        let tx = p.target.x, ty = p.target.y
        if (activeToy && chasesToy(id, activeToy)) { tx = activeToy.x; ty = activeToy.y }

        const dx = tx - p.pos.x, dy = ty - p.pos.y
        const dist = Math.hypot(dx, dy)
        const arrived = dist < (activeToy && chasesToy(id, activeToy) ? TOY_REACH : REACH)

        if (!arrived) {
          const step = Math.min(WALK_SPEED * dt, dist)
          p.pos.x += (dx / dist) * step
          p.pos.y += (dy / dist) * step
          p.walking = true
          p.facing = Math.atan2(dx, dy)          // 面向前進方向
        } else if (activeToy && chasesToy(id, activeToy)) {
          if (W.toy !== activeToy.key) { W.toy = activeToy.key; cb.current.onToyReach?.(id, activeToy) }
          p.walking = false
        } else {
          p.walking = false
          p.wait -= dt
          if (p.wait <= 0) { p.target = pickTarget(live.current.nests?.[id]); p.wait = rnd(1.2, 4) }
        }

        p.group.position.set(toWorldX(p.pos.x), 0, toWorldZ(p.pos.y))
        p.group.rotation.y = p.facing
        // 每個 tick 都回報座標（不是只有走路時）——站著不動的寵物也要有座標，
        // 點牠時才知道名牌該冒在哪。父層收到相同座標會回傳原物件，不會多一次重繪。
        cb.current.onPetPos?.(id, { x: p.pos.x, y: p.pos.y })
        const parts = p.group.userData.parts

        // 停下來發呆一會兒就坐下（狗坐著的剪影比站著好認），要走了再站起來
        p.idle = p.walking ? 0 : p.idle + dt
        const wantSit = parts?.canSit && !p.walking && p.idle > 0.7 ? 1 : 0
        p.sit += (wantSit - p.sit) * Math.min(dt * 5, 1)          // 平滑過渡，不會瞬間彈起來
        const sit = p.sit < 0.002 ? 0 : p.sit
        const h = p.group.userData.height || 0.6

        const bob = p.walking ? Math.abs(Math.sin(t * 7)) * 0.045
          : Math.sin(t * 1.6 + p.seed) * 0.012 * (1 - sit)        // 坐著就不上下晃了
        if (parts?.body) {
          // 身體是繞著自己中央的地面轉，所以往後仰本身就會把屁股壓下去、胸口抬起來；
          // 再往下沉一點點把最後那截空隙補掉（沉太多前腳會插到地板下面）
          parts.body.position.y = bob - sit * h * 0.08
          parts.body.rotation.x = -sit * 0.38
          parts.body.rotation.z = p.walking ? Math.sin(t * 7) * 0.05 : 0
        }
        if (parts?.head) parts.head.rotation.x = sit * 0.22       // 頭轉回水平，不然會朝天
        // 貓頭鷹的招牌轉頭：不是連續左右搖，而是「啪」地轉過去、停一會兒、再啪地轉回來。
        // 只有停下來發呆時才轉；走路時強制歸零，頭要朝著前進方向。
        // 這個梗成立的前提是身體看得出正面（胸前那片圍兜），不然只會被看成整隻在原地打轉。
        if (parts?.headTurn) {
          if (p.walking) {
            // 走路時頭朝前，並把計時器壓到 0.25 秒 ——「停下來就轉」。
            // 原本走路時每一幀都把計時器重設成 1.5~4 秒，但寵物一次只停 1.2~4 秒，
            // 常常還沒等到就又走了，結果轉頭幾乎不會發生（使用者回報從沒看過）。
            p.htGoal = 0
            p.htWait = 0.25
          } else {
            p.htWait = (p.htWait ?? 0.25) - dt
            if (p.htWait <= 0) {
              p.htGoal = p.htGoal ? 0 : (Math.random() < 0.5 ? -1 : 1) * rnd(1.9, 2.6)
              // 轉過去停一下、轉回來後很快再轉一次，站著發呆時才會一直有動作
              p.htWait = p.htGoal ? rnd(1.2, 2.2) : rnd(0.6, 1.4)
            }
          }
          p.htNow = (p.htNow ?? 0)
          p.htNow += ((p.htGoal ?? 0) - p.htNow) * Math.min(dt * 11, 1)   // 11＝夠快才有「啪」的感覺
          parts.head.rotation.y = p.htNow
        }
        if (parts?.float) parts.float.position.y += (Math.sin(t * 1.4 + p.seed) * 0.0009)
        if (parts?.tail) {
          parts.tail.rotation.y = Math.sin(t * (p.walking ? 9 : 3)) * (p.walking ? 0.5 : 0.22)
          parts.tail.rotation.x = sit * 0.3                       // 坐著時尾巴貼地
        }
        for (const [i, leg] of (parts?.legs || []).entries()) {
          const walkSwing = p.walking ? Math.sin(t * 7 + i * Math.PI / 2) * 0.5 : 0
          const front = leg.userData.front
          // 坐下：腿的角度會跟身體的 -0.34 疊加，所以前腳要 +0.34 抵銷才會是垂直撐著（不是 -0.34）。
          // 後腿是「大腿往前轉、小腿在膝蓋往後折下去踩地」，屁股才坐得到地上；
          // 後腿往後伸直那是伸懶腰，不是坐。
          leg.rotation.x = walkSwing * (1 - sit) + (front ? sit * 0.38 : -sit * 0.41)
          // 膝蓋：往前擺（swing 為負）時彎起來把腳掌提高，踩到地時打直＝真的在走路而不是滑步。
          // 站著也留一點點彎，打太直會像玩具兵。
          if (leg.userData.knee) {
            leg.userData.knee.rotation.x =
              (0.1 + Math.max(0, -walkSwing) * 1.3) * (1 - sit) + sit * (front ? 0.1 : 1.6)
          }
        }
        // 以建立時的角度為基準相加。直接指派會把小鳥水平展開的翅膀（π/2）轉成垂直
        for (const w of parts?.wings || []) {
          w.rotation.z = (w.userData.rest || 0) + Math.sin(t * 2.2 + p.seed) * 0.12
        }
        // 垂耳跟著步伐甩，站著時輕輕晃 —— 不會動的垂耳看起來還是很僵
        for (const [i, ear] of (parts?.ears || []).entries()) {
          ear.rotation.x = ear.userData.rest +
            (p.walking ? Math.sin(t * 7 + i * 0.5) * 0.24 : Math.sin(t * 1.5 + p.seed + i * 0.5) * 0.05)
        }
        // 眨眼：每隔幾秒壓一下
        const blink = (Math.sin(t * 0.9 + p.seed * 3) > 0.985) ? 0.12 : 1
        for (const e of parts?.eyes || []) e.scale.y = blink
      }

      // 安安的化身：在整個房間裡自由閒晃，走法跟寵物共用同一套「走到隨機目標點」邏輯，
      // 但不會坐下、不會追玩具／零食——她是玩家角色，不是寵物。
      {
        const av = W.avatar
        if (av) {
          const dx = av.target.x - av.pos.x, dy = av.target.y - av.pos.y
          const dist = Math.hypot(dx, dy)
          if (dist > REACH) {
            const step = Math.min(WALK_SPEED * 0.8 * dt, dist)   // 走得比寵物稍慢一點，像在散步
            av.pos.x += (dx / dist) * step
            av.pos.y += (dy / dist) * step
            av.walking = true
            av.facing = Math.atan2(dx, dy)
          } else {
            av.walking = false
            av.wait -= dt
            if (av.wait <= 0) { av.target = pickTarget(); av.wait = rnd(2, 6) }
          }
          av.group.position.set(toWorldX(av.pos.x), 0, toWorldZ(av.pos.y))
          av.group.rotation.y = av.facing
          cb.current.onAvatarPos?.({ x: av.pos.x, y: av.pos.y })
          const bob = av.walking ? Math.abs(Math.sin(t * 6)) * 0.03 : Math.sin(t * 1.4 + av.seed) * 0.008
          const parts2 = av.group.userData.parts
          if (parts2?.body) {
            parts2.body.position.y = bob
            parts2.body.rotation.z = av.walking ? Math.sin(t * 6) * 0.04 : 0
          }
          for (const [i, leg] of (parts2?.legs || []).entries()) {
            leg.rotation.x = av.walking ? Math.sin(t * 6 + i * Math.PI) * 0.4 : 0
          }
        }
      }

      // 家具的小動作
      for (const d of W.decos.values()) {
        for (const n of d.anim) {
          if (n.userData.spin) n.rotation.y += n.userData.spin * dt
          else if (n.userData.ripple) n.scale.set(1 + Math.sin(t * 2) * 0.012, 1, 1 + Math.cos(t * 2) * 0.012)
          else if (n.userData.flame !== undefined) n.scale.y = 1 + Math.sin(t * 9 + n.userData.flame) * 0.22
          else if (n.userData.twinkle !== undefined) n.material.opacity = 0.45 + 0.5 * (0.5 + 0.5 * Math.sin(t * 3 + n.userData.twinkle))
          else if (n.userData.steam !== undefined) {
            n.position.y = 0.2 + ((t * 0.3 + n.userData.steam * 0.33) % 1) * 0.5
            n.material.opacity = 0.3 * (1 - ((t * 0.3 + n.userData.steam * 0.33) % 1))
          }
        }
        if (d.swing) d.swing.rotation.x = Math.sin(t * 1.4) * 0.18
      }

      // 植物隨風擺
      for (const pl of W.plants.values()) {
        if (pl.sway) pl.sway.rotation.z = Math.sin(t * 1.3 + pl.seed) * 0.07
        if (pl.pulse) pl.pulse.scale.setScalar(1 + Math.sin(t * 3) * 0.12)
      }

      // 擺出來的花也輕輕搖（幅度比種在土裡的小，看得出是插在瓶子裡）
      for (const fl of W.flowers.values()) {
        if (fl.sway) fl.sway.rotation.z = Math.sin(t * 1.1 + fl.seed) * 0.04
      }

      // 窗外的雲慢慢飄；飄出窗框就從另一邊回來，靠近窗框時淡出淡入，不會突然消失
      const span = W.env?.userData.winSpan
      if (span) {
        for (const [i, c] of (W.env.userData.winClouds || []).entries()) {
          c.position.x += (0.045 + i * 0.012) * dt
          if (c.position.x > span + 0.4) c.position.x = -span - 0.4
          const fade = Math.min(1, Math.max(0, (span + 0.4 - Math.abs(c.position.x)) / 0.5))
          for (const p of c.children) p.material.opacity = 0.92 * fade
        }
        // 窗外的訪客：白天小鳥、夜裡流星。每隔十幾秒飛一趟，飛完收起來等下一次
        const v = W.env.userData.winVisitor
        if (v) {
          if (W.visitAt === undefined) W.visitAt = t + 6
          const foul = live.current.weather === 'rain' || live.current.weather === 'snow'
          if (!v.group.visible && t > W.visitAt && !foul) {   // 下雨下雪就不飛了，鳥也要躲雨
            const night = live.current.phase === 'night'
            v.bird.visible = !night
            v.star.visible = night
            v.group.visible = true
            W.visit = { t0: t, dur: night ? 1.6 : 5.5, y: night ? 0.55 : 0.15 + Math.random() * 0.5, night }
          }
          if (v.group.visible) {
            const k = (t - W.visit.t0) / W.visit.dur
            if (k >= 1) { v.group.visible = false; W.visitAt = t + 14 + Math.random() * 12 }
            else {
              v.group.position.x = -span - 0.3 + k * (span * 2 + 0.6)
              // 小鳥上下起伏、翅膀拍動；流星是直線往下滑
              v.group.position.y = W.visit.night ? W.visit.y - k * 0.5 : W.visit.y + Math.sin(k * 7) * 0.09
              if (!W.visit.night) for (const w of v.bird.children) w.scale.y = 0.5 * (0.45 + 0.55 * Math.abs(Math.sin(t * 9)))
            }
          }
        }
      }

      for (const f of W.fx) f.update?.(dt, t)
    })

    return () => { stop(); engine.dispose(); engineRef.current = null }
  }, [])

  // ── 場景本體（切換家／庭園、換主題壁紙時重建）──
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const W = worldRef.current
    clearGroup(engine.root)
    W.pets.clear(); W.decos.clear(); W.plants.clear(); W.flowers.clear(); W.fx = []

    // 魔法花園沿用庭園的地形，但強制套 space 主題的紫色系，一眼分得出是不同的地方
    const env = scene === 'outdoor' ? buildGarden(theme)
      : scene === 'magic' ? buildGarden('space')
      : buildRoom(theme)
    engine.root.add(env)
    W.env = env
  }, [scene, theme])

  // ── 晝夜／天氣：調燈光、天空色、特效 ──
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const W = worldRef.current
    const L = PHASE_LIGHT[phase] || PHASE_LIGHT.day

    engine.lights.hemi.color.set(L.hemiSky)
    engine.lights.hemi.groundColor.set(L.hemiGround)
    engine.lights.hemi.intensity = L.hemi
    engine.lights.key.color.set(L.key)
    engine.lights.key.intensity = L.keyI

    let bg = L.bg
    if (weather === 'rain') bg = phase === 'night' ? '#2A3040' : '#8FA6B8'
    if (weather === 'snow') bg = phase === 'night' ? '#3A3F55' : '#DDE6F0'
    if (W.env?.userData.sky) W.env.userData.sky.material.color.set(bg)
    // 窗外的太陽／月亮與彩虹（2D 版窗戶本來就有，3D 補上）。
    // ⚠️ 天氣要跟環境音對得起來：房間裡放著雨聲、窗外卻是大太陽配白雲，是最出戲的組合。
    const wet = weather === 'rain'
    if (W.env?.userData.winOrb) {
      // 下雨時太陽／月亮被雲遮住，直接收起來
      W.env.userData.winOrb.visible = !wet
      W.env.userData.winOrb.material.color.set(phase === 'night' ? '#F2F4FF'
        : phase === 'evening' ? '#FF9A5B' : '#FFE27A')
    }
    // 雲：晴天白、雨天壓成灰黑的雨雲、夜裡調暗
    for (const c of W.env?.userData.winPuffs || []) {
      c.material.color.set(wet ? '#7A8794' : phase === 'night' ? '#9AA4C0' : '#FFFFFF')
    }
    if (W.env?.userData.winBow) {
      W.env.userData.winBow.visible = weather === 'rainbow' && phase !== 'night'
    }
    // 雪景：光靠飄下來的粒子看不出「外面在下雪」，遠山要積雪才有雪景的感覺
    for (const h of W.env?.userData.winHills || []) {
      h.material.color.set(weather === 'snow' ? '#EEF4FA'
        : wet ? '#5E7A56'                       // 雨天的山是濕的、暗的
        : phase === 'night' ? '#3E5C46' : '#8FBF7A')
    }


    // 天氣特效重建
    for (const f of W.fx) { engine.root.remove(f.group); clearGroup(f.group) }
    W.fx = []
    const wx = buildWeather(weather)
    if (wx && (scene !== 'indoor' || weather === 'rain' || weather === 'snow')) {
      // 室內只在窗外下（把粒子推到牆後），戶外整片下
      if (scene === 'indoor') wx.group.position.set(1.6, 0.6, -3.2), wx.group.scale.set(0.25, 0.5, 0.2)
      engine.root.add(wx.group)
      W.fx.push(wx)
    }
    if (scene !== 'indoor' && phase === 'night') {
      const ff = buildFireflies()
      engine.root.add(ff.group)
      W.fx.push(ff)
    }
  }, [phase, weather, scene, theme])

  // ── 燈的開關：lamp 沒指定就照晝夜自動。
  //    要排在天氣特效那個 effect 之後，螢火蟲重建完才輪到這裡調暗。
  useEffect(() => {
    const W = worldRef.current
    const on = lamp ?? (phase === 'night' || phase === 'evening')
    W.env?.userData.roomLamp?.(on)                 // 室內吸頂燈／庭園燈（同一個介面）
    for (const d of W.decos.values()) if (d.lamp) d.lamp.intensity = on ? 1.1 : 0
    for (const f of W.fx) f.setMuted?.(on)         // 開燈時螢火蟲變不明顯
  }, [lamp, phase, weather, scene, theme, decos])

  // ── 寵物同步（新解鎖／進化／離開場景）──
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const W = worldRef.current
    const want = new Map(pets.map(([id, data]) => [id, data]))

    for (const [id, p] of W.pets) {
      if (!want.has(id) || p.stage !== (want.get(id).evolutionStage || 1)) {
        engine.root.remove(p.group); clearGroup(p.group); W.pets.delete(id)
      }
    }
    for (const [id, data] of want) {
      if (W.pets.has(id)) continue
      const stage = data.evolutionStage || 1
      const group = buildPet(id, stage, { mood: petMoods[id] ?? 80 })
      engine.root.add(group)
      const pos = pickTarget()
      W.pets.set(id, {
        group, stage, pos, target: pickTarget(), wait: rnd(0.5, 3),
        facing: 0, walking: false, idle: 0, sit: 0, seed: Math.random() * 10,
      })
      group.position.set(toWorldX(pos.x), 0, toWorldZ(pos.y))
    }
  }, [pets, petMoods])

  // ── 安安化身同步（捏臉／捏身材改了設定就重建一次；位置盡量延續，不會傳送到原點）──
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const W = worldRef.current
    const prev = W.avatar
    if (prev) { engine.root.remove(prev.group); clearGroup(prev.group); W.avatar = null }
    if (avatar) {
      const group = buildAvatar(avatar)
      engine.root.add(group)
      const pos = prev?.pos || pickTarget()
      W.avatar = { group, pos, target: pickTarget(), wait: rnd(1, 4), facing: 0, walking: false, seed: Math.random() * 10 }
      group.position.set(toWorldX(pos.x), 0, toWorldZ(pos.y))
    }
  }, [avatar])

  // ── 家具同步 ──
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const W = worldRef.current
    const want = new Map(decos.map(({ item, pos }) => [item.id, pos]))

    for (const [id, d] of W.decos) {
      if (!want.has(id)) { engine.root.remove(d.group); clearGroup(d.group); W.decos.delete(id) }
    }
    for (const [id, pos] of want) {
      let d = W.decos.get(id)
      if (!d) {
        const group = buildDeco(id, pos.scale ?? 1)
        engine.root.add(group)
        const anim = []
        let lamp = null, swing = null
        group.traverse((n) => {
          if (n.userData?.spin || n.userData?.ripple || n.userData?.flame !== undefined ||
              n.userData?.twinkle !== undefined || n.userData?.steam !== undefined) anim.push(n)
          if (n.userData?.lamp) lamp = n.userData.lamp
          if (n.userData?.swing) swing = n.userData.swing
        })
        // buildDeco 把 lamp/swing 掛在子 Group 的 userData 上，這裡往下再撈一層
        if (!lamp) group.children[0] && (lamp = group.children[0].userData?.lamp || null)
        if (!swing) group.children[0] && (swing = group.children[0].userData?.swing || null)
        d = { group, anim, lamp, swing }
        W.decos.set(id, d)
        if (lamp) lamp.intensity = (phase === 'night' || phase === 'evening') ? 1.1 : 0
      }
      placeDeco(d.group, pos)
    }
  }, [decos, phase])

  // ── 花園植物同步 ──
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const W = worldRef.current
    const list = scene === 'indoor' ? [] : garden.filter((p) => (p.sc || 'outdoor') === scene)
    const want = new Map(list.map((p) => [p.key, p]))

    for (const [key, pl] of W.plants) {
      const p = want.get(key)
      if (!p || pl.sig !== sigOf(p)) { engine.root.remove(pl.group); clearGroup(pl.group); W.plants.delete(key) }
    }
    for (const [key, p] of want) {
      if (W.plants.has(key)) continue
      const view = plantView(p)
      const group = buildPlant(p, view)
      group.position.set(toWorldX(p.x), 0, toWorldZ(p.y))
      engine.root.add(group)
      W.plants.set(key, { group, sig: sigOf(p), sway: group.userData.sway, pulse: group.userData.pulse, seed: Math.random() * 10 })
    }
  }, [garden, scene])

  // ── 擺出來當裝飾的花（室內、庭園都會有）──
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const W = worldRef.current
    const want = new Map((flowerDecos || []).filter((f) => f.sc === scene).map((f) => [f.key, f]))

    for (const [key, fl] of W.flowers) {
      if (!want.has(key)) { engine.root.remove(fl.group); clearGroup(fl.group); W.flowers.delete(key) }
    }
    for (const [key, f] of want) {
      if (W.flowers.has(key)) continue
      const group = buildFlowerDeco(f)
      group.position.set(toWorldX(f.x), 0, toWorldZ(f.y))
      engine.root.add(group)
      W.flowers.set(key, { group, sway: group.userData.sway, seed: Math.random() * 10 })
    }
  }, [flowerDecos, scene])

  // ── 地上的零食／球 ──
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const W = worldRef.current
    if (W.toyMesh) { engine.root.remove(W.toyMesh); clearGroup(W.toyMesh); W.toyMesh = null }
    if (!toy) { W.toy = null; return }
    const g = new THREE.Group()
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(toy.kind === 'ball' ? 0.11 : 0.08, 10, 8),
      new THREE.MeshLambertMaterial({ color: toy.kind === 'ball' ? 0xffd166 : 0xc98a52 })
    )
    mesh.position.y = toy.kind === 'ball' ? 0.11 : 0.06
    if (toy.kind === 'treat') mesh.scale.set(1.3, 0.6, 1.3)
    g.add(mesh)
    g.position.set(toWorldX(toy.x), 0, toWorldZ(toy.y))
    engine.root.add(g)
    W.toyMesh = g
  }, [toy])

  // ── 互動：點擊／拖曳家具 ──
  useEffect(() => {
    const canvas = canvasRef.current
    const engine = engineRef.current
    if (!canvas || !engine) return
    const W = worldRef.current
    let drag = null
    let downAt = null

    const onDown = (e) => {
      canvas.setPointerCapture?.(e.pointerId)
      downAt = { x: e.clientX, y: e.clientY, t: performance.now() }
      const hit = engine.pickObject(e.clientX, e.clientY)
      // 拿著工具時不拖家具，讓使用者專心種花／丟東西
      if (hit?.type === 'deco' && !live.current.tool) {
        const d = W.decos.get(hit.id)
        if (d) drag = { id: hit.id, group: d.group, moved: false }
      } else if (hit?.type === 'pet' && !live.current.tool) {
        // 拖寵物＝幫牠找個窩（放開的位置就是窩）；只是點一下仍然是摸摸牠
        const p = W.pets.get(hit.id)
        if (p) drag = { id: hit.id, group: p.group, pet: p, moved: false }
      }
      W.hit = hit
    }

    const onMove = (e) => {
      if (!drag) return
      const f = engine.pickFloor(e.clientX, e.clientY)
      if (!f) return
      const x = Math.max(2, Math.min(88, f.x))
      const y = Math.max(2, Math.min(86, f.y))
      drag.pos = { x, y }
      drag.moved = true
      if (drag.pet) {
        // 寵物要同時改 pos 與 target，否則一放手就被 render loop 拉回原本的目標
        drag.pet.pos.x = x; drag.pet.pos.y = y
        drag.pet.target = { x, y }
        drag.group.position.set(toWorldX(x), 0, toWorldZ(y))
      } else placeDeco(drag.group, { ...drag.pos, scale: drag.group.scale.x })
    }

    const onUp = (e) => {
      const moved = downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8
      if (drag && drag.moved && moved) {
        if (drag.pet) cb.current.onPetNest?.(drag.id, drag.pos)
        else cb.current.onDecoMove?.(drag.id, { ...drag.pos, scale: drag.group.scale.x })
      } else if (!moved) {
        const hit = W.hit
        if (hit?.type === 'plant') cb.current.onPlantTap?.(hit.key)
        else if (hit?.type === 'flowerdeco') cb.current.onFlowerTap?.(hit.key)
        else if (hit?.type === 'pet') cb.current.onPetClick?.(hit.id)
        else if (hit?.type === 'window') cb.current.onWindowTap?.()
        else {
          const f = engine.pickFloor(e.clientX, e.clientY)
          if (f) cb.current.onFloorTap?.(f)
        }
      }
      drag = null; downAt = null; W.hit = null
    }

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    return () => {
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
    }
  }, [])

  return <canvas ref={canvasRef} className="room-canvas3d" style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none' }} />
}

const sigOf = (p) => `${p.kind}|${p.waterCount || 0}|${p.solved ? 1 : 0}|${p.v}`

// 沿用 2D 的規則：y < 38 掛牆上、其餘落地
function placeDeco(group, pos) {
  if (isWallItem(pos.y)) {
    group.position.set(toWorldX(pos.x), toWallHeight(pos.y), -3.0 + 0.06)
    group.rotation.y = 0
  } else {
    group.position.set(toWorldX(pos.x), 0, toWorldZ(pos.y))
  }
  if (pos.scale) group.scale.setScalar(pos.scale)
}

export { U }
