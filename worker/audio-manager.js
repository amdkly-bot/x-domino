// All sound is synthesized locally. These short original phrases use Hijaz on D.
const cafePhrases = [
  [[0, 0], [1.5, 7], [2.5, 8], [3, 7], [5, 4], [6, 1], [7.5, 0]],
  [[0, -5], [1, 0], [2.5, 1], [3, 4], [4.5, 5], [6, 4], [7, 0]],
  [[0, 7], [2, 12], [3, 10], [4.5, 8], [5, 7], [6.5, 4], [8, 5]],
  [[0, 5], [1.5, 4], [2.5, 1], [4, 0], [5.5, -5], [7.5, 0]]
];

const SFX_COOLDOWNS_MS = { hover: 55, pick: 40 };
const MAX_EFFECT_NODES = 24;

class AudioManager {
  constructor() {
    this.channels = { ambience: { volume: 0.35, muted: false }, effects: { volume: 0.72, muted: false } };
    try {
      const saved = JSON.parse(localStorage.getItem('xdomino.audio.v1'));
      for (const key of Object.keys(this.channels)) {
        if (typeof saved?.[key]?.muted === 'boolean') this.channels[key].muted = saved[key].muted;
        if (Number.isFinite(saved?.[key]?.volume)) this.channels[key].volume = Math.max(0, Math.min(1, saved[key].volume));
      }
    } catch {}
    this.nodes = { ambience: new Set(), effects: new Set() };
    this.buses = {};
    this.master = null;
    this.limiter = null;
    this.ambienceDuck = null;
    this.duckTimer = null;
    this.duckLevel = 1;
    this.tension = 0;
    this.lastPlayedAt = {};
    this.phrase = 0;
    this.inTable = false;
    this.nextPhrase = null;
    this.unlocked = false;
    this.onGesture = () => this.unlock();
    if (typeof document !== 'undefined') {
      // Safari can unlock on touchend even when pointerdown is not an allowed gesture.
      for (const event of ['pointerup', 'touchend', 'keydown']) document.addEventListener(event, this.onGesture, { passive: true });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this.stopAmbience();
          this.stopSources('effects');
          this.context?.suspend().catch(() => {});
        } else if (this.unlocked) this.unlock();
      });
    }
  }

  get(channel) { return { ...this.channels[channel] }; }

  set(channel, options = {}) {
    const setting = this.channels[channel];
    if (!setting) return;
    if (typeof options.muted === 'boolean') setting.muted = options.muted;
    if (Number.isFinite(options.volume)) setting.volume = Math.max(0, Math.min(1, options.volume));
    try { localStorage.setItem('xdomino.audio.v1', JSON.stringify(this.channels)); } catch {}
    this.applyLevel(channel);
    if (channel === 'ambience') this.syncAmbience();
    return this.get(channel);
  }

  setTension(ratio) {
    if (!Number.isFinite(ratio)) return this.tension;
    const clamped = Math.max(0, Math.min(1, ratio));
    // Hysteresis prevents rapid flip-flopping near the threshold.
    if (this.tension === 0 && clamped >= 0.72) this.tension = 1;
    else if (this.tension === 1 && clamped <= 0.58) this.tension = 0;
    return this.tension;
  }

  applyLevel(channel) {
    const bus = this.buses[channel];
    if (!bus) return;
    const { muted, volume } = this.channels[channel];
    bus.gain.setTargetAtTime(muted ? 0 : volume * volume, this.context.currentTime, 0.012);
  }

  duckAmbience(depth = 0.45, holdMs = 520) {
    if (!this.ambienceDuck || !this.context) return;
    const target = Math.max(0.15, Math.min(1, depth));
    const now = this.context.currentTime;
    this.duckLevel = Math.min(this.duckLevel, target);
    this.ambienceDuck.gain.setTargetAtTime(this.duckLevel, now, 0.025);
    clearTimeout(this.duckTimer);
    this.duckTimer = setTimeout(() => {
      this.duckLevel = 1;
      if (this.ambienceDuck && this.context) {
        this.ambienceDuck.gain.setTargetAtTime(1, this.context.currentTime, 0.22);
      }
      this.duckTimer = null;
    }, Math.max(120, holdMs));
  }

  vary(base, spread = 0.06) {
    return base * (1 + (Math.random() * 2 - 1) * spread);
  }

  async unlock() {
    if (typeof window === 'undefined' || document.hidden) return;
    let initializingContext;
    try {
      if (!this.context) {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        const ctx = initializingContext = this.context = new Context();
        this.master = ctx.createGain();
        if (this.master.gain) this.master.gain.value = 0.94;
        if (typeof ctx.createDynamicsCompressor === 'function') {
          const limiter = this.limiter = ctx.createDynamicsCompressor();
          if (limiter.threshold) limiter.threshold.value = -10;
          if (limiter.knee) limiter.knee.value = 14;
          if (limiter.ratio) limiter.ratio.value = 8;
          if (limiter.attack) limiter.attack.value = 0.004;
          if (limiter.release) limiter.release.value = 0.16;
          this.master.connect(limiter);
          limiter.connect(ctx.destination);
        } else {
          this.limiter = null;
          this.master.connect(ctx.destination);
        }
        this.ambienceDuck = ctx.createGain();
        if (this.ambienceDuck.gain) this.ambienceDuck.gain.value = 1;
        this.ambienceDuck.connect(this.master);
        for (const channel of Object.keys(this.channels)) {
          this.buses[channel] = ctx.createGain();
          this.buses[channel].gain.value = 0;
          this.buses[channel].connect(channel === 'ambience' ? this.ambienceDuck : this.master);
          this.applyLevel(channel);
        }
        // The same short burst feeds the felt, ivory, handclap and cafe filters.
        this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 2), ctx.sampleRate);
        const samples = this.noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      initializingContext = null;
      if (this.context.state !== 'running') await this.context.resume();
      this.unlocked = this.context.state === 'running';
      if (this.unlocked) this.syncAmbience();
    } catch {
      this.unlocked = false;
      if (initializingContext) {
        this.context = null;
        this.buses = {};
        this.master = null;
        this.limiter = null;
        this.ambienceDuck = null;
        await initializingContext.close().catch(() => {});
      }
    }
  }

  active(value) {
    this.inTable = Boolean(value);
    if (!this.inTable) this.tension = 0;
    this.syncAmbience();
  }

  stopSources(channel) {
    for (const node of this.nodes[channel]) {
      try { node.stop(); } catch {}
    }
  }

  stopAmbience() {
    clearTimeout(this.nextPhrase);
    this.nextPhrase = null;
    clearTimeout(this.duckTimer);
    this.duckTimer = null;
    this.duckLevel = 1;
    if (this.ambienceDuck && this.context) {
      this.ambienceDuck.gain.setTargetAtTime(1, this.context.currentTime, 0.02);
    }
    this.stopSources('ambience');
  }

  startSource(channel, source, stages, time, duration, amplitude, attack) {
    if (channel === 'effects' && this.nodes.effects.size >= MAX_EFFECT_NODES) return;
    const ctx = this.context;
    const envelope = ctx.createGain();
    const end = time + duration;
    envelope.gain.setValueAtTime(0.00001, time);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.00002, amplitude), time + attack);
    envelope.gain.exponentialRampToValueAtTime(0.00001, end);
    let last = source;
    for (const stage of stages) { last.connect(stage); last = stage; }
    last.connect(envelope);
    envelope.connect(this.buses[channel]);
    this.nodes[channel].add(source);
    source.onended = () => {
      this.nodes[channel].delete(source);
      for (const node of [source, ...stages, envelope]) node.disconnect();
    };
    source.start(time);
    source.stop(end + 0.01);
  }

  tone(channel, time, frequency, duration, gain, type = 'sine', endFrequency = frequency, attack = 0.004) {
    const osc = this.context.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, time);
    if (frequency !== endFrequency) osc.frequency.exponentialRampToValueAtTime(endFrequency, time + duration);
    this.startSource(channel, osc, [], time, duration, gain, attack);
  }

  rustle(channel, time, frequency, duration, gain, q = 0.85, attack = 0.002) {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = this.context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.value = frequency;
    this.startSource(channel, source, [filter], time, duration, gain, attack);
  }

  pluck(channel, time, frequency, amplitude = 0.12) {
    // Paired oud courses drift slightly apart after the initial plectrum strike.
    this.tone(channel, time, frequency, 0.86, amplitude, 'triangle');
    this.tone(channel, time + 0.006, frequency * 1.003, 0.68, amplitude * 0.62, 'sine');
    this.tone(channel, time, frequency * 2.01, 0.20, amplitude * 0.34);
    this.rustle(channel, time, 2150, 0.025, amplitude * 0.43);
  }

  syncAmbience() {
    const setting = this.channels.ambience;
    if (!this.inTable || !this.unlocked || this.context?.state !== 'running' || document.hidden || setting.muted || !setting.volume) {
      this.stopAmbience();
      return;
    }
    if (this.nextPhrase !== null) return;
    const phrase = cafePhrases[this.phrase % cafePhrases.length];
    const tense = this.tension > 0;
    const beat = tense ? 0.40 : 0.47;
    const intervalMs = tense ? 4650 : 5500;
    const start = this.context.currentTime + 0.05;
    for (const [offset, semitone] of phrase) this.pluck('ambience', start + offset * beat, 293.66 * 2 ** (semitone / 12));
    this.pluck('ambience', start, 146.83, 0.085);
    this.pluck('ambience', start + 4.5 * beat, 110, 0.065);
    if (tense) {
      // Subtle cafe table darbuka pulse (dum/tek) during high-stakes rounds.
      for (const offset of [0, 4]) {
        this.tone('ambience', start + offset * beat, 118, 0.16, 0.055, 'sine', 68);
      }
      for (const offset of [2, 6, 7.5]) {
        this.rustle('ambience', start + offset * beat, 2350, 0.038, 0.042, 1.8);
      }
    }
    // Quiet tableside crowd and two formant bands suggest a distant call, without recorded voices.
    this.rustle('ambience', start, 460, tense ? 4.4 : 5.2, 0.10, 0.9, 0.65);
    this.rustle('ambience', start + 1.8, 840, 2.1, 0.07, 1.3, 0.32);
    this.rustle('ambience', start + 2, 1420, 0.80, 0.035, 2.2, 0.16);
    if (this.phrase % 3 === 1) {
      this.tone('ambience', start + 3.2, 1680, 0.23, 0.032);
      this.tone('ambience', start + 3.21, 2741, 0.18, 0.017);
    }
    this.phrase++;
    this.nextPhrase = setTimeout(() => { this.nextPhrase = null; this.syncAmbience(); }, intervalMs);
  }

  play(kind) {
    if (!this.unlocked || this.context?.state !== 'running' || document.hidden || this.channels.effects.muted || !this.channels.effects.volume) return;
    const cooldown = SFX_COOLDOWNS_MS[kind];
    if (cooldown) {
      const nowMs = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
      if (nowMs - (this.lastPlayedAt[kind] || 0) < cooldown) return;
      this.lastPlayedAt[kind] = nowMs;
    }
    const now = this.context.currentTime;
    const tone = (freq, len, gain, delay = 0, type = 'sine', end = freq) =>
      this.tone('effects', now + delay, freq, len, gain, type, end);
    const noise = (freq, len, gain, delay = 0, q = 0.85) =>
      this.rustle('effects', now + delay, freq, len, gain, q);
    const p = (f, s = 0.06) => this.vary(f, s);
    const g = (v, s = 0.12) => this.vary(v, s);
    switch (kind) {
      case 'tile': case 'clack': case 'slap': {
        const pitch = this.vary(1, 0.065);
        const vol = this.vary(1, 0.12);
        noise(3200 * pitch, 0.027, 0.42 * vol);
        tone(1010 * pitch, 0.048, 0.13 * vol);
        tone(620 * pitch, 0.055, 0.17 * vol, 0.006);
        tone(150 * pitch, 0.085, 0.26 * vol, 0.003, 'sine', 80 * pitch);
        break;
      }
      case 'double': {
        const pitch = this.vary(1, 0.045);
        const vol = this.vary(1, 0.08);
        this.duckAmbience(0.6, 420);
        noise(3400 * pitch, 0.034, 0.48 * vol, 0, 1.1);
        noise(1400 * pitch, 0.052, 0.34 * vol, 0.012, 0.9);
        tone(1120 * pitch, 0.055, 0.16 * vol);
        tone(540 * pitch, 0.072, 0.22 * vol, 0.008);
        tone(118 * pitch, 0.13, 0.36 * vol, 0.003, 'sine', 58 * pitch);
        break;
      }
      case 'score': {
        this.duckAmbience(0.55, 480);
        tone(p(587.33, 0.02), 0.14, 0.14, 0, 'triangle');
        tone(p(880, 0.02), 0.17, 0.15, 0.07, 'triangle');
        tone(p(1174.66, 0.02), 0.24, 0.13, 0.14, 'sine');
        break;
      }
      case 'pick': case 'hover':
        noise(p(3300, 0.05), 0.022, g(0.16, 0.1));
        tone(p(1050, 0.05), 0.027, g(0.052, 0.1));
        break;
      case 'knock': case 'pass': case 'give':
        for (const delay of [0, 0.115]) {
          noise(p(850, 0.06), 0.04, g(0.23, 0.1), delay);
          tone(p(161, 0.06), 0.085, g(0.22, 0.1), delay, 'sine', p(105, 0.06));
        }
        break;
      case 'turn': tone(523, 0.16, 0.14); tone(784, 0.24, 0.14, 0.115); break;
      case 'warning':
        this.duckAmbience(0.5, 420);
        tone(480, 0.1, 0.15); tone(390, 0.12, 0.12, 0.12);
        break;
      case 'swap': case 'tarboosh': case 'fez':
        noise(1600, 0.24, 0.22); tone(380, 0.20, 0.10, 0, 'triangle', 1100);
        tone(780, 0.12, 0.07, 0.16, 'sine', 350); break;
      case 'tea':
        tone(p(1208, 0.03), 0.27, 0.16); tone(p(2650, 0.03), 0.19, 0.075); tone(p(1680, 0.03), 0.22, 0.08, 0.085); break;
      case 'coffee':
        tone(p(2180, 0.03), 0.22, 0.14); tone(p(3420, 0.03), 0.18, 0.08, 0.045);
        noise(p(1950, 0.05), 0.14, 0.12, 0.06, 1.4); break;
      case 'shibshib':
        this.duckAmbience(0.52, 420);
        noise(p(1900, 0.08), 0.06, 0.5, 0, 0.8);
        tone(p(290, 0.06), 0.14, 0.34, 0.005, 'triangle', 82);
        break;
      case 'bomb':
        this.duckAmbience(0.38, 650);
        noise(3800, 0.07, 0.16, 0, 1.8);
        noise(p(360, 0.06), 0.34, 0.56, 0.06, 0.65);
        tone(142, 0.36, 0.42, 0.06, 'sine', 34);
        break;
      case 'tomato':
        noise(p(560, 0.06), 0.16, 0.44); tone(p(230, 0.05), 0.19, 0.25, 0, 'sine', 64); break;
      case 'rose': this.pluck('effects', now, 660, 0.13); this.pluck('effects', now + 0.09, 880, 0.11); break;
      case 'applause': case 'clap':
        for (const delay of [0, 0.026, 0.125, 0.154, 0.238]) noise(p(1530, 0.09), 0.08, g(0.29, 0.14), delay);
        break;
      case 'loss': case 'lock':
        this.duckAmbience(0.36, 780);
        [349.23, 311.13, 293.66, 220].forEach((f, i) => this.pluck('effects', now + i * 0.14, f, 0.18)); break;
      case 'win': case 'tayr':
        this.duckAmbience(0.36, 780);
        [293.66, 369.99, 440, 587.33].forEach((f, i) => this.pluck('effects', now + i * 0.11, f, 0.17)); break;
    }
  }
}

const CafeAudio = new AudioManager();
const SoundFX = {
  unlock: () => CafeAudio.unlock(),
  isMuted: () => CafeAudio.get('effects').muted,
  toggleMute: () => CafeAudio.set('effects', { muted: !CafeAudio.get('effects').muted }).muted,
  playYourTurn: () => CafeAudio.play('turn'),
  playTimeWarning: () => CafeAudio.play('warning'),
  playTilePlace: () => CafeAudio.play('tile'),
  playDoubleSlam: () => CafeAudio.play('double'),
  playScoreChime: () => CafeAudio.play('score'),
  playGive: () => CafeAudio.play('give'),
  playSkip: () => CafeAudio.play('pass'),
  playXFinish: () => CafeAudio.play('win'),
  playTayr: () => CafeAudio.play('tayr'),
  playQafla: () => CafeAudio.play('lock'),
  playBalaa: () => CafeAudio.play('loss')
};
