// Christmas Tree's moving effects in the popup: sparkle bursts, confetti, a light flying from a door to the tree, the
// 3-2-1 countdown, a shake, a number counting up and a little message. They're drawn in a layer inside the popup (a
// layer on <body> would be buried when the popup is clicked to the front), and each cleans up after itself. Callers
// check motionOn() first; nothing here plays sound.
const LAYER = "ct-fx";
const GOLD = ["#ffd166", "#fff3c4", "#ffe08a", "#ffffff"];
const FESTIVE = ["#e63946", "#ffd166", "#2a9d8f", "#ffffff", "#4cc9f0", "#ff7bd0", "#9bf6a0"];

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** The popup's effects layer, made the first time. */
function layer(popup) {
  let fx = popup.querySelector(`:scope > .${LAYER}`);
  if (!fx) {
    fx = document.createElement("div");
    fx.className = LAYER;
    fx.setAttribute("aria-hidden", "true");
    popup.appendChild(fx);
  }
  return fx;
}

/** The centre of an element, in the effects layer's coordinates. */
export function centreOf(popup, element) {
  const box = popup.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2 - box.left - popup.clientLeft,
    y: rect.top + rect.height / 2 - box.top - popup.clientTop,
  };
}

function particle(popup, x, y, text, colour, size) {
  const span = document.createElement("span");
  span.className = "ct-particle";
  span.textContent = text;
  span.style.left = `${x}px`;
  span.style.top = `${y}px`;
  span.style.setProperty("--ct-colour", colour);
  span.style.fontSize = `${size}px`;
  layer(popup).appendChild(span);
  return span;
}

function animateAndRemove(element, keyframes, options) {
  if (!element.animate) {
    element.remove();
    return Promise.resolve();
  }
  const animation = element.animate(keyframes, { fill: "forwards", ...options });
  return animation.finished.catch(() => {}).then(() => element.remove());
}

/** Sparkles bursting out from (x, y). */
export function burst(popup, x, y, { count = 16, spread = 70, colours = GOLD, glyphs = ["✦", "✧", "•", "✦"] } = {}) {
  const done = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
    const distance = spread * (0.45 + Math.random() * 0.55);
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance + 18; // a little gravity
    const span = particle(popup, x, y, pick(glyphs), pick(colours), 9 + Math.random() * 9);
    done.push(
      animateAndRemove(
        span,
        [
          { transform: "translate(-50%, -50%) scale(0.3)", opacity: 1 },
          { transform: `translate(calc(-50% + ${dx * 0.8}px), calc(-50% + ${dy * 0.6}px)) scale(1.1)`, opacity: 1 },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.6) rotate(90deg)`, opacity: 0 },
        ],
        { duration: 700 + Math.random() * 500, easing: "cubic-bezier(.2,.7,.3,1)" }
      )
    );
  }
  return Promise.all(done);
}

/** Confetti and snowflakes falling over the whole popup. */
export function confetti(popup, { count = 70, duration = 2600 } = {}) {
  const fx = layer(popup);
  const width = fx.clientWidth || popup.clientWidth;
  const height = fx.clientHeight || popup.clientHeight;
  const done = [];
  for (let i = 0; i < count; i++) {
    const x = Math.random() * width;
    const glyph = i % 5 === 0 ? "❄" : i % 7 === 0 ? "✦" : "▬";
    const span = particle(popup, x, -20, glyph, pick(FESTIVE), glyph === "▬" ? 9 : 12 + Math.random() * 6);
    const drift = (Math.random() - 0.5) * 120;
    const spin = (Math.random() - 0.5) * 1080;
    done.push(
      animateAndRemove(
        span,
        [
          { transform: "translate(-50%, 0) rotate(0deg)", opacity: 1 },
          { transform: `translate(calc(-50% + ${drift}px), ${height + 40}px) rotate(${spin}deg)`, opacity: 0.9 },
        ],
        { duration: duration * (0.7 + Math.random() * 0.6), delay: Math.random() * 600, easing: "ease-in" }
      )
    );
  }
  return Promise.all(done);
}

/** A glowing light flying in an arc from one element to another. Resolves when it lands. */
export function flyLight(popup, from, to, { duration = 900, colour = "#ffd166" } = {}) {
  const start = centreOf(popup, from);
  const end = centreOf(popup, to);
  const dot = document.createElement("span");
  dot.className = "ct-flying-light";
  dot.style.left = "0px";
  dot.style.top = "0px";
  dot.style.setProperty("--ct-colour", colour);
  layer(popup).appendChild(dot);
  // A curve that rises above both ends
  const control = { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - 90 };
  const frames = [];
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = (1 - t) * (1 - t) * start.x + 2 * (1 - t) * t * control.x + t * t * end.x;
    const y = (1 - t) * (1 - t) * start.y + 2 * (1 - t) * t * control.y + t * t * end.y;
    frames.push({ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${1 + Math.sin(t * Math.PI) * 0.6})` });
  }
  // A trail of sparkles behind it
  const trail = setInterval(() => {
    const box = dot.getBoundingClientRect();
    const here = centreOf(popup, { getBoundingClientRect: () => box });
    const spark = particle(popup, here.x, here.y, "✦", pick(GOLD), 8 + Math.random() * 5);
    animateAndRemove(
      spark,
      [
        { transform: "translate(-50%, -50%) scale(1)", opacity: 0.9 },
        { transform: `translate(-50%, calc(-50% + 16px)) scale(0.2)`, opacity: 0 },
      ],
      { duration: 600 }
    );
  }, 45);
  return animateAndRemove(dot, frames, { duration, easing: "ease-in-out" }).then(() => clearInterval(trail));
}

/** "3", "2", "1" over an element, calling onTick(n) as each appears. Resolves when it's over. */
export async function countdown(popup, over, onTick = () => {}, { from = 3, step = 750 } = {}) {
  const { x, y } = centreOf(popup, over);
  for (let n = from; n >= 1; n--) {
    onTick(n);
    const number = particle(popup, x, y, String(n), "#ffffff", 72);
    number.classList.add("ct-countdown");
    animateAndRemove(
      number,
      [
        { transform: "translate(-50%, -50%) scale(2.2)", opacity: 0 },
        { transform: "translate(-50%, -50%) scale(1)", opacity: 1, offset: 0.2 },
        { transform: "translate(-50%, -50%) scale(0.92)", opacity: 1, offset: 0.75 },
        { transform: "translate(-50%, -50%) scale(0.7)", opacity: 0 },
      ],
      { duration: step, easing: "ease-out" }
    );
    await wait(step);
  }
}

/** A gentle shake, side to side. */
export function shake(element) {
  element?.animate?.(
    [
      { transform: "translateX(0)" },
      { transform: "translateX(-6px)" },
      { transform: "translateX(5px)" },
      { transform: "translateX(-3px)" },
      { transform: "translateX(2px)" },
      { transform: "translateX(0)" },
    ],
    { duration: 450, easing: "ease-in-out" }
  );
}

/** A rattle: a locked door trying to open. */
export function rattle(element) {
  element?.animate?.(
    [
      { transform: "rotate(0)" },
      { transform: "rotate(-5deg)" },
      { transform: "rotate(4deg)" },
      { transform: "rotate(-3deg)" },
      { transform: "rotate(2deg)" },
      { transform: "rotate(0)" },
    ],
    { duration: 380 }
  );
}

/**
 * Count the number in `element` up from `from` to `to` over `ms`, then leave `text` (the exact figure, e.g. "99.5").
 * Timers rather than animation frames, so it finishes even in a background tab.
 */
export function countUp(element, from, to, text, ms = 1200) {
  if (!element) return;
  const decimals = (String(text).split(".")[1] || "").length;
  const steps = Math.max(1, Math.round(ms / 40));
  let i = 0;
  const timer = setInterval(() => {
    i++;
    if (i >= steps || !element.isConnected) {
      clearInterval(timer);
      element.textContent = `${text}% lit`;
      return;
    }
    const t = i / steps;
    const eased = 1 - Math.pow(1 - t, 3);
    element.textContent = `${(from + (to - from) * eased).toFixed(decimals)}% lit`;
  }, 40);
}

/** A short message over the popup's picture (or its middle), fading after a few seconds. */
export function toast(popup, text, { near = null, ms = 3200 } = {}) {
  const fx = layer(popup);
  const where = near ? centreOf(popup, near) : { x: fx.clientWidth / 2, y: fx.clientHeight / 3 };
  const note = document.createElement("div");
  note.className = "ct-toast";
  note.textContent = text; // the layer is aria-hidden: what a toast says is also in the popup's own text
  note.style.left = `${where.x}px`;
  note.style.top = `${where.y}px`;
  fx.appendChild(note);
  return animateAndRemove(
    note,
    [
      { transform: "translate(-50%, -30%) scale(0.85)", opacity: 0 },
      { transform: "translate(-50%, -50%) scale(1)", opacity: 1, offset: 0.1 },
      { transform: "translate(-50%, -50%) scale(1)", opacity: 1, offset: 0.85 },
      { transform: "translate(-50%, -70%) scale(1)", opacity: 0 },
    ],
    { duration: ms }
  );
}

/** Take away any effects still running (the popup is being redrawn or closed). */
export function clearEffects(popup) {
  popup.querySelector(`:scope > .${LAYER}`)?.replaceChildren();
}
