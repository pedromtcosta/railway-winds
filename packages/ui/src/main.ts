import { isMessage, preferredLanguage, setLanguage, t, type Language } from "./i18n";
import "./desktop-table.css";
import { refreshTableLanguage, startTable } from "./table-app";
import { europeMap } from "@railway-winds/game-engine/maps";
import { drawBoard, spaceSymbol } from "./board";
import { cities, extent } from "./europe";

const svg = document.querySelector<SVGSVGElement>("#board")!;
document.querySelector("#city-count")!.textContent = String(cities.length);
document.querySelector("#route-count")!.textContent = String(europeMap.routes.length);
const key = [["Regular", "regular", "pink"], ["Grey", "grey", "grey"], ["Ferry · 1 ship per required locomotive", "ferry", "grey"],
  ["Underground", "underground", "green"]] as const;
const languagePicker = document.querySelector<HTMLSelectElement>("#language")!;
// Capture only the static page's source labels, before the board and private hands are rendered.
const pageText = [...document.querySelectorAll("[data-i18n]")].map(el => ({ el, key: el.textContent! }));
const pageAttributes = ["aria-label", "title"].flatMap(attr =>
  [...document.querySelectorAll(`[${attr}]`)].map(el => ({ el, attr, key: el.getAttribute(attr)! })));

/** Refit translated map labels at the current zoom and update the page chrome. */
function renderLanguage(language: Language) {
  setLanguage(language);
  document.documentElement.lang = language;
  languagePicker.value = language;
  for (const item of pageText) if (isMessage(item.key)) item.el.textContent = t(item.key);
  for (const item of pageAttributes) if (isMessage(item.key)) item.el.setAttribute(item.attr, t(item.key));
  drawBoard(svg);
  document.querySelector("#route-key")!.innerHTML = key.map(([label, type, color]) =>
    `<li><svg viewBox="-17 -10 34 20" aria-hidden="true"><path class="track-line ${type}" d="M-17 0h34"/>
    ${spaceSymbol(type, color)}</svg>${t(label)}</li>`).join("");
  updateFullscreenLabel();
}

const out = document.querySelector<HTMLButtonElement>("#zoom-out")!;
const fit = document.querySelector<HTMLButtonElement>("#zoom-fit")!;
const zoomIn = document.querySelector<HTMLButtonElement>("#zoom-in")!;
const midpoint = { x: extent.width / 2, y: extent.height / 2 };
const center = { ...midpoint };
let zoom = 1;
let pixelScale = 1;
let width = 0, height = 0;

/** Keep the city network in reach as the user pans, zooms or rotates the device. */
function updateView() {
  if (!width || !height) return;
  pixelScale = Math.min(width / extent.width, height / extent.height) * zoom;
  const w = width / pixelScale, h = height / pixelScale;
  const rangeX = Math.max(0, (extent.width - w) / 2), rangeY = Math.max(0, (extent.height - h) / 2);
  center.x = Math.max(midpoint.x - rangeX, Math.min(midpoint.x + rangeX, center.x));
  center.y = Math.max(midpoint.y - rangeY, Math.min(midpoint.y + rangeY, center.y));
  svg.setAttribute("viewBox", `${center.x-w/2} ${center.y-h/2} ${w} ${h}`);
  svg.classList.toggle("can-pan", rangeX > 0 || rangeY > 0);
  fit.textContent = Math.round(zoom * 100) + "%";
  out.disabled = zoom === 1;
  zoomIn.disabled = zoom === 6;
}

/** Change scale about the cursor, or about the viewport center when using the controls. */
function setZoom(value: number, x = width/2, y = height/2) {
  const next = Math.min(6, Math.max(1, value));
  const delta = (1 - zoom / next) / pixelScale;
  center.x += (x - width/2) * delta;
  center.y += (y - height/2) * delta;
  zoom = next;
  updateView();
}

new ResizeObserver(([entry]) => {
  const first = width === 0;
  width = entry.contentRect.width;
  height = entry.contentRect.height;
  // Start narrow screens at a readable scale. Fit board always reveals the whole network.
  if (first && width < 640) zoom = Math.min(3, .7 * extent.width / width);
  updateView();
}).observe(svg);
out.onclick = () => setZoom(zoom / 1.4);
zoomIn.onclick = () => setZoom(zoom * 1.4);
fit.onclick = () => setZoom(1);
let drag: { id: number; x: number; y: number } | undefined;
svg.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };

};
svg.onpointermove = event => {
  if (drag?.id !== event.pointerId) return;
  if (!svg.classList.contains("can-pan") || (drag.x === event.clientX && drag.y === event.clientY)) return;
  if (!svg.hasPointerCapture(event.pointerId)) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
    svg.setPointerCapture(event.pointerId);
  }
  center.x -= (event.clientX - drag.x) / pixelScale;
  center.y -= (event.clientY - drag.y) / pixelScale;
  drag.x = event.clientX;
  drag.y = event.clientY;
  updateView();
};
svg.onpointerleave = event => { if (!svg.hasPointerCapture(event.pointerId)) drag = undefined; };
svg.onpointerup = svg.onpointercancel = () => { drag = undefined; };
svg.onlostpointercapture = () => { drag = undefined; };
svg.onkeydown = event => {
  switch (event.key) {
    case "+": case "=": setZoom(zoom * 1.4); break;
    case "-": setZoom(zoom / 1.4); break;
    case "Home": setZoom(1); break;
    case "ArrowLeft": center.x -= 50 / pixelScale; break;
    case "ArrowRight": center.x += 50 / pixelScale; break;
    case "ArrowUp": center.y -= 50 / pixelScale; break;
    case "ArrowDown": center.y += 50 / pixelScale; break;
    default: return;
  }
  event.preventDefault();
  updateView();
};
svg.addEventListener("wheel", event => {
  if (!event.ctrlKey && document.activeElement !== svg) return;
  event.preventDefault();
  const bounds = svg.getBoundingClientRect();
  setZoom(zoom * Math.exp(-event.deltaY * .002), event.clientX - bounds.left, event.clientY - bounds.top);
}, { passive: false });

const fullscreen = document.querySelector<HTMLButtonElement>("#fullscreen")!;
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.onclick = async () => {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
};
function updateFullscreenLabel() {
  fullscreen.querySelector("span")!.textContent = t(document.fullscreenElement ? "Exit full screen" : "Full screen");
}
document.addEventListener("fullscreenchange", updateFullscreenLabel);

const preference = "railway-language";
renderLanguage(preferredLanguage(localStorage.getItem(preference), navigator.languages));
languagePicker.onchange = () => {
  const language = preferredLanguage(languagePicker.value, []);
  localStorage.setItem(preference, language);
  renderLanguage(language);
  refreshTableLanguage();
};
void startTable();
