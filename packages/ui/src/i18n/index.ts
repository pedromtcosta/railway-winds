import type { TableView } from "../session-types";
import { ptBR } from "./messages";
import { errors } from "./errors";

export type Language = "en" | "pt-BR";
export type Message = keyof typeof ptBR;
let language: Language = "en";
const numbers = { en: new Intl.NumberFormat("en", { maximumFractionDigits: 2 }),
  "pt-BR": new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }) };

/** An explicit preference wins. Otherwise match the first supported browser language. */
export function preferredLanguage(saved: string | null, preferred: readonly string[]): Language {
  if (saved === "en" || saved === "pt-BR") return saved;
  for (const tag of preferred) {
    const base = tag.split("-")[0].toLowerCase();
    if (base === "pt") return "pt-BR";
    if (base === "en") return "en";
  }
  return "en";
}

/** Set the language for this browser's presentation of the table. */
export function setLanguage(value: Language) { language = value; }
/** Format fractional scores using the active locale. */
export function formatNumber(value: number) { return numbers[language].format(value); }

/** Substitute values once, so user names containing braces stay literal. Callers escape markup. */
export function t(key: Message, values: Record<string, string | number> = {}): string {
  const message = language === "pt-BR" ? ptBR[key] : key;
  return message.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = values[name];
    return typeof value === "number" ? formatNumber(value) : value;
  });
}

/** Browser markup supplies static source keys, checked before translation. */
export function isMessage(key: string): key is Message { return Object.hasOwn(ptBR, key); }

/** Select the complete singular or plural phrase, including agreement around the count. */
export function count(n: number | "∞", one: Message, many: Message) {
  return t(n === 1 ? one : many, { n });
}

/** Format the names sharing a result in the scoreboard. */
export function tiedNames(names: readonly string[]) {
  return language === "pt-BR" ? new Intl.ListFormat("pt-BR").format(names) : names.join(" & ");
}

/** Use the profile in public labels and retain a seat identifier when two names coincide. */
export function playerName(id: string, table?: Pick<TableView, "mode" | "room">) {
  const members = table?.room?.members ?? [];
  const name = members.find(member => member.id === id)?.displayName;
  if (!name) return table?.mode === "solo" && id === "You" ? t("You") : id;
  const shared = members.some(member => member.id !== id && (member.displayName || member.id) === name);
  return shared ? `${name} (${id})` : name;
}

const places: Readonly<Record<string, string>> = {
  Edinburgh: "Edimburgo", London: "Londres", Amsterdam: "Amsterdã", Brussels: "Bruxelas", Madrid: "Madri",
  Lisbon: "Lisboa", Cadiz: "Cádiz", Marseille: "Marselha", Rome: "Roma", Athens: "Atenas", Smyrna: "Esmirna",
  Ancora: "Ancara", Constantinople: "Constantinopla", Venice: "Veneza", Zurich: "Zurique", Munich: "Munique",
  Vienna: "Viena", Budapest: "Budapeste", Bucharest: "Bucareste", Sevastopol: "Sebastopol", Sochi: "Sóchi",
  Kharkov: "Carcóvia", Moscow: "Moscou", Petrograd: "Petrogrado", Stockholm: "Estocolmo", Copenhagen: "Copenhague",
  Berlin: "Berlim", Warsaw: "Varsóvia",
  "Atlantic Ocean": "Oceano Atlântico", "North Sea": "Mar do Norte", "Baltic Sea": "Mar Báltico",
  "Mediterranean Sea": "Mar Mediterrâneo", "Black Sea": "Mar Negro", Norway: "Noruega", Sweden: "Suécia",
  Finland: "Finlândia", Ireland: "Irlanda", France: "França", Spain: "Espanha", Germany: "Alemanha",
  Poland: "Polônia", Italy: "Itália", Ukraine: "Ucrânia", Russia: "Rússia", Türkiye: "Turquia", Romania: "Romênia",
};
/** Translate only printed place names. Map keys and commands always use the engine's canonical names. */
export function placeName(name: string) {
  return language === "pt-BR" && Object.hasOwn(places, name) ? places[name] : name;
}

/** Keep server and engine errors independent of the language used by each seat. */
export function localizeError(message: string, connecting = false) {
  if (language === "en") return message;
  if (Object.hasOwn(errors, message)) return errors[message];
  const station = /^This station costs (\d+) train card\(s\)\.$/.exec(message);
  if (station) return `Esta estação custa ${count(Number(station[1]), "1 train card", "{n} train cards")}.`;
  const limit = /^This map supports at most (\d+) players\.$/.exec(message);
  if (limit) return `Este mapa comporta no máximo ${limit[1]} jogadores.`;
  return connecting ? "Não foi possível conectar à mesa. Confira o convite e o endereço do relay." :
    "Não foi possível concluir a jogada. Confira a mesa e tente novamente.";
}
