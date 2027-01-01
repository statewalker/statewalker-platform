// A project's name from the sentence that asks for it, in the languages of the platform's own texts.

/** What asks, and what says nothing of the thing: left out. */
const SAID = new Set(
  `i we you me us my our your please want need like would could can make build create write develop
  design give a an the of simple small little app application page site website web tool program
  je nous moi mon ma mes notre nos veux voudrais fais faites crée créer créez construis écris un une
  des le la les l d de du petit petite simple appli site outil
  ich wir mir uns mein meine meinen unser unsere möchte will brauche bitte mach mache erstelle baue
  schreibe ein eine einen einer der die das den dem kleine kleinen einfache anwendung seite werkzeug
  я мы мне нам мой моя мои наш наша хочу нужно нужен нужна пожалуйста сделай сделайте создай создайте
  напиши построй приложение сайт страница страницу программа программу простой простую`
    .split(/\s+/)
    .filter(Boolean),
);
/** What begins to tell more of it: the name ends there. */
const MORE = new Set(
  `for with that which who where when to so and from in on at by it
  pour avec qui que où quand afin et dans sur par
  für mit dass wo wenn damit und von im auf bei zum zur
  для с со который которая которое которые чтобы где когда и в на из`
    .split(/\s+/)
    .filter(Boolean),
);
const WORDS = 3;
const LONGEST = 40;

/** A few words of `sentence` as a folder's name: "A list of errands for us" is `list-errands`. One
 * that says nothing is `app`. */
export function nameOf(sentence: string): string {
  const first = sentence.split(/[.!?;:。！？]\s|\n/).find((part) => /[\p{L}\p{N}]/u.test(part));
  const words: string[] = [];
  // "a list of errands": what it lists says more
  const thing = (first ?? "").toLowerCase().replace(/\b(list of|liste d(e|es|u)?\b)/u, " ");
  for (const word of thing.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
    if (words.length && (words.length === WORDS || MORE.has(word))) break;
    if (!SAID.has(word) && !MORE.has(word)) words.push(word);
  }
  return [...words.join("-")].slice(0, LONGEST).join("").replace(/-+$/, "") || "app";
}
