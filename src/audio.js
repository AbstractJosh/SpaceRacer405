// Sound effects with the Web Audio API. The .ogg files in public/sounds were rendered with earshot.
// start() loads and decodes everything up front; the AudioContext itself stays suspended until
// setRunning(true), which the game first calls from a key press (browsers require a user gesture).
// Volume: one-shots → sfx bus, engine hum → engine bus, both → master bus → speakers. The pause menu sets
// the three levels with setVolume(); they are remembered in localStorage.
const FILES = ['laser', 'explosion', 'hit', 'win', 'lose', 'launch', 'engine'];
const BUSES = ['master', 'sfx', 'engine'];

export class Sounds {
  constructor() {
    this.ctx = null;
    this.buffers = {};
    this.engine = null;                        // { source, gain } of the looping engine hum
    this.bus = {};                             // one GainNode per entry of BUSES
    this.volume = { master: 1, sfx: 1, engine: 1 };
    try {
      const saved = JSON.parse(localStorage.getItem('volume'));
      for (const name of BUSES) if (typeof saved?.[name] === 'number' && saved[name] >= 0 && saved[name] <= 1) this.volume[name] = saved[name];
    } catch { /* unreadable settings: keep the defaults */ }
  }

  async start() {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    this.ctx.suspend();
    for (const name of BUSES) (this.bus[name] = this.ctx.createGain()).gain.value = this.volume[name];
    this.bus.sfx.connect(this.bus.master);
    this.bus.engine.connect(this.bus.master);
    this.bus.master.connect(this.ctx.destination);
    await Promise.all(FILES.map(async (name) => {
      const data = await (await fetch(`sounds/${name}.ogg`)).arrayBuffer();
      this.buffers[name] = await this.ctx.decodeAudioData(data);
    }));
    // The engine hum loops for the whole session; setEngine() changes its pitch and level with the speed.
    const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    source.buffer = this.buffers.engine;
    source.loop = true;
    gain.gain.value = 0;
    source.connect(gain).connect(this.bus.engine);
    source.start();
    this.engine = { source, gain };
  }

  // One-shot. rate changes the pitch (a little random variation keeps repeated shots from sounding identical).
  play(name, volume = 1, rate = 1) {
    const buffer = this.buffers[name];
    if (!buffer) return;                       // not loaded yet
    const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    gain.gain.value = volume;
    source.connect(gain).connect(this.bus.sfx);
    source.start();
  }

  // name: 'master' | 'sfx' | 'engine', value 0 … 1.
  setVolume(name, value) {
    this.volume[name] = value;
    this.bus[name].gain.value = value;
    localStorage.setItem('volume', JSON.stringify(this.volume));
  }

  setEngine(throttle, on) {
    if (!this.engine) return;
    this.engine.source.playbackRate.value = 0.8 + 0.6 * throttle;
    this.engine.gain.gain.value = on ? 0.6 + 0.9 * throttle : 0;
  }

  // Freeze all sound together with the game clock (god mode) or keep it silent (start screen).
  setRunning(running) {
    if (!this.ctx) return;
    if (running) this.ctx.resume(); else this.ctx.suspend();
  }
}
