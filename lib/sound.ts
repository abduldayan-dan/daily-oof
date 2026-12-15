/**
 * The kill sound.
 *
 * Synthesised rather than loaded: a sample would be a file to host, a request
 * on every page and a licence to check, for 90 milliseconds of noise. Two
 * oscillators and a gain envelope cost nothing and ship nothing.
 *
 * A short dry drop — a fifth falling to its root — which reads as "done" rather
 * than as a notification. Loud enough to be felt, quiet enough to use in an
 * open-plan office, and off by default regardless.
 */

let ctx: AudioContext | null = null

/**
 * Created on first play, never on load. Browsers refuse to start an audio
 * context outside a user gesture, and completing a task is one; constructing it
 * eagerly would leave a suspended context and a console warning on every visit.
 */
function context(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (ctx) return ctx
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    ctx = new Ctor()
  } catch {
    return null
  }
  return ctx
}

/** One note: a triangle with a fast attack and a short exponential tail. */
function note(
  audio: AudioContext,
  frequency: number,
  startAt: number,
  duration: number,
  peak: number,
) {
  const osc = audio.createOscillator()
  const gain = audio.createGain()

  osc.type = 'triangle'
  osc.frequency.setValueAtTime(frequency, startAt)

  // Ramping from a tiny non-zero value: exponentialRampToValueAtTime refuses to
  // touch zero, and a linear fade on a short note clicks audibly at the end.
  gain.gain.setValueAtTime(0.0001, startAt)
  gain.gain.exponentialRampToValueAtTime(peak, startAt + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration)

  osc.connect(gain).connect(audio.destination)
  osc.start(startAt)
  osc.stop(startAt + duration + 0.02)
}

/**
 * Play it. Silent and harmless if audio is unavailable, blocked, or the
 * context is still suspended — a task that completed is not worth an error.
 */
export function playKill() {
  const audio = context()
  if (!audio) return

  // Safari suspends the context when the tab is backgrounded and does not
  // always resume it on its own.
  if (audio.state === 'suspended') void audio.resume()

  const now = audio.currentTime
  note(audio, 659.25, now, 0.07, 0.07) // E5
  note(audio, 440.0, now + 0.055, 0.12, 0.055) // A4
}
