import { getReverbIR, monitorWetScale } from './reverbIR'

export type SidetoneTone = 'natural' | 'warm' | 'studio'

const VOCAL_GAIN = 1.65
const gainReduction = Float32Array.from({ length: 1025 }, (_, index) => {
  const envelope = Math.max(0, index / 512 - 1)
  return VOCAL_GAIN / Math.hypot(1, VOCAL_GAIN * envelope / 0.42) - VOCAL_GAIN
})

export function createVocalTone(ctx: BaseAudioContext, tone: Exclude<SidetoneTone, 'natural'>) {
  function filter(type: BiquadFilterType, frequency: number, gain: number, quality: number) {
    const node = ctx.createBiquadFilter()
    node.type = type
    node.frequency.value = Math.min(frequency, ctx.sampleRate * 0.46)
    node.gain.value = gain
    node.Q.value = quality
    return node
  }

  const input = filter('highpass', 55, 0, -3)
  const filters = tone === 'warm'
    ? [filter('lowshelf', 210, 2.5, 1), filter('highshelf', 6500, -0.75, 1)]
    : [
        filter('peaking', 195, 3.2, 0.85),
        filter('peaking', 1100, -1.6, 1.05),
        filter('highshelf', 5200, 1.35, 1),
      ]
  const output = ctx.createGain()
  const nodes: AudioNode[] = [input, ...filters, output]
  let previous = input
  for (const node of filters) {
    previous.connect(node)
    previous = node
  }
  previous.connect(output)
  if (tone === 'studio') {
    const rectifier = ctx.createWaveShaper()
    rectifier.curve = new Float32Array([1, 0, 1])
    const envelope = filter('lowpass', 22, 0, -6)
    const reduction = ctx.createWaveShaper()
    reduction.curve = gainReduction
    output.gain.value = VOCAL_GAIN
    previous.connect(rectifier)
    rectifier.connect(envelope)
    envelope.connect(reduction)
    reduction.connect(output.gain)
    nodes.push(rectifier, envelope, reduction)
  }
  return { input, output, nodes }
}

let peakCurve: Float32Array<ArrayBuffer> | undefined

export function createMonitorLimiter(ctx: BaseAudioContext) {
  if (!peakCurve) {
    peakCurve = new Float32Array(4097)
    for (let index = 0; index < peakCurve.length; index++) {
      const sample = index * 2 / (peakCurve.length - 1) - 1
      const amplitude = Math.abs(sample)
      peakCurve[index] = amplitude <= 0.68
        ? sample
        : Math.sign(sample) * (0.68 + 0.3 * Math.tanh((amplitude - 0.68) / 0.3))
    }
  }
  const limiter = ctx.createWaveShaper()
  limiter.curve = peakCurve
  limiter.oversample = 'none'
  return limiter
}

export function connectSidetone(source: AudioNode, tone: SidetoneTone, space: number) {
  const ctx = source.context
  const volume = ctx.createGain()
  volume.gain.value = 0
  const nodes: AudioNode[] = [volume]
  let input: AudioNode = volume
  let room: GainNode | undefined
  let roomScale = 0

  function setSpace(amount: number) {
    room?.gain.setTargetAtTime(roomScale * amount, ctx.currentTime, 0.015)
  }

  function disconnect() {
    try { source.disconnect(input) } catch {}
    for (const node of nodes) node.disconnect()
  }

  try {
    if (tone === 'natural') {
      volume.connect(ctx.destination)
    } else {
      const voice = createVocalTone(ctx, tone)
      input = voice.input
      const limiter = createMonitorLimiter(ctx)
      nodes.push(...voice.nodes, limiter)
      voice.output.connect(volume)
      volume.connect(limiter)
      limiter.connect(ctx.destination)
      if (tone === 'studio') {
        const impulse = getReverbIR(ctx, 'studio', 2)
        if (impulse) {
          const reverb = ctx.createConvolver()
          room = ctx.createGain()
          nodes.push(reverb, room)
          reverb.normalize = false
          reverb.buffer = impulse
          roomScale = 0.32 * monitorWetScale(impulse)
          room.gain.value = roomScale * space
          voice.output.connect(reverb)
          reverb.connect(room)
          room.connect(volume)
        }
      }
    }
    source.connect(input)
    return { tone, volume, setSpace, disconnect }
  } catch (error) {
    disconnect()
    throw error
  }
}
