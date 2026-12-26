import { Euler, Group, Matrix4, MeshStandardMaterial, Quaternion } from 'three'
import { sculpt } from './forms.mjs'
import { ink, boomerang, pilot, pilotEyes, pilotEars, suit, sleeve, glove, boot, ribbon } from './models.mjs'
import { helmet, optics, crest, armor, pack, pauldron, gauntlet, greave } from './knight.mjs'
import { fox, foxEyes, foxEar, tunic, mantle, tail, upper, claw, paw } from './fox.mjs'

const recipes = {
  pip: { head:pilot, eyes:pilotEyes, ears:pilotEars, suit, sleeve, glove, boot, ribbon, eyeHeight:.184 },
  bolt: { head:helmet, eyes:optics, ears:crest, suit:armor, sleeve:pauldron, glove:gauntlet, boot:greave,
    ribbon:pack, eyeHeight:.277 },
  ember: { head:fox, eyes:foxEyes, ears:foxEar, suit:tunic, sleeve:upper, glove:claw, boot:paw,
    ribbon:mantle, eyeHeight:.215 },
}

const mint = '#39ffe0'
const tau = 2 * Math.PI
const { sin, cos } = Math
const clamp = x => Math.max(0, Math.min(1, x))
function ease(x) {
  const t = clamp(x)
  return t*t*(3-2*t)
}

function vinyl() {
  return new MeshStandardMaterial({ name: 'Enamel', vertexColors: true, roughness: .7, metalness: .03 })
}

function joint(parent, name, x = 0, y = 0, z = 0) {
  const group = new Group()
  group.name = name
  group.position.set(x, y, z)
  parent?.add(group)
  return group
}

// 中心是公開的飛行位置，平鋪在 XZ 平面。旋轉、定位、釋放由呼叫端管理。
export function createBlade(color = mint) {
  const blade = joint(null, 'Blade')
  sculpt(blade, vinyl(), form => boomerang(form, color))
  return blade
}

export function createActor(id, color = mint) {
  if (!Object.hasOwn(recipes,id)) throw Error('未知角色')
  const model = recipes[id]
  const material = vinyl()
  const root = joint(null, id)
  const hips = joint(root, 'Hips', 0,.32)
  const body = joint(hips, 'Spine', 0,.075)
  const head = joint(body, 'Head', 0,.27)
  const eyes = joint(head, 'Eyes', 0,model.eyeHeight)
  const scarf = joint(body, 'Scarf', 0,.207,-.194)
  const plume = joint(hips, 'Tail', 0,-.02,-.161)
  const part = (pivot, fn, ...args) => sculpt(pivot,material,f => fn(f,...args))
  part(body,model.suit,color)
  part(head,model.head,color)
  part(eyes,model.eyes)
  part(scarf,model.ribbon,color)
  if (id === 'ember') part(plume,tail)

  const limbs = [-1,1].map(s => {
    const side = s === 1 ? 'L' : 'R'
    const ear = id === 'bolt' ? joint(head, 'Ear_'+side, 0,.61,-.036)
      : joint(head, 'Ear_'+side, s*.156,id === 'pip' ? .488 : .372,-.057)
    const arm = joint(body, 'Arm_'+side, s*.205,.145)
    const hand = joint(arm, 'Forearm_'+side, 0,-.126)
    const leg = joint(hips, 'Thigh_'+side, s*.111,0)
    const foot = joint(leg, 'Shin_'+side, 0,-.145)
    part(ear,model.ears,s,color)
    part(arm,model.sleeve,color)
    part(hand,model.glove,s)
    sculpt(leg,material,({ oval }) => oval(ink,0,-.058,0,.089,.127,.083,.82))
    const shoe = part(foot,model.boot,color)
    return { s, ear, arm, hand, leg, foot, sole:shoe.geometry.getAttribute('position').array }
  })
  const socket = joint(limbs[1].hand,'Grip',.058,-.119,.073)
  const blade = joint(socket, 'Held', 0,0,-.09)
  part(blade,boomerang,color)
  const wrist = new Euler(), angle = new Quaternion()
  const support = new Matrix4()

  // 跑停、低身與踢腿都以實際鞋底找最低點。只調角色內的骨盆，不碰腳下的物理原點。
  function stand() {
    hips.updateMatrix()
    let low = 0
    for (const {leg,foot,sole} of limbs) {
      leg.updateMatrix()
      foot.updateMatrix()
      const m = support.multiplyMatrices(hips.matrix,leg.matrix).multiply(foot.matrix).elements
      for (let i = 0; i < sole.length; i += 3) {
        low = Math.min(low,m[1]*sole[i]+m[5]*sole[i+1]+m[9]*sole[i+2]+m[13])
      }
    }
    return -low
  }

  // 不累積上一幀的姿勢。由顯示層傳入招式相位，跳刻、重連或定格都可直接重建。
  function pose(action = 'idle', progress = 0, time = 0, held = true, moving = false) {
    const p = clamp(progress)
    const walking = action === 'run'
    const run = walking || (moving && ['throw','catch','slash','parry'].includes(action)) ? 1 : 0
    const cycle = time*tau*60/26, stride = run*sin(cycle)
    const beat = run ? cycle : time*tau*60/(action === 'win' ? 75 : 222)
    const pulse = sin(Math.PI*p), breath = sin(2*beat)
    const dash = action === 'dash' ? .84+.16*pulse : 0
    const stop = action === 'stop' ? 1-ease(p) : 0
    const win = action === 'win' ? 1 : 0
    const fall = action === 'fall' ? p : 0
    const fling = action === 'throw' ? (held ? ease((p-.52)/.48) : 1-ease(p)) : 0
    const wind = action === 'throw' && held ? (.72+.28*ease(p*2))*(1-fling) : 0
    const grab = action === 'catch' ? 1-ease(p) : 0
    const guard = action === 'parry' ? .87+.13*pulse : 0
    const kick = action === 'kick' ? .52+.48*pulse : 0
    const recall = action === 'recall' ? .79+.21*sin(2*p*Math.PI)**2 : 0
    const slash = action === 'slash' ? 1 : 0
    const sweep = slash*(1-2*ease(p))
    const jump = win * Math.abs(sin(beat))
    const yaw = .89*wind - .85*fling - .19*stride + .93*sweep + .34*kick + .16*win*sin(beat)-.12*guard
    const lean = .24*run + .79*dash - .28*stop - .29*kick + .19*fling + .11*slash + .12*guard

    hips.position.set(-.056*kick,0,0)
    hips.rotation.set(-.98*fall, .11*stride, -.055*stride + 1.22*fall)
    body.position.y = .075+.013*breath
    body.rotation.set(lean, yaw, .026*breath-.18*wind-.15*kick+.14*win*sin(beat),'YXZ')
    head.rotation.set(-.11-.025*breath-lean*.51-.14*win-.08*recall,-.64*yaw+.09*cos(beat),
      -.031*breath+.044*stride+.09*win*sin(beat))
    eyes.scale.y = Math.max(.08, Math.min(1, Math.abs((time%3.7)-2.65)*16))
    if (id !== 'bolt') scarf.rotation.set(.055*breath+.67*run+.73*dash+.36*recall,.14*stride+.24*breath,.08*breath)
    plume.rotation.set(-.18*run-.52*dash,.16*breath+.21*stride,.08*breath+.26*run+.21*kick)
    for (const { s, arm, hand, leg, foot, ear } of limbs) {
      const left = s === 1
      if (id === 'bolt') ear.rotation.set(-.23*run-.36*dash+.11*jump,.09*breath,.055*stride)
      else if (id === 'ember') ear.rotation.set(.05-.13*run-.43*dash+.08*breath,.17*s,-s*(.41+.052*breath+.16*win))
      else ear.rotation.set(.09-.15*run-.53*dash+.06*breath+.08*s*stride+.21*jump,
        .17*s,-s*(.39+.08*s+.044*breath+.21*win+.35*fall))
      const knee = left ? kick : 0
      const swing = stride*s
      const bend = run * Math.max(0, cos(cycle)*s)
      leg.rotation.set(-swing*.96+(.94+.08*s)*dash-s*.37*stop-1.46*knee+.26*jump*s+.5*fall*s,
        s*.19,s*(.13+.1*stop+.23*dash+.23*jump+.44*fall))
      foot.rotation.set(bend*.89+.49*Math.abs(swing)+.91*dash-.12*knee+.34*stop*s,0,-s*.13)
      const pitch = -.18-.14*s+(walking ? swing*.86 : 0)+.31*dash+.35*stop
        + (left ? wind*.54-1.26*fling-grab*1.13-.98*guard-1.06*slash-1.65*recall :
          -1.39*wind+.38*fling-1.46*guard-.93*recall+.42*slash)
      const wide = .41+.026*breath+.2*dash+.46*stop+.62*kick+(left ? 1.52 : 1.82)*fall
        + win*(left ? 1.5+.03*breath : 1.76+.17*breath)
        + (left ? 1.18*wind-.26*slash-.43*guard : .31*fling-.4*guard)
      arm.position.z = guard * (left ? .068 : .038)
      arm.rotation.set(pitch, left ? -.2*slash-.24*guard : .33*guard, s*wide)
      hand.rotation.set(-.54-(walking ? .38 : 0)+.37*dash+.41*guard+.37*fling-.13*grab+.5*fall,0,0)
    }
    hips.position.y = action === 'fall' ? .32+.18*sin(fall*Math.PI)-1.55*fall**3 :
      stand()+.18*jump+.095*ease((Math.abs(stride)-.62)/.38)+.015*dash
    // 握點沿拳套外緣移動，抬手時立刃避開大頭盔，擋鏢與平揮改握在掌心前緣。
    wrist.set(1.16+.67*guard-1.12*slash-.65*dash-.11*wind,
      -.21+.29*guard+3.23*slash-.64*wind,
      -1.27+.051*breath+1.15*guard+1.27*slash+.22*wind-.12*dash+.05*win,'ZXY')
    const { arm, hand } = limbs[1]
    socket.quaternion.multiplyQuaternions(arm.quaternion,hand.quaternion).invert()
    const pad = id === 'bolt' ? .026*(win+grab)+.008*run : 0
    socket.position.set(.087+.009*run-.132*guard-.039*slash+pad,.04+.016*wind-.038*guard-.042*slash,
      .048+.051*guard+.054*slash).applyQuaternion(socket.quaternion)
    socket.position.y -= .119
    socket.position.z += .006
    socket.quaternion.multiply(angle.setFromEuler(wrist))
    socket.visible = held
  }
  pose()
  return {
    root, pose,
    dispose() {
      root.removeFromParent()
      root.traverse(node => node.geometry?.dispose())
      material.dispose()
    }
  }
}
