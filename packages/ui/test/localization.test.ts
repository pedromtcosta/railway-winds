import { afterEach, expect, test } from "bun:test";
import { count, formatNumber, isMessage, localizeError, placeName, playerName, preferredLanguage, setLanguage, t } from "../src/i18n";
import { ptBR } from "../src/i18n/messages";
import { blank, desk, hand } from "../src/desk";
import { esc } from "../src/cards";
import { market } from "../src/card-display";
import { practice } from "../server/practice";
import type { TableView } from "../src/session-types";

afterEach(() => setLanguage("en"));

test("a saved choice overrides browser preferences and unsupported languages fall back to English", () => {
  expect(preferredLanguage("en", ["pt-BR"])).toBe("en");
  expect(preferredLanguage("pt-BR", ["en"])).toBe("pt-BR");
  expect(preferredLanguage("unknown", ["es", "pt-PT", "en"])).toBe("pt-BR");
  expect(preferredLanguage(null, ["fr", "en-US", "pt"])).toBe("en");
  expect(preferredLanguage(null, [])).toBe("en");
});

test("both languages cover the page labels and carry the same values in each message", async () => {
  // Check static HTML too, since its accessibility labels are outside TypeScript's message-key checks.
  const html = await Bun.file(new URL("../index.html", import.meta.url)).text();
  const keys = [...html.matchAll(/data-i18n>([^<]+)</g), ...html.matchAll(/(?:aria-label|title)="([^"]+)"/g)];
  for (const [, key] of keys) expect(isMessage(key), key).toBe(true);
  const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const [en, pt] of Object.entries(ptBR)) {
    expect(placeholders(pt), en).toEqual(placeholders(en));
  }
});

test("Portuguese uses local names, quantities, fractional scores and move feedback", () => {
  setLanguage("pt-BR");
  expect(placeName("London")).toBe("Londres");
  expect(count(1, "1 train", "{n} trains")).toBe("1 vagão");
  expect(count(0, "1 train", "{n} trains")).toBe("0 vagões");
  expect(formatNumber(20 / 3)).toBe("6,67");
  expect(localizeError("This station costs 2 train card(s).")).toBe("Esta estação custa 2 cartas de trem.");
  expect(localizeError("Player IDs must be unique.")).toContain("nome diferente");
  // A multiplayer seat can even be named after a city, a translation key or a placeholder.
  expect(playerName("You", { mode: "solo" })).toBe("Você");
  expect(playerName("You", { mode: "host" })).toBe("You");
  expect(t("{player} wins", { player: "London {player}" })).toBe("London {player} venceu");
});

test("switching languages during opening selection preserves the physical tickets and the seat", () => {
  const table = practice("opening");
  const view: TableView = { state: table.state("Ada"), rules: table.board, mode: "playground", scene: "opening", connected: true };
  const draft = blank();
  const id = view.state.hand.objectives[0].id;
  draft.tickets.add(id);
  for (const language of ["en", "pt-BR", "en"] as const) {
    setLanguage(language);
    const html = hand(view, draft);
    expect(html).toContain(language === "en" ? "Opening objectives" : "Objetivos iniciais");
    expect(html).toContain(`data-ticket="${esc(id)}"`);
    expect(html.match(/ checked/g)).toHaveLength(1);
    expect(desk(view, draft)).toContain('data-view-seat="Ada"');
    expect(market(view.state, true, false)).toContain(`data-buy="${view.state.visibleTrainCards[0].id}"`);
  }
  expect(table.revision).toBe(0);
});
