let ctx, noise;
export function initSound() {
  if (ctx) { ctx.resume(); return; }
  ctx = new AudioContext();
  noise = ctx.createBuffer(1, ctx.sampleRate * .25, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
}
export function shotSound(volume) {
  if (!ctx) return;
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noise; f.type = 'lowpass'; f.frequency.value = 800 + volume * 3000; g.gain.value = volume * .5;
  src.connect(f).connect(g).connect(ctx.destination); src.start();
}
export function beep(freq) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = freq; g.gain.setValueAtTime(.15, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .12);
  o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + .12);
}
