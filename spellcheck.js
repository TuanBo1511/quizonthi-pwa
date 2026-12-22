const WORD_PATTERN = /[\p{L}\p{M}]+/gu;
const COMMON_CORRECTIONS = new Map([
  ["nghành", "ngành"],
  ["thuyêt", "thuyết"],
  ["cãnh", "cảnh"],
  ["xắp", "sắp"]
]);

function isOneEditApart(left, right) {
  const a = Array.from(left);
  const b = Array.from(right);
  if (Math.abs(a.length - b.length) > 1) return false;

  if (a.length === b.length) {
    const differences = [];
    for (let index = 0; index < a.length; index += 1) {
      if (a[index] !== b[index]) differences.push(index);
      if (differences.length > 2) return false;
    }
    if (differences.length === 1) return true;
    return differences.length === 2
      && differences[1] === differences[0] + 1
      && a[differences[0]] === b[differences[1]]
      && a[differences[1]] === b[differences[0]];
  }

  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  let shortIndex = 0;
  let longIndex = 0;
  let skipped = false;
  while (shortIndex < shorter.length && longIndex < longer.length) {
    if (shorter[shortIndex] === longer[longIndex]) {
      shortIndex += 1;
      longIndex += 1;
    } else if (skipped) {
      return false;
    } else {
      skipped = true;
      longIndex += 1;
    }
  }
  return true;
}

export function createVietnameseSpellchecker(dictionaryText) {
  const words = new Set(
    dictionaryText.split(/\r?\n/u)
      .slice(1)
      .map((line) => line.trim().split("/", 1)[0].normalize("NFC").toLocaleLowerCase("vi-VN"))
      .filter((word) => /^[\p{L}\p{M}]+$/u.test(word))
  );
  if (!words.size) throw new Error("Từ điển tiếng Việt không có dữ liệu hợp lệ.");

  const wordsByLength = new Map();
  for (const word of words) {
    const length = Array.from(word).length;
    if (!wordsByLength.has(length)) wordsByLength.set(length, []);
    wordsByLength.get(length).push(word);
  }

  function findUniqueCorrection(word) {
    const letters = Array.from(word);
    let candidate = null;
    for (let length = Math.max(1, letters.length - 1); length <= letters.length + 1; length += 1) {
      for (const dictionaryWord of wordsByLength.get(length) || []) {
        if (!isOneEditApart(word, dictionaryWord)) continue;
        if (candidate && candidate !== dictionaryWord) return null;
        candidate = dictionaryWord;
      }
    }
    return candidate;
  }

  function correctText(text) {
    let corrections = 0;
    const correctedText = String(text ?? "").replace(WORD_PATTERN, (original) => {
      if (original.length < 4 || original !== original.toLocaleLowerCase("vi-VN")) return original;
      const word = original.normalize("NFC");
      const commonCorrection = COMMON_CORRECTIONS.get(word);
      if (commonCorrection) {
        corrections += 1;
        return commonCorrection;
      }
      if (words.has(word)) return original;
      const correction = findUniqueCorrection(word);
      if (!correction) return original;
      corrections += 1;
      return correction;
    });
    return { text: correctedText, corrections };
  }

  function correctQuestion(question) {
    let corrections = 0;
    for (const key of ["text", "explanation"]) {
      const result = correctText(question[key]);
      question[key] = result.text;
      corrections += result.corrections;
    }
    question.options = question.options.map((option) => {
      const result = correctText(option);
      corrections += result.corrections;
      return result.text;
    });
    return corrections;
  }

  return { correctText, correctQuestion };
}

export async function loadVietnameseSpellchecker() {
  const response = await fetch("./spellcheck/vi_VN.dic", { cache: "force-cache" });
  if (!response.ok) {
    throw new Error(`Không tải được từ điển tiếng Việt (HTTP ${response.status}).`);
  }
  return createVietnameseSpellchecker(await response.text());
}
