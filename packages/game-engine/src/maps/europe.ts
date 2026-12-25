import { Objective } from "../game";
import { GameMap, type City } from "../game-map";
import { createRouteLink } from "./route-link";

/** City objects shared by routes and objective endpoints on this board. */
const cities = {
  edinburgh: { name: "Edinburgh" },
  london: { name: "London" },
  amsterdam: { name: "Amsterdam" },
  brussels: { name: "Brussels" },
  brest: { name: "Brest" },
  dieppe: { name: "Dieppe" },
  paris: { name: "Paris" },
  pamplona: { name: "Pamplona" },
  madrid: { name: "Madrid" },
  lisbon: { name: "Lisbon" },
  cadiz: { name: "Cadiz" },
  barcelona: { name: "Barcelona" },
  marseille: { name: "Marseille" },
  rome: { name: "Rome" },
  palermo: { name: "Palermo" },
  brindisi: { name: "Brindisi" },
  athens: { name: "Athens" },
  smyrna: { name: "Smyrna" },
  ancora: { name: "Ancora" },
  erzurum: { name: "Erzurum" },
  constantinople: { name: "Constantinople" },
  sofia: { name: "Sofia" },
  venice: { name: "Venice" },
  zurich: { name: "Zurich" },
  frankfurt: { name: "Frankfurt" },
  munich: { name: "Munich" },
  esen: { name: "Essen" },
  vienna: { name: "Vienna" },
  zagreb: { name: "Zagreb" },
  sarajevo: { name: "Sarajevo" },
  budapest: { name: "Budapest" },
  bucarest: { name: "Bucharest" },
  sevastopol: { name: "Sevastopol" },
  sochi: { name: "Sochi" },
  rostov: { name: "Rostov" },
  kharkov: { name: "Kharkov" },
  kiev: { name: "Kiev" },
  smolensk: { name: "Smolensk" },
  moscow: { name: "Moscow" },
  petrograd: { name: "Petrograd" },
  stockholm: { name: "Stockholm" },
  copenhagen: { name: "Copenhagen" },
  berlin: { name: "Berlin" },
  danzig: { name: "Danzig" },
  warsaw: { name: "Warsaw" },
  riga: { name: "Riga" },
  vilnius: { name: "Vilnius" },
} satisfies Record<string, City>;

/** Assign track IDs in definition order, numbering additional tracks between the same cities. */
const link = createRouteLink(cities);

/** Europe's route network, visible train card count, and station rules. */
export const europeMap = new GameMap([
  { ...link("edinburgh", "london", 4), type: "regular", color: "black" },
  { ...link("edinburgh", "london", 4), type: "regular", color: "orange" },

  { ...link("london", "dieppe", 2), type: "ferry", requiredLocomotives: 2, color: "grey" },
  { ...link("london", "dieppe", 2), type: "ferry", requiredLocomotives: 2, color: "grey" },

  { ...link("dieppe", "brest", 2), type: "regular", color: "orange" },
  { ...link("brest", "paris", 3), type: "regular", color: "black" },
  { ...link("brest", "pamplona", 4), type: "regular", color: "pink" },

  { ...link("pamplona", "madrid", 3), type: "underground", color: "white" },
  { ...link("pamplona", "madrid", 3), type: "underground", color: "black" },

  { ...link("madrid", "lisbon", 3), type: "regular", color: "pink" },
  { ...link("lisbon", "cadiz", 2), type: "regular", color: "blue" },
  { ...link("cadiz", "madrid", 3), type: "regular", color: "orange" },
  { ...link("madrid", "barcelona", 2), type: "regular", color: "yellow" },
  { ...link("pamplona", "barcelona", 2), type: "underground", color: "grey" },

  { ...link("pamplona", "paris", 4), type: "regular", color: "blue" },
  { ...link("pamplona", "paris", 4), type: "regular", color: "green" },

  { ...link("dieppe", "paris", 1), type: "regular", color: "pink" },
  { ...link("pamplona", "marseille", 4), type: "regular", color: "red" },
  { ...link("barcelona", "marseille", 4), type: "grey", color: "grey" },
  { ...link("paris", "marseille", 4), type: "grey", color: "grey" },
  { ...link("paris", "zurich", 3), type: "underground", color: "grey" },
  { ...link("dieppe", "brussels", 2), type: "regular", color: "green" },
  { ...link("london", "amsterdam", 2), type: "ferry", color: "grey", requiredLocomotives: 2 },
  { ...link("amsterdam", "brussels", 1), type: "regular", color: "black" },
  { ...link("brussels", "frankfurt", 2), type: "regular", color: "blue" },
  { ...link("amsterdam", "frankfurt", 2), type: "regular", color: "white" },

  { ...link("brussels", "paris", 2), type: "regular", color: "yellow" },
  { ...link("brussels", "paris", 2), type: "regular", color: "red" },

  { ...link("paris", "frankfurt", 3), type: "regular", color: "white" },
  { ...link("paris", "frankfurt", 3), type: "regular", color: "orange" },

  { ...link("amsterdam", "esen", 3), type: "regular", color: "yellow" },
  { ...link("marseille", "zurich", 3), type: "underground", color: "pink" },
  { ...link("marseille", "rome", 4), type: "underground", color: "grey" },

  { ...link("zurich", "venice", 2), type: "underground", color: "green" },
  { ...link("zurich", "munich", 2), type: "underground", color: "yellow" },
  { ...link("munich", "venice", 2), type: "underground", color: "blue" },
  { ...link("munich", "frankfurt", 2), type: "regular", color: "pink" },
  { ...link("venice", "rome", 2), type: "regular", color: "black" },
  { ...link("esen", "frankfurt", 2), type: "regular", color: "green" },
  { ...link("esen", "berlin", 2), type: "regular", color: "blue" },

  { ...link("frankfurt", "berlin", 3), type: "regular", color: "black" },
  { ...link("frankfurt", "berlin", 3), type: "regular", color: "red" },

  { ...link("berlin", "warsaw", 4), type: "regular", color: "pink" },
  { ...link("berlin", "warsaw", 4), type: "regular", color: "yellow" },

  { ...link("berlin", "vienna", 3), type: "regular", color: "green" },
  { ...link("munich", "vienna", 3), type: "regular", color: "orange" },
  { ...link("venice", "zagreb", 2), type: "grey", color: "grey" },
  { ...link("vienna", "zagreb", 2), type: "grey", color: "grey" },

  { ...link("vienna", "budapest", 1), type: "regular", color: "red" },
  { ...link("vienna", "budapest", 1), type: "regular", color: "white" },

  { ...link("zagreb", "budapest", 2), type: "regular", color: "orange" },
  { ...link("zagreb", "sarajevo", 3), type: "regular", color: "red" },
  { ...link("rome", "brindisi", 2), type: "regular", color: "white" },
  { ...link("rome", "palermo", 4), type: "ferry", color: "grey", requiredLocomotives: 1 },
  { ...link("palermo", "brindisi", 4), type: "ferry", color: "grey", requiredLocomotives: 1 },
  { ...link("brindisi", "athens", 4), type: "ferry", color: "grey", requiredLocomotives: 1 },
  { ...link("palermo", "smyrna", 6), type: "ferry", color: "grey", requiredLocomotives: 2 },
  { ...link("athens", "smyrna", 2), type: "ferry", color: "grey", requiredLocomotives: 1 },

  { ...link("sarajevo", "athens", 4), type: "regular", color: "green" },
  { ...link("sofia", "athens", 3), type: "regular", color: "pink" },
  { ...link("budapest", "sarajevo", 3), type: "regular", color: "pink" },
  { ...link("sarajevo", "sofia", 2), type: "underground", color: "grey" },
  { ...link("sofia", "bucarest", 2), type: "underground", color: "grey" },
  { ...link("budapest", "bucarest", 4), type: "underground", color: "grey" },
  { ...link("budapest", "kiev", 6), type: "underground", color: "grey" },

  { ...link("sofia", "constantinople", 3), type: "regular", color: "blue" },
  { ...link("bucarest", "constantinople", 3), type: "regular", color: "yellow" },

  { ...link("smyrna", "ancora", 3), type: "underground", color: "orange" },
  { ...link("smyrna", "constantinople", 2), type: "underground", color: "grey" },
  { ...link("constantinople", "ancora", 2), type: "underground", color: "grey" },
  { ...link("ancora", "erzurum", 3), type: "regular", color: "black" },

  { ...link("erzurum", "sochi", 3), type: "underground", color: "red" },
  { ...link("sochi", "rostov", 2), type: "grey", color: "grey" },
  { ...link("rostov", "kharkov", 2), type: "regular", color: "green" },
  { ...link("kharkov", "moscow", 4), type: "grey", color: "grey" },
  { ...link("moscow", "petrograd", 4), type: "regular", color: "white" },
  { ...link("petrograd", "stockholm", 8), type: "underground", color: "grey" },

  { ...link("stockholm", "copenhagen", 3), type: "regular", color: "yellow" },
  { ...link("stockholm", "copenhagen", 3), type: "regular", color: "white" },

  { ...link("copenhagen", "esen", 3), type: "ferry", color: "grey", requiredLocomotives: 1 },
  { ...link("copenhagen", "esen", 3), type: "ferry", color: "grey", requiredLocomotives: 1 },

  { ...link("berlin", "danzig", 4), type: "grey", color: "grey" },
  { ...link("danzig", "riga", 3), type: "regular", color: "black" },
  { ...link("riga", "petrograd", 4), type: "grey", color: "grey" },
  { ...link("petrograd", "vilnius", 4), type: "regular", color: "blue" },
  { ...link("vilnius", "smolensk", 3), type: "regular", color: "yellow" },
  { ...link("smolensk", "moscow", 2), type: "regular", color: "orange" },
  { ...link("smolensk", "kiev", 3), type: "regular", color: "red" },
  { ...link("kiev", "kharkov", 4), type: "grey", color: "grey" },
  { ...link("kiev", "kharkov", 4), type: "grey", color: "grey" },
  { ...link("danzig", "warsaw", 2), type: "grey", color: "grey" },
  { ...link("warsaw", "vilnius", 3), type: "regular", color: "red" },
  { ...link("vilnius", "riga", 4), type: "regular", color: "green" },
  { ...link("vilnius", "kiev", 2), type: "grey", color: "grey" },
  { ...link("warsaw", "kiev", 4), type: "grey", color: "grey" },
  { ...link("kiev", "bucarest", 4), type: "grey", color: "grey" },

  { ...link("bucarest", "sevastopol", 4), type: "regular", color: "white" },
  { ...link("constantinople", "sevastopol", 4), type: "ferry", color: "grey", requiredLocomotives: 2 },
  { ...link("sevastopol", "erzurum", 4), type: "ferry", color: "grey", requiredLocomotives: 2 },
  { ...link("sevastopol", "sochi", 2), type: "ferry", color: "grey", requiredLocomotives: 1 },
  { ...link("sevastopol", "rostov", 4), type: "grey", color: "grey" },
  { ...link("vienna", "warsaw", 4), type: "regular", color: "blue" },
], {
  maxPlayers: 5,
  visibleTrainCardCount: 5,
  locomotiveResetCount: 3,
  longObjectivePoints: [20, 21],
  stationRules: { costs: [1, 2, 3], requireSameColor: true, allowLocomotives: true },
});

/** Objective definitions used to create the physical ticket deck for Europe. */
export const europeObjectives: Array<Objective> = [
  { endpoints: [cities.cadiz, cities.stockholm], points: 21 },
  { endpoints: [cities.edinburgh, cities.athens], points: 21 },
  { endpoints: [cities.copenhagen, cities.erzurum], points: 21 },
  { endpoints: [cities.brest, cities.petrograd], points: 20 },
  { endpoints: [cities.lisbon, cities.danzig], points: 20 },
  { endpoints: [cities.palermo, cities.moscow], points: 20 },

  { endpoints: [cities.athens, cities.ancora], points: 5 },
  { endpoints: [cities.budapest, cities.sofia], points: 5 },
  { endpoints: [cities.frankfurt, cities.copenhagen], points: 5 },
  { endpoints: [cities.rostov, cities.erzurum], points: 5 },
  { endpoints: [cities.sofia, cities.smyrna], points: 5 },
  
  { endpoints: [cities.kiev, cities.petrograd], points: 6 },
  { endpoints: [cities.warsaw, cities.smolensk], points: 6 },
  { endpoints: [cities.zagreb, cities.brindisi], points: 6 },
  { endpoints: [cities.zurich, cities.brindisi], points: 6 },
  { endpoints: [cities.zurich, cities.budapest], points: 6 },

  { endpoints: [cities.amsterdam, cities.pamplona], points: 7 },
  { endpoints: [cities.brest, cities.marseille], points: 7 },
  { endpoints: [cities.edinburgh, cities.paris], points: 7 },
  { endpoints: [cities.london, cities.berlin], points: 7 },
  { endpoints: [cities.paris, cities.zagreb], points: 7 },

  { endpoints: [cities.barcelona, cities.brussels], points: 8 },
  { endpoints: [cities.barcelona, cities.munich], points: 8 },
  { endpoints: [cities.berlin, cities.bucarest], points: 8 },
  { endpoints: [cities.brest, cities.venice], points: 8 },
  { endpoints: [cities.kiev, cities.sochi], points: 8 },
  { endpoints: [cities.madrid, cities.dieppe], points: 8 },
  { endpoints: [cities.madrid, cities.zurich], points: 8 },
  { endpoints: [cities.marseille, cities.esen], points: 8 },
  { endpoints: [cities.palermo, cities.constantinople], points: 8 },
  { endpoints: [cities.paris, cities.vienna], points: 8 },
  { endpoints: [cities.rome, cities.smyrna], points: 8 },
  { endpoints: [cities.sarajevo, cities.sevastopol], points: 8 },
  { endpoints: [cities.smolensk, cities.rostov], points: 8 },

  { endpoints: [cities.berlin, cities.rome], points: 9 },
  { endpoints: [cities.brussels, cities.danzig], points: 9 },

  { endpoints: [cities.ancora, cities.kharkov], points: 10 },
  { endpoints: [cities.esen, cities.kiev], points: 10 },
  { endpoints: [cities.london, cities.vienna], points: 10 },
  { endpoints: [cities.riga, cities.bucarest], points: 10 },
  { endpoints: [cities.venice, cities.constantinople], points: 10 },

  { endpoints: [cities.athens, cities.vilnius], points: 11 },
  { endpoints: [cities.stockholm, cities.vienna], points: 11 },

  { endpoints: [cities.amsterdam, cities.vilnius], points: 12 },
  { endpoints: [cities.berlin, cities.moscow], points: 12 },

  { endpoints: [cities.frankfurt, cities.smolensk], points: 13 },
]
