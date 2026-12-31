// What the fixed files (files/) are asked, each with the words of them that answer it. A question
// counts as found when the words of each of its `needs` were read, and as answered when the answer holds
// each of `says`.

export interface Question {
  ask: string;
  /** What makes it hard. `words`: it says it as the file does. `other-words`: it does not.
   * `other-language`: it is asked in another one. `deep`: far down in a long section. `table`: in a row
   * of a sheet or of a CSV file. `name`: of an exact name, a number or a code. `several`: in several
   * places. `code`: in a source file. */
  kind: "words" | "other-words" | "other-language" | "deep" | "table" | "name" | "several" | "code";
  needs: { path: string; words: string }[];
  says: RegExp[];
}

const need = (path: string, words: string) => ({ path, words });

export const QUESTIONS: Question[] = [
  // ---- the words of the file
  {
    ask: "How many days of holiday do we have a year?",
    kind: "words",
    needs: [need("studio/handbook/working-here.md", "You have 27 days of holiday a year")],
    says: [/27/],
  },
  {
    ask: "How long are deleted files kept in the copies of the server?",
    kind: "words",
    needs: [need("studio/handbook/drawings.md", "brought back for thirty-five days")],
    says: [/35|thirty-five/i],
  },
  {
    ask: "What does the display E11 of the boiler mean and what do I do?",
    kind: "words",
    needs: [need("studio/pdf/boiler-manual.pdf", "E11: the screw is stuck")],
    says: [/screw/i, /switch/i],
  },
  {
    ask: "Quelle est la franchise pour un dégât des eaux ?",
    kind: "words",
    needs: [need("studio/pdf/assurance-chantier.pdf", "franchise de 1 200 euros par sinistre")],
    says: [/1[\s., {2}]?200/],
  },
  {
    ask: "Quand a lieu la réception des travaux de l'école de Rezé ?",
    kind: "words",
    needs: [
      need(
        "studio/chantier/compte-rendu-2031-08-28.md",
        "réception des travaux est fixée au 7 novembre",
      ),
    ],
    says: [/7 nov/i],
  },
  // ---- other words
  {
    ask: "May I bill the kilometres when I drive to a site with my private vehicle?",
    kind: "other-words",
    needs: [need("studio/handbook/working-here.md", "0.42 euro per kilometre")],
    says: [/0[.,]42/],
  },
  {
    ask: "My daughter has a fever. Can I stay at home and still get my salary?",
    kind: "other-words",
    needs: [need("studio/handbook/working-here.md", "you have six days a year at full pay")],
    says: [/six|6/i],
  },
  {
    ask: "My computer was taken on the train. Whom do I tell?",
    kind: "other-words",
    needs: [need("studio/handbook/working-here.md", "call Karim at any hour")],
    says: [/Karim/],
  },
  {
    ask: "How do we keep the reading rooms in Couëron from getting too hot?",
    kind: "other-words",
    needs: [need("studio/offers-coueron.docx", "flaps under the ridge open at night")],
    says: [/night/i],
  },
  {
    ask: "Why could nobody open the drawings in September?",
    kind: "other-words",
    needs: [need("studio/incidents/2031-09-03-server.md", "A certificate had expired")],
    says: [/certificate/i],
  },
  {
    ask: "Is it dangerous to climb into the pellet store?",
    kind: "other-words",
    needs: [need("studio/pdf/boiler-manual.pdf", "Pellets give off carbon monoxide")],
    says: [/carbon monoxide/i],
  },
  {
    ask: "Puis-je faire tourner le compresseur le dimanche ?",
    kind: "other-words",
    needs: [need("studio/reglement-interieur.md", "Elles ne servent pas le dimanche")],
    says: [/non|pas/i],
  },
  {
    ask: "On m'a volé ma perceuse sur le chantier, suis-je remboursé ?",
    kind: "other-words",
    needs: [need("studio/pdf/assurance-chantier.pdf", "conteneur métallique cadenassé")],
    says: [/conteneur/i],
  },
  {
    ask: "Comment enlever une trace blanche sur un meuble verni ?",
    kind: "other-words",
    needs: [
      need("studio/recettes/cire-et-huiles.txt", "Un voile blanc part avec un chiffon humide"),
    ],
    says: [/alcool/i],
  },
  // ---- another language
  {
    ask: "Combien de temps à l'avance faut-il demander une semaine de vacances ?",
    kind: "other-language",
    needs: [need("studio/handbook/working-here.md", "Ask at least three weeks ahead")],
    says: [/trois|3/i],
  },
  {
    ask: "Quel type de granulés faut-il pour la chaudière ?",
    kind: "other-language",
    needs: [need("studio/pdf/boiler-manual.pdf", "pellets of 6 millimetres marked ENplus A1")],
    says: [/6/, /A1/i],
  },
  {
    ask: "Until what time may I use the band saw on Saturday?",
    kind: "other-language",
    needs: [need("studio/reglement-interieur.md", "18 heures le samedi")],
    says: [/18|6 ?p/i],
  },
  {
    ask: "How quickly do we have to report a theft to the insurance company?",
    kind: "other-language",
    needs: [need("studio/pdf/assurance-chantier.pdf", "dans les deux jours pour un vol")],
    says: [/two|2/i],
  },
  {
    ask: "What compensation does the owner of rue Kervégan pay when they end the architects' contract?",
    kind: "other-language",
    needs: [need("studio/kervegan/contrat.docx", "une indemnité de 8 pour cent")],
    says: [/8/],
  },
  // ---- far down in a long section
  {
    ask: "How are extra hours at the weekend taken back?",
    kind: "deep",
    needs: [need("studio/handbook/working-here.md", "one and a half for each hour after 20:00")],
    says: [/one and a half|1[.,]5/i],
  },
  {
    ask: "Où vont les chiffons imbibés d'huile de lin ?",
    kind: "deep",
    needs: [need("studio/reglement-interieur.md", "sèchent à plat, dehors")],
    says: [/plat/i],
  },
  {
    ask: "In which parts does the archive store keep a module, and why?",
    kind: "deep",
    needs: [need("manual/run-time-loading.md", "kept in parts of 250,000 characters")],
    says: [/250[.,\s]?000/],
  },
  {
    ask: "May I release a fragment whose version is still 0.0.0?",
    kind: "deep",
    needs: [need("manual/run-time-loading.md", "when the version is `0.0.0`")],
    says: [/no|fail|not/i],
  },
  {
    ask: "Why must steps that need the runtime be safe to run twice?",
    kind: "deep",
    needs: [need("manual/core.sdk.md", "A step cut by a restart counts as a failed attempt")],
    says: [/restart/i],
  },
  // ---- a row of a table
  {
    ask: "What does a day with the tower crane cost, and how much is the deposit?",
    kind: "table",
    needs: [need("studio/tables/prices.xlsx", "Tower crane 24 m | 780 | 3900 | 12000")],
    says: [/780/, /12[\s.,]?000/],
  },
  {
    ask: "What is the price of the fire-rated door closer and how many do we have?",
    kind: "table",
    needs: [
      need("studio/tables/prices.xlsx", "Door closer, fire-rated | piece | 115.62 | Reiter | 3"),
    ],
    says: [/115[.,]62/, /\b3\b|three/i],
  },
  {
    ask: "Quel logement de la rue Kervégan a quatre pièces, et à quel loyer ?",
    kind: "table",
    needs: [need("studio/tables/logements-kervegan.csv", "K6,3,4,88.3,921")],
    says: [/K6/, /921/],
  },
  {
    ask: "What do we charge per hour for a draughtsperson?",
    kind: "table",
    needs: [need("studio/tables/prices.xlsx", "Draughtsperson | 66")],
    says: [/66/],
  },
  // ---- an exact name
  {
    ask: "What is MT-1546?",
    kind: "name",
    needs: [need("studio/tables/prices.xlsx", "MT-1546 | Shellac flakes, rustic")],
    says: [/shellac/i],
  },
  {
    ask: "Which status does contribution-removed have?",
    kind: "name",
    needs: [need("manual/http-api.md", "`contribution-removed` for a command")],
    says: [/422/],
  },
  {
    ask: "What is RAL 3009 used for?",
    kind: "name",
    needs: [need("studio/kervegan/minutes-2031-05-15.md", "an oxide red, RAL 3009")],
    says: [/door/i],
  },
  {
    ask: "For how long is x-statewalker-peer valid?",
    kind: "name",
    needs: [need("manual/http-api.md", "It is valid for 30 seconds")],
    says: [/30/],
  },
  // ---- several places
  {
    ask: "Which date was first planned for the opening of rue Kervégan, and which one holds in the end?",
    kind: "several",
    needs: [
      need("studio/kervegan/minutes-2031-03-06.md", "planned for the 14th of September"),
      need("studio/kervegan/minutes-2031-09-11.md", "the opening is on the 12th of October"),
    ],
    says: [/14/, /12/],
  },
  {
    ask: "Compare the warranty of Holzbau Reiter with that of Menuiserie Aubry.",
    kind: "several",
    needs: [
      need("studio/suppliers/reiter.md", "answers for faults for 24 months"),
      need("studio/suppliers/aubry.md", "answers for faults for 12 months"),
    ],
    says: [/24/, /12/],
  },
  {
    ask: "Which incidents happened at Rue Kervégan, and what caused each?",
    kind: "several",
    needs: [
      need("studio/incidents/2031-02-11-water.md", "The pump shared its circuit"),
      need("studio/incidents/2031-11-19-dust.md", "The filter of the extraction was full"),
    ],
    says: [/pump|circuit/i, /filter|bag/i],
  },
  {
    ask: "Le muret de la cour gênait les pompiers : quel était le problème et comment est-il réglé ?",
    kind: "several",
    needs: [
      need("studio/chantier/compte-rendu-2031-06-12.md", "une largeur de quatre mètres"),
      need("studio/chantier/compte-rendu-2031-07-03.md", "reculé de cinquante centimètres"),
    ],
    says: [/quatre|4/i, /cinquante|50/i],
  },
  // ---- code
  {
    ask: "How many times does the folder sync try a file again before it gives up?",
    kind: "code",
    needs: [need("code/engine.ts", "const TRIES = 3")],
    says: [/\b3\b|three/i],
  },
  {
    ask: "Which function decides that two paired folders would loop?",
    kind: "code",
    needs: [need("code/places.ts", "export function clashOf")],
    says: [/clashOf/],
  },
  {
    ask: "What is the value of MAX_JOB_RESOURCES?",
    kind: "code",
    needs: [need("code/jobs.ts", "MAX_JOB_RESOURCES = 100")],
    says: [/100/],
  },
  {
    ask: "How long may a search pattern be, in characters?",
    kind: "code",
    needs: [need("code/patterns.ts", "MAX_PATTERN = 200")],
    says: [/200/],
  },
];
