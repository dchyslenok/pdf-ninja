// Synthesized ambience — moonlit wind + sparse ember crackle, built
// with WebAudio so no audio files ship. Ported from art-tmp/js/main.js.
// Numbers per docs/EFFECTS.md §7. Master gain peaks at 0.11 × volume.

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** The audio handle returned by {@link buildAudio}. */
export interface AmbientAudio {
  ctx: AudioContext;
  setOn(on: boolean): void;
  destroy(): void;
}

export function buildAudio(getVolume: () => number): AmbientAudio {
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ac = new AudioCtor();
  const master = ac.createGain();
  master.gain.value = 0;
  master.connect(ac.destination);

  // wind: looped noise → lowpass whose cutoff slowly wanders
  const len = ac.sampleRate * 4;
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

  const noise = ac.createBufferSource();
  noise.buffer = buf;
  noise.loop = true;

  const wind = ac.createBiquadFilter();
  wind.type = "lowpass";
  wind.frequency.value = 320;
  wind.Q.value = 0.8;

  const windGain = ac.createGain();
  windGain.gain.value = 0.5;

  const lfo = ac.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ac.createGain();
  lfoGain.gain.value = 180;
  lfo.connect(lfoGain).connect(wind.frequency);

  noise.connect(wind).connect(windGain).connect(master);
  noise.start();
  lfo.start();

  // crackle: sparse tiny bandpassed pops
  let crackleTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleCrackle() {
    crackleTimer = setTimeout(() => {
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rand(0.7, 1.6);
      const bp = ac.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = rand(1800, 5200);
      bp.Q.value = 9;
      const g = ac.createGain();
      const t0 = ac.currentTime;
      g.gain.setValueAtTime(rand(0.05, 0.16), t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + rand(0.04, 0.14));
      src.connect(bp).connect(g).connect(master);
      src.start(t0, rand(0, 3), 0.2);
      scheduleCrackle();
    }, rand(180, 1400));
  }
  scheduleCrackle();

  return {
    ctx: ac,
    setOn(on) {
      ac.resume();
      const vol = getVolume();
      master.gain.cancelScheduledValues(ac.currentTime);
      master.gain.linearRampToValueAtTime(on ? 0.11 * vol : 0, ac.currentTime + 0.6);
    },
    destroy() {
      clearTimeout(crackleTimer);
      try {
        noise.stop();
        lfo.stop();
      } catch {
        /* already stopped */
      }
      ac.close();
    },
  };
}
