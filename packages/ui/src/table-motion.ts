import { playerName, t } from "./i18n";
import type { TableView } from "./session-types";
import type { PlayerState } from "@railway-winds/connection";
import { esc, liveries } from "./cards";

const svg = document.querySelector<SVGSVGElement>("#board")!;
const ns = "http://www.w3.org/2000/svg";
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const departure = new Audio("/sounds/departure.mp3");
departure.volume = .37;
const turnWhistle = new Audio("/sounds/turn.mp3");
turnWhistle.volume = .35;
let heardTurn: string | undefined;
let retryTurn: string | undefined;
let soundOn = localStorage.getItem("railway-sound") !== "off";

/** Persist the local sound preference for both construction and turn signals. */
export function soundControl() {
  const button = document.querySelector<HTMLButtonElement>("#sound")!;
  function show() {
    button.textContent = soundOn ? t("Sound on") : t("Sound off");
    button.setAttribute("aria-pressed", String(soundOn));
  }
  button.onclick = () => {
    soundOn = !soundOn;
    if (!soundOn) {
      departure.pause();
      turnWhistle.pause();
      retryTurn = undefined;
    }
    localStorage.setItem("railway-sound", soundOn ? "on" : "off");
    show();
  };
  show();
}

/** Sound a short double whistle once for the local player's turn, including consecutive solo turns. */
export function signalTurn(turn?: string, newTable = false) {
  if (newTable) heardTurn = undefined;
  if (!turn || newTable) retryTurn = undefined;
  if (!turn || heardTurn === turn) return;
  heardTurn = turn;
  if (!soundOn) return;
  turnWhistle.currentTime = 0;
  retryTurn = turn;
  playTurnSound();
}
/** Retry a pending turn signal on the first gesture allowed by the browser's autoplay policy. */
function playTurnSound() {
  if (retryTurn && soundOn) {
    const turn = retryTurn;
    void turnWhistle.play().then(() => { if (retryTurn === turn) retryTurn = undefined; }).catch(() => {});
  }
}
document.addEventListener("click", playTurnSound, true);
document.addEventListener("keydown", playTurnSound, true);
function whistle() {
  if (soundOn) {
    departure.currentTime = 0;
    void departure.play().catch(() => { });
  }
}
/** Draw carriages onto the original spaces, and a station house at each occupied city. */
export function paintPieces(view?: TableView, previous?: PlayerState) {
  const state = view?.state;
  const owners = new Map(state?.claimedRoutes.map(c => [c.routeId, c.playerId]));
  const color = (owner: string) => liveries[state!.players.findIndex(p => p.id === owner)];
  let built = false;
  svg.querySelectorAll<SVGGElement>("[data-route]").forEach(g => {
    const owner = owners.get(g.dataset.route!);
    if (owner === g.dataset.owner) {
      if (owner) for (const title of g.querySelectorAll(".carriage title")) title.textContent = playerName(owner, view);
      return;
    }
    g.querySelectorAll(".carriage").forEach(el => el.remove());
    if (!owner) {
      delete g.dataset.owner;
      return;
    }
    g.dataset.owner = owner;
    const fresh = previous && !previous.claimedRoutes.some(c => c.routeId === g.dataset.route);
    g.querySelectorAll(".space").forEach((space, index) => {
      const carriage = document.createElementNS(ns, "g");
      carriage.setAttribute("class", "carriage" + (fresh ? " arrive" : ""));
      carriage.style.setProperty("--delay", index * 85 + "ms");
      carriage.innerHTML = `<title>${esc(playerName(owner, view))}</title><g transform="scale(1.15)"><rect x="-10" y="-4.3" width="20" height="8.6" rx="2" fill="${color(owner)}" stroke="#35423a" stroke-width="1"/>
        <path d="M-6 -1h3m2 0h3m2 0h3" stroke="#fff9e7" stroke-width="2.2"/><path d="M-7 4.5h3m8 0h3" stroke="#364139" stroke-width="2"/></g>`;
      space.append(carriage);
    });
    if (fresh) {
      built = true;
      const line = svg.querySelector<SVGPathElement>('[data-track-line="' + CSS.escape(g.dataset.route!) + '"]');
      if (line && !reduced()) {
        const trace = line.cloneNode(false) as SVGPathElement;
        trace.removeAttribute("data-track-line");
        trace.setAttribute("class", "construction-trace");
        trace.setAttribute("pathLength", "1");
        trace.style.stroke = color(owner);
        line.after(trace);
        trace.animate([{ strokeDashoffset: "1", opacity: .9 }, { strokeDashoffset: "0", opacity: .8, offset: .7 },
        { strokeDashoffset: "0", opacity: 0 }], {
          duration: 350 + g.querySelectorAll(".space").length * 85,
          easing: "ease-out"
        }).onfinish = () => trace.remove();
      }
    }
  });
  const stations = new Map(state?.stations.map(s => [s.city.name, s.playerId]));
  svg.querySelectorAll<SVGGElement>("[data-city]").forEach(g => {
    const owner = stations.get(g.dataset.city!);
    if (g.dataset.owner === owner) {
      const title = g.querySelector(".station-house title");
      if (owner && title) title.textContent = t("{owner} station", { owner: playerName(owner, view) });
      return;
    }
    g.querySelector(".station-house")?.remove();
    if (!owner) {
      delete g.dataset.owner;
      return;
    }
    g.dataset.owner = owner;
    const c = g.querySelector("circle")!;
    const fresh = previous && !previous.stations.some(s => s.city.name === g.dataset.city);
    const group = document.createElementNS(ns, "g");
    group.setAttribute("class", "station-house");
    group.setAttribute("transform", `translate(${c.getAttribute("cx")} ${c.getAttribute("cy")}) scale(1.25)`);
    group.innerHTML = `<title>${esc(t("{owner} station", { owner: playerName(owner, view) }))}</title><g class="${fresh ? "arrive" : ""}"><path d="M-6 0 0-6 6 0v5H-6Z" fill="${color(owner)}" stroke="#fff6dc" stroke-width="1.2"/><path d="M-1.3 5V1h2.6v4" fill="#34483f"/></g>`;
    g.append(group);
  });
  if (built) whistle();
}
/** Carry a picked card from its deck or market slot to the receiving player's desk. */
export function flyCard(source: DOMRect, target: Element, content: string, color: string, flip = false) {
  if (reduced()) return;
  const end = target.getBoundingClientRect();
  const card = document.createElement("div");
  card.className = "card-flight";
  card.innerHTML = `<div class="flight-front" style="background:${color}">${content}</div>` +
    (flip ? `<div class="flight-back">${t("Train deck")}</div>` : "");
  Object.assign(card.style, { left: source.left + "px", top: source.top + "px", width: source.width + "px", height: source.height + "px", background: "transparent" });
  document.body.append(card);
  if (flip) {
    const easing = { duration: 380, easing: "ease-in-out", fill: "both" } as const;
    card.firstElementChild!.animate([{ transform: "rotateY(180deg)" }, { transform: "rotateY(0deg)" }], easing);
    card.lastElementChild!.animate([{ transform: "rotateY(0deg)" }, { transform: "rotateY(-180deg)" }], easing);
  }
  const dx = end.left + end.width / 2 - source.left - source.width / 2;
  const dy = end.top + end.height / 2 - source.top - source.height / 2;
  const motion = card.animate([{ transform: "translate(0,0) rotate(0)", opacity: 1 },
  { transform: `translate(${dx * .35}px,${dy * .3 - 32}px) rotate(-7deg) scale(1.04)`, offset: .36 },
  { transform: `translate(${dx}px,${dy}px) rotate(3deg) scale(.32)`, opacity: 0 }],
    { duration: 580, easing: "cubic-bezier(.25,.65,.25,1)" });
  motion.onfinish = motion.oncancel = () => card.remove();
}
