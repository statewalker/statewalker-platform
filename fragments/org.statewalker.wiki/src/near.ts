// Whether a passage is near enough to a question to be quoted as what the documents say to it, where
// no model reads it (statewalker/statewalker-platform#910). A search always gives its best, also
// where nothing fits, and its scores can't be compared between two searches: so, of what it found by
// words, the question's own words decide. Pure functions.

/** The words of questions and the small words between, which say nothing of what is asked: English,
 * German, French, Russian. Folded, as `wordsOf` gives them; shorter ones than three letters are left
 * out anyway. */
const SMALL = new Set(
  `a about after all and any are because been before but can could did does for from had has have how
  into its may might more most much must not our shall should some such than that the their them then
  there these they this those was were what when where which while who whom whose why will with would
  you your
  aber alle als auch auf aus bei bin bis das dass dem den der des die diese dieser dieses durch ein
  eine einem einen einer eines fur gibt hat haben ich ihr ihre ist kann konnen man mein mit nach nicht
  noch nur oder ohne sein seine sich sie sind uber und uns unser unter vom von vor wann warum was welche
  welchem welchen welcher welches wem wen wenn wer werden wie wieso wird wir wird woher wohin zum zur
  aux avec ces cet cette comment dans des donc elle elles est etre fait font ils les leur leurs mais
  mes mon notre nous par pas plus pour pourquoi quand que quel quelle quelles quels qui quoi sans ses
  son sont sur tous tout une vos votre vous
  без был была были быть вам вас все для его если есть еще или как какая какие какои какое когда кто
  куда меня мне может мои мы над нам нас них она они оно откуда под после потому почему при про что
  чтобы чем это этого этои этот эти`
    .split(/\s+/)
    .filter(Boolean),
);

/** `text` in small letters without their accents. */
const folded = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();

/** Scripts that put no space between words: two letters at a time stand for one. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** The words of a question that say what it is about, without the end of a long one, which another
 * form of it has not. */
export function wordsOf(question: string): string[] {
  const words = (folded(question).match(/[\p{L}\p{N}]+/gu) ?? []).flatMap((w) => {
    if (UNSPACED.test(w)) {
      const letters = [...w];
      return letters.length < 2 ? letters : letters.slice(1).map((c, i) => `${letters[i]}${c}`);
    }
    if (/\d/.test(w)) return [w];
    if (w.length < 3 || SMALL.has(w)) return [];
    return [w.length > 5 ? w.slice(0, -2) : w];
  });
  return [...new Set(words)];
}

/** Whether `passage` holds enough of the words of `question`: a third of their letters, as a longer
 * word says more of what is asked. A question of small words alone can't be judged: whatever was
 * found is near. */
export function isNear(question: string, passage: string): boolean {
  const words = wordsOf(question);
  const text = folded(passage);
  const letters = (some: string[]) => some.reduce((sum, w) => sum + w.length, 0);
  return letters(words.filter((w) => text.includes(w))) * 3 >= letters(words);
}
