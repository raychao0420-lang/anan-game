// 安安的角色創建器：捏膚色／身高／體型／髮型／髮色／衣服顏色／鞋子顏色，
// 即時 3D 預覽用的是跟房間同一套程式化建模（avatarMesh.js），只是這裡自己開一個
// 小小的、單獨的 Three.js 場景來轉圈展示，不需要掛進 RoomWorld3D 的引擎。
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { motion } from 'framer-motion'
import { useGameStore } from '../store/gameStore'
import { buildAvatar } from '../three/avatarMesh'
import { SHOP_ITEMS } from '../data/shop'
import './AvatarCreatorScreen.css'

const ANAN_ITEMS = SHOP_ITEMS.filter((i) => i.category === 'anan')
const ACCESSORY_SLOTS = [
  { id: 'head', label: '頭上' },
  { id: 'face', label: '臉上' },
  { id: 'neck', label: '脖子' },
]

const HAIR_STYLES = [
  { id: 'long', label: '長髮', emoji: '👧' },
  { id: 'ponytail', label: '馬尾', emoji: '🎀' },
  { id: 'twintails', label: '雙馬尾', emoji: '🎎' },
  { id: 'half', label: '公主頭', emoji: '👸' },
  { id: 'bun', label: '丸子頭', emoji: '🍡' },
  { id: 'braid', label: '麻花辮', emoji: '🧵' },
  { id: 'short', label: '短髮', emoji: '✂️' },
]

const EYE_STYLES = [
  { id: 'round', label: '圓眼', emoji: '👀' },
  { id: 'sparkle', label: '亮晶晶', emoji: '✨' },
  { id: 'sleepy', label: '彎彎笑眼', emoji: '😊' },
  { id: 'cat', label: '貓系眼', emoji: '🐱' },
]

const SKIN_SWATCHES = ['#FFEFDB', '#FFD9B5', '#F0B585', '#C98A5C', '#8D5A3C']
const HAIR_SWATCHES = ['#1A1410', '#3B2A1E', '#6B4226', '#A85C2E', '#D4A94C', '#B23A48']
const OUTFIT_SWATCHES = ['#FF8FA3', '#6BC4D8', '#8FD17A', '#FFCB5C', '#B98FE0', '#FF9E57']
const SKIRT_SWATCHES = ['#7B6FCB', '#2E2E3A', '#4A7CB0', '#E0566B', '#3A9B7A', '#FFD36E']
const SHOE_SWATCHES = ['#5A4632', '#2E2E2E', '#C94B4B', '#4A7CB0', '#FFFFFF']

function Slider({ label, value, min, max, step, onChange }) {
  return (
    <label className="avc-slider">
      <span className="avc-slider-label">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

function Swatches({ colors, value, onChange, custom = true }) {
  return (
    <div className="avc-swatches">
      {colors.map((c) => (
        <button key={c} className={`avc-swatch ${value === c ? 'active' : ''}`}
          style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />
      ))}
      {custom && (
        <label className="avc-swatch avc-swatch-custom" style={{ background: value }}>
          <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
          <span>🎨</span>
        </label>
      )}
    </div>
  )
}

export default function AvatarCreatorScreen({ onNavigate }) {
  const { avatarConfig, setAvatarConfig, ownedItems } = useGameStore()
  const [draft, setDraft] = useState(avatarConfig)
  const canvasRef = useRef(null)
  const stateRef = useRef(null)

  const patch = (p) => setDraft((d) => ({ ...d, ...p }))
  const setAccessory = (slot, itemId) =>
    setDraft((d) => ({ ...d, accessories: { ...d.accessories, [slot]: itemId } }))

  // ── 預覽場景：只建一次 ──
  useEffect(() => {
    const canvas = canvasRef.current
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    // 跟 engine.js（房間那顆渲染器）一樣要設 outputColorSpace，不設的話顏色沒有做 sRGB 校正，
    // 畫面會整個偏暗偏濁——這才是「選的色票跟顯示差很多、暗很多」的真正原因，
    // 跟膚色數值、陰影漸層、描邊厚度都無關，是這個獨立預覽視窗自己的渲染器漏設定
    renderer.outputColorSpace = THREE.SRGBColorSpace
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 10)
    camera.position.set(0, 0.55, 1.9)
    camera.lookAt(0, 0.45, 0)
    scene.add(new THREE.AmbientLight(0xffffff, 0.9))
    const sun = new THREE.DirectionalLight(0xfff4e0, 0.8)
    sun.position.set(1.5, 2.5, 2)
    scene.add(sun)

    let group = null
    let raf
    const resize = () => {
      const box = canvas.parentElement
      const w = box.clientWidth, h = box.clientHeight
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    window.addEventListener('resize', resize)

    const tick = (t) => {
      if (group) group.rotation.y = t * 0.00035
      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    stateRef.current = {
      setAvatar: (config) => {
        if (group) { scene.remove(group); group.traverse((o) => o.geometry?.dispose?.()) }
        group = buildAvatar(config)
        scene.add(group)
      },
    }
    stateRef.current.setAvatar(draft)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      renderer.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── 設定改變就重建預覽模型 ──
  useEffect(() => { stateRef.current?.setAvatar(draft) }, [draft])

  const save = () => { setAvatarConfig(draft); onNavigate('homeroom') }

  return (
    <div className="avc-screen">
      <div className="avc-header">
        <button className="avc-back" onClick={() => onNavigate('homeroom')}>← 回房間</button>
        <h1 className="avc-title">捏一個安安</h1>
        <div style={{ width: 64 }} />
      </div>

      <div className="avc-preview-box">
        <canvas ref={canvasRef} className="avc-canvas" />
      </div>

      <motion.div className="avc-panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <Slider label="身高" value={draft.height} min={0.85} max={1.15} step={0.01}
          onChange={(v) => patch({ height: v })} />
        <Slider label="體型" value={draft.build} min={0.85} max={1.15} step={0.01}
          onChange={(v) => patch({ build: v })} />

        <div className="avc-section">
          <div className="avc-section-label">膚色</div>
          <Swatches colors={SKIN_SWATCHES} value={draft.skin} onChange={(v) => patch({ skin: v })} />
        </div>

        <div className="avc-section">
          <div className="avc-section-label">髮型</div>
          <div className="avc-hairstyles">
            {HAIR_STYLES.map((h) => (
              <button key={h.id} className={`avc-hairstyle ${draft.hairStyle === h.id ? 'active' : ''}`}
                onClick={() => patch({ hairStyle: h.id })}>
                <span className="avc-hairstyle-emoji">{h.emoji}</span>{h.label}
              </button>
            ))}
          </div>
        </div>

        <div className="avc-section">
          <div className="avc-section-label">眼睛</div>
          <div className="avc-hairstyles">
            {EYE_STYLES.map((e) => (
              <button key={e.id} className={`avc-hairstyle ${(draft.eyeStyle || 'round') === e.id ? 'active' : ''}`}
                onClick={() => patch({ eyeStyle: e.id })}>
                <span className="avc-hairstyle-emoji">{e.emoji}</span>{e.label}
              </button>
            ))}
          </div>
        </div>

        <div className="avc-section">
          <div className="avc-section-label">髮色</div>
          <Swatches colors={HAIR_SWATCHES} value={draft.hairColor} onChange={(v) => patch({ hairColor: v })} />
        </div>

        <div className="avc-section">
          <div className="avc-section-label">上衣顏色</div>
          <Swatches colors={OUTFIT_SWATCHES} value={draft.outfitColor} onChange={(v) => patch({ outfitColor: v })} />
        </div>

        <div className="avc-section">
          <div className="avc-section-label">裙子顏色</div>
          <Swatches colors={SKIRT_SWATCHES} value={draft.skirtColor} onChange={(v) => patch({ skirtColor: v })} />
        </div>

        <div className="avc-section">
          <div className="avc-section-label">鞋子顏色</div>
          <Swatches colors={SHOE_SWATCHES} value={draft.shoeColor} onChange={(v) => patch({ shoeColor: v })} />
        </div>

        {ACCESSORY_SLOTS.map((slotDef) => {
          const items = ANAN_ITEMS.filter((i) => i.slot === slotDef.id)
          if (!items.length) return null
          const current = draft.accessories?.[slotDef.id] ?? null
          return (
            <div className="avc-section" key={slotDef.id}>
              <div className="avc-section-label">穿搭配件 · {slotDef.label}</div>
              <div className="avc-accessories">
                <button className={`avc-accessory ${!current ? 'active' : ''}`}
                  onClick={() => setAccessory(slotDef.id, null)}>
                  🚫<span>不戴</span>
                </button>
                {items.map((item) => {
                  const owned = ownedItems.includes(item.id)
                  return (
                    <button key={item.id}
                      className={`avc-accessory ${current === item.id ? 'active' : ''} ${!owned ? 'locked' : ''}`}
                      onClick={() => owned ? setAccessory(slotDef.id, item.id) : onNavigate('shop')}>
                      <span className="avc-accessory-emoji">{owned ? item.emoji : '🔒'}</span>
                      <span>{owned ? item.name : `💰${item.price}`}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}

        <div className="avc-section">
          <div className="avc-accessory-hint">頭上/臉上/脖子三個部位可以同時戴，還沒買的點一下會帶你去商店「安安穿搭」分類</div>
        </div>
      </motion.div>

      <div className="avc-footer">
        <button className="avc-save" onClick={save}>完成，回房間看看！</button>
      </div>
    </div>
  )
}
