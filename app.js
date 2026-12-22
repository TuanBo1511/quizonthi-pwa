import { loadVietnameseSpellchecker } from "./spellcheck.js";

const LETTERS = "ABCDEFGH";
const MARK = "*✓✔√";
const NO_SHUFFLE_RE = /(tất cả|cả\s+[a-d]\b|\b[a-d]\s*(và|,|&)\s*[a-d]\b|đáp án trên|các ý trên|above|none of)/i;
const ANSWER_RE = /^\s*(?:đáp\s*án|dap\s*an|đ\.?\s*a|answer|ans|key)(?:\s*đúng)?\s*[:\-=.]?\s*(?:là\s*)?\(?([A-Ha-h])\)?(?:\W|$)/i;
const EXPLANATION_RE = /^\s*(?:giải\s*thích|giai\s*thich|hướng\s*dẫn|lời\s*giải|explanation)\s*[:\-]?\s*(.*)$/i;
const QUESTION_PREFIX_RE = /^\s*(?:câu|cau|question|q)\s*\.?\s*(\d+)\s*[\.\):\-–]?\s*(.*)$/i;
const QUESTION_NUMBER_RE = /^\s*(\d{1,4})\s*[\.\)]\s+(.+)$/;

const app = document.querySelector("#app");
const fileInput = document.querySelector("#file-input");
const submitButton = document.querySelector("#quiz-submit-button");
const settingsButton = document.querySelector("#quiz-settings-button");
const toast = document.querySelector("#toast");
const savedTheme = localStorage.getItem("quizonthi-theme") === "dark" ? "dark" : "light";
const savedLanguage = localStorage.getItem("quizonthi-language") === "en" ? "en" : "vi";
const savedSoundEnabled = localStorage.getItem("quizonthi-sound") !== "false";
const correctAnswerAudio = new Audio("./sound.wav");
correctAnswerAudio.preload = "auto";
correctAnswerAudio.playbackRate = 1;
correctAnswerAudio.volume = 0.65;
correctAnswerAudio.load();
document.body.dataset.theme = savedTheme;
document.querySelector('meta[name="theme-color"]').content = savedTheme === "dark" ? "#0b1220" : "#eff6ff";
const state = {
  files: [],
  settings: { shuffleQuestions: false, shuffleAnswers: false, autoAdvance: 0, theme: savedTheme, language: savedLanguage, soundEnabled: savedSoundEnabled },
  session: null,
  screen: "home",
  review: false,
  reviewFilter: "all",
  questionIndex: 0,
  timer: null,
  timerStarted: 0,
  toastTimeout: null
};
let answerAudioContext = null;
let answerChimeBuffer = null;
let answerChimeLoading = null;
let spellcheckerPromise = null;

function tr(vietnamese, english) {
  return state.settings.language === "en" ? english : vietnamese;
}

function questionUnit(count) {
  return state.settings.language === "en" && count === 1 ? "question" : tr("câu", "questions");
}

function secondUnit(count) {
  return state.settings.language === "en" && count === 1 ? "second" : tr("giây", "seconds");
}

function updateChromeLanguage() {
  const english = state.settings.language === "en";
  document.documentElement.lang = english ? "en" : "vi";
  document.title = english ? "Cat Quiz — Practice quizzes" : "Cat Quiz — Luyện tập trắc nghiệm";
  document.querySelector('meta[name="description"]').content = english
    ? "Practice quizzes from Word files on your phone or computer."
    : "Ứng dụng luyện tập trắc nghiệm từ file Word, dùng được trên điện thoại và máy tính.";
  document.querySelector(".brand").setAttribute("aria-label", tr("Cat Quiz, trang chủ", "Cat Quiz, home"));
  document.querySelector(".footer").textContent = "dokhactuan1511@gmail.com";
  submitButton.textContent = tr("Nộp bài", "Submit");
  settingsButton.title = tr("Cài đặt", "Settings");
  settingsButton.setAttribute("aria-label", tr("Cài đặt", "Settings"));
}

function getVietnameseSpellchecker() {
  if (!spellcheckerPromise) {
    spellcheckerPromise = loadVietnameseSpellchecker().catch((error) => {
      spellcheckerPromise = null;
      throw error;
    });
  }
  return spellcheckerPromise;
}

function escapeText(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function notify(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(state.toastTimeout);
  state.toastTimeout = setTimeout(() => toast.classList.remove("visible"), 3300);
}

function prepareAnswerAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  if (!answerAudioContext) answerAudioContext = new AudioContextClass();
  if (answerChimeLoading) return;
  answerChimeLoading = fetch("./sound.wav")
    .then((response) => {
      if (!response.ok) throw new Error(`Could not load answer sound: ${response.status}`);
      return response.arrayBuffer();
    })
    .then((data) => answerAudioContext.decodeAudioData(data))
    .then((buffer) => { answerChimeBuffer = buffer; })
    .catch((error) => {
      answerChimeLoading = null;
      console.warn("Could not preload the answer sound.", error);
    });
}

function unlockAnswerAudio() {
  prepareAnswerAudio();
  if (answerAudioContext && answerAudioContext.state === "suspended") {
    answerAudioContext.resume().catch((error) => console.warn("Could not resume answer audio.", error));
  }
}

prepareAnswerAudio();
document.addEventListener("pointerdown", unlockAnswerAudio);
document.addEventListener("keydown", unlockAnswerAudio);

function playAnswerSound(isCorrect) {
  if (!state.settings.soundEnabled) return;
  if (isCorrect) {
    if (answerAudioContext && answerChimeBuffer) {
      const source = answerAudioContext.createBufferSource();
      const gain = answerAudioContext.createGain();
      source.buffer = answerChimeBuffer;
      gain.gain.value = correctAnswerAudio.volume;
      source.connect(gain);
      gain.connect(answerAudioContext.destination);
      source.start();
      return;
    }
    correctAnswerAudio.currentTime = 0;
    correctAnswerAudio.play().catch(() => {
      notify(tr("Không phát được âm thanh đáp án.", "Could not play the answer sound."));
    });
    return;
  }
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  if (!answerAudioContext) answerAudioContext = new AudioContextClass();
  const context = answerAudioContext;
  const note = { frequency: 220, duration: 0.2, partials: [[1, 0.065], [2.4, 0.018]] };
  const play = () => {
    const now = context.currentTime;
    for (const [ratio, volume] of note.partials) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(note.frequency * ratio, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(now);
      oscillator.stop(now + note.duration + 0.01);
    }
  };
  if (context.state === "suspended") {
    context.resume().then(play).catch(() => {
      notify(tr("Trình duyệt chưa cho phép phát âm thanh. Hãy thử chọn đáp án lại.", "The browser blocked audio. Try selecting an answer again."));
    });
  } else {
    play();
  }
}

function totalQuestions() {
  return state.files.reduce((sum, file) => sum + file.questions.length, 0);
}

function getQuestionPool() {
  const files = state.files.filter((file) => file.questions.length);
  const hasParts = files.length > 1;
  return files.flatMap((file, index) => file.questions.map((question) => ({
    ...question,
    partNumber: hasParts ? index + 1 : null
  })));
}

function renderHome() {
  state.screen = "home";
  submitButton.hidden = true;
  settingsButton.hidden = false;
  settingsButton.style.order = "";
  submitButton.style.order = "";
  cancelTimer();
  updateChromeLanguage();
  const total = totalQuestions();
  const fileRows = state.files.map((file, index) => `
    <div class="file-row">
      <span class="file-name">${escapeText(file.name)}</span>
      <span class="file-count">${file.questions.length} ${questionUnit(file.questions.length)}${file.correctionCount ? ` · ${tr(`sửa ${file.correctionCount} từ`, `${file.correctionCount} ${file.correctionCount === 1 ? "word" : "words"} corrected`)}` : ""}</span>
      <button class="icon-button" type="button" data-remove-file="${index}" aria-label="${tr("Xóa", "Remove")} ${escapeText(file.name)}">×</button>
    </div>`).join("");
  const warnings = state.files.flatMap((file) => file.warnings.map((warning) => `${file.name}: ${warning}`));

  app.innerHTML = `
    <section class="home-heading">
      <p class="eyebrow">${tr("Học nhẹ nhàng, nhớ lâu hơn", "Learn at your pace, remember more")}</p>
      <h1>${tr("Luyện tập trắc nghiệm", "Practice quizzes")}</h1>
    </section>
    <div class="home-grid">
      <section class="card panel">
        <h2>${tr("Nạp đề thi", "Load a quiz")}</h2>
        <p class="subtle">${tr("Thêm một hoặc nhiều file .docx để gộp thành một bộ câu hỏi.", "Add one or more .docx files to combine them into a quiz.")}</p>
        <div class="upload-zone">
          <div class="upload-icon" aria-hidden="true">↥</div>
          <button class="button button-primary" id="choose-files" type="button">${tr("Chọn file Word", "Choose Word files")}</button>
        </div>
        <div class="file-list">${fileRows || `<p class="file-empty">${tr("Chưa có file nào được chọn.", "No files selected.")}</p>`}</div>
        <div class="total-count"><span>${tr("Tổng số câu hợp lệ", "Total valid questions")}</span><strong>${total} ${questionUnit(total)}</strong></div>
        ${warnings.length ? `<div class="warnings"><strong>${tr("Cần chú ý", "Please note")}</strong><br>${warnings.map(escapeText).join("<br>")}</div>` : ""}
      </section>
      <section class="card panel">
        <h2>${tr("Cài đặt bài làm", "Quiz options")}</h2>
        <p class="subtle">${tr("Tùy chỉnh cách ôn tập của bạn.", "Customize your practice session.")}</p>
        <div class="settings-list">
          <label class="check-row"><input id="shuffle-questions" type="checkbox" ${state.settings.shuffleQuestions ? "checked" : ""}> ${tr("Trộn thứ tự câu hỏi", "Shuffle questions")}</label>
          <label class="check-row"><input id="shuffle-answers" type="checkbox" ${state.settings.shuffleAnswers ? "checked" : ""}> ${tr("Trộn thứ tự đáp án", "Shuffle answers")}</label>
          <div>
            <label class="field-label" for="auto-advance">${tr("Tự động chuyển câu", "Auto-advance")}</label>
            <select id="auto-advance" class="select">
              <option value="0">${tr("Tắt", "Off")}</option>
              ${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${state.settings.autoAdvance === n ? "selected" : ""}>${n} ${secondUnit(n)}</option>`).join("")}
            </select>
          </div>
        </div>
        <button class="button button-primary button-block" id="start-quiz" type="button" ${total ? "" : "disabled"}>${tr("Bắt đầu làm bài", "Start quiz")} <span aria-hidden="true">→</span></button>
      </section>
    </div>`;

  document.querySelector("#choose-files").addEventListener("click", () => fileInput.click());
  document.querySelector("#start-quiz").addEventListener("click", startQuiz);
  document.querySelector("#shuffle-questions").addEventListener("change", (event) => {
    state.settings.shuffleQuestions = event.currentTarget.checked;
  });
  document.querySelector("#shuffle-answers").addEventListener("change", (event) => {
    state.settings.shuffleAnswers = event.currentTarget.checked;
  });
  document.querySelector("#auto-advance").addEventListener("change", (event) => {
    state.settings.autoAdvance = Number(event.currentTarget.value);
  });
  app.querySelectorAll("[data-remove-file]").forEach((button) => {
    button.addEventListener("click", () => {
      state.files.splice(Number(button.dataset.removeFile), 1);
      renderHome();
    });
  });
}

fileInput.addEventListener("change", async (event) => {
  const files = Array.from(event.currentTarget.files || []);
  event.currentTarget.value = "";
  if (!files.length) return;
  notify(tr(`Đang đọc ${files.length} file Word…`, `Reading ${files.length} Word ${files.length === 1 ? "file" : "files"}…`));
  let spellchecker;
  try {
    spellchecker = await getVietnameseSpellchecker();
  } catch (error) {
    notify(tr(`Không thể nạp đề: ${error.message || "Không tải được từ điển chính tả."}`, `Could not load quiz: ${error.message || "The spell-check dictionary could not be loaded."}`));
    return;
  }
  let imported = 0;
  for (const file of files) {
    try {
      if (!file.name.toLowerCase().endsWith(".docx")) {
        throw new Error(tr("Chỉ hỗ trợ .docx. Hãy mở file .doc bằng Word và lưu lại dưới dạng .docx.", "Only .docx files are supported. Open the .doc file in Word and save it as .docx."));
      }
      const { questions, warnings } = await parseDocx(file);
      const correctionCount = questions.reduce((sum, question) => sum + spellchecker.correctQuestion(question), 0);
      state.files.push({ name: file.name, size: file.size, questions, warnings, correctionCount });
      imported += 1;
    } catch (error) {
      notify(tr(`${file.name}: ${error.message || "Không đọc được file."}`, `${file.name}: ${error.message || "Could not read the file."}`));
    }
  }
  renderHome();
  if (imported) {
    const corrected = state.files.slice(-imported).reduce((sum, file) => sum + file.correctionCount, 0);
    notify(tr(`Đã nạp ${imported} file; tự sửa ${corrected} từ có gợi ý duy nhất.`, `Loaded ${imported} ${imported === 1 ? "file" : "files"}; corrected ${corrected} ${corrected === 1 ? "word" : "words"} with a single suggestion.`));
  }
});

function normalizeText(text) {
  return text.replace(/\u00a0/g, " ").replace(/\u200b/g, "").replace(/\t/g, " ")
    .replace(/[：]/g, ":").replace(/[．]/g, ".").replace(/[）]/g, ")").replace(/[（]/g, "(")
    .replace(/\s+/g, " ").trim();
}

function bytesToDataUrl(bytes, mime) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function readZipEntries(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error(tr("Tệp .docx không có cấu trúc ZIP hợp lệ.", "The .docx file does not have a valid ZIP structure."));

  const entries = new Map();
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  for (let entry = 0; entry < count; entry += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error(tr("Tệp Word bị lỗi cấu trúc.", "The Word file has a damaged structure."));
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    entries.set(name, { method, compressedSize, data: bytes.subarray(dataStart, dataStart + compressedSize) });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflateEntry(entry) {
  if (!entry) return null;
  if (entry.method === 0) return entry.data;
  if (entry.method !== 8 || typeof DecompressionStream === "undefined") {
    throw new Error(tr("Trình duyệt chưa hỗ trợ giải nén file Word này. Hãy cập nhật Safari/iOS rồi thử lại.", "This browser cannot extract this Word file. Update Safari/iOS and try again."));
  }
  try {
    const stream = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    throw new Error(tr("Không thể giải nén file Word. Tệp có thể bị lỗi hoặc trình duyệt quá cũ.", "Could not extract the Word file. It may be damaged or the browser may be outdated."));
  }
}

async function zipText(entries, name) {
  const bytes = await inflateEntry(entries.get(name));
  return bytes ? new TextDecoder().decode(bytes) : "";
}

function parseXml(xml, label) {
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  if (parsed.querySelector("parsererror")) throw new Error(tr(`Không đọc được phần ${label} trong file Word.`, "Could not read a section of the Word file."));
  return parsed;
}

function localName(node) {
  return node.localName || node.nodeName.split(":").pop();
}

function relationshipId(node) {
  for (const attr of Array.from(node.attributes || [])) {
    if (attr.localName === "embed" || attr.localName === "id") return attr.value;
  }
  return "";
}

function mediaMime(path) {
  const ext = path.split(".").pop().toLowerCase();
  return ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff", webp: "image/webp" })[ext] || "application/octet-stream";
}

async function parseDocx(file) {
  const entries = readZipEntries(await file.arrayBuffer());
  const documentXml = await zipText(entries, "word/document.xml");
  if (!documentXml) throw new Error(tr("Không tìm thấy nội dung tài liệu Word.", "No content was found in the Word document."));
  const document = parseXml(documentXml, "nội dung");
  const relXml = await zipText(entries, "word/_rels/document.xml.rels");
  const relationships = new Map();
  if (relXml) {
    for (const rel of Array.from(parseXml(relXml, "liên kết ảnh").getElementsByTagName("*"))) {
      if (localName(rel) !== "Relationship") continue;
      relationships.set(rel.getAttribute("Id"), rel.getAttribute("Target"));
    }
  }
  const mediaCache = new Map();
  const mediaUrl = async (target) => {
    const path = target.replace(/^\/+/, "").startsWith("word/") ? target.replace(/^\/+/, "") : `word/${target.replace(/^\/+/, "")}`;
    if (mediaCache.has(path)) return mediaCache.get(path);
    const bytes = await inflateEntry(entries.get(path));
    if (!bytes) return null;
    const url = bytesToDataUrl(bytes, mediaMime(path));
    mediaCache.set(path, url);
    return url;
  };
  const paragraphRows = [];
  const collectParagraphs = async (node) => {
    for (const child of Array.from(node.children)) {
      const name = localName(child);
      if (name === "p") {
        let text = "";
        let marked = false;
        const runs = child.getElementsByTagName("*");
        for (const element of Array.from(runs)) {
          const tag = localName(element);
          if (tag === "t" || tag === "delText") text += element.textContent;
          else if (tag === "tab") text += " ";
          else if (tag === "br" || tag === "cr") text += "\n";
          else if (["b", "bCs", "i", "iCs", "u", "highlight"].includes(tag)) marked = true;
          else if (tag === "color" && element.getAttribute("val") && !["000000", "auto", "AUTO"].includes(element.getAttribute("val"))) marked = true;
        }
        const images = [];
        for (const element of Array.from(child.getElementsByTagName("*"))) {
          if (localName(element) !== "blip" && localName(element) !== "imagedata") continue;
          const target = relationships.get(relationshipId(element));
          if (!target || target.startsWith("http:") || target.startsWith("https:")) continue;
          const url = await mediaUrl(target);
          if (url) images.push(url);
        }
        paragraphRows.push({ text, marked, images });
      } else if (name === "tbl") {
        await collectParagraphs(child);
      } else if (name === "tr" || name === "tc") {
        await collectParagraphs(child);
      }
    }
  };
  const body = Array.from(document.getElementsByTagName("*")).find((element) => localName(element) === "body");
  if (!body) throw new Error(tr("Tài liệu không có phần nội dung.", "The document has no body content."));
  await collectParagraphs(body);
  return parseQuestionRows(paragraphRows, file.name);
}

function parseOptions(line) {
  const optionRe = new RegExp(`^\\s*(?<mark>[${MARK}]*)\\s*\\(?([A-Ha-h])\\s*[.\\):]\\s*(.*)$`);
  const match = line.match(optionRe);
  if (!match) return null;
  const letter = match[2];
  if (letter === letter.toLowerCase() && !new RegExp(`^\\s*[${MARK}]*\\s*\\(?[a-h]\\s*[.\\):]\\s`).test(line)) return null;
  const normalize = (part) => {
    const item = part.match(optionRe);
    if (!item) return null;
    let text = item[3].trim();
    let marked = Boolean(item[1]);
    if (text.endsWith("*")) {
      text = text.replace(/\*+\s*$/, "").trim();
      marked = true;
    }
    return { letter: item[2].toUpperCase(), text, marked };
  };
  const parts = line.trim().split(new RegExp(`\\s+(?=[${MARK}]*\\s*\\(?[A-Ha-h][.\\)]\\s)`));
  if (parts.length > 1) {
    const items = parts.map(normalize);
    if (items.every(Boolean) && items.every((item, index) => item.letter.charCodeAt(0) === items[0].letter.charCodeAt(0) + index)) return items;
  }
  return [normalize(line)];
}

function makeQuestion(current, warnings, fileName) {
  let lines = current.lines.slice();
  let options = current.options.slice();
  if (!options.length && lines.length >= 4 && lines.length <= 8) {
    options = lines.slice(1).map(([text, marked], index) => ({
      letter: LETTERS[index], text, marked, images: []
    }));
    lines = lines.slice(0, 1);
  }
  options = options.filter((option) => option.text.trim() || option.images?.length);
  const text = lines.map(([line]) => line).join("\n").trim() || (current.images.length ? tr("Quan sát hình và chọn đáp án đúng:", "Look at the image and choose the correct answer:") : "");
  const label = current.label;
  if (!text) {
    warnings.push(tr(`Câu ${label}: thiếu nội dung câu hỏi, đã bỏ qua.`, `Question ${label}: missing question text; skipped.`));
    return null;
  }
  if (options.length < 2) {
    warnings.push(tr(`Câu ${label}: có ít hơn 2 đáp án lựa chọn, đã bỏ qua.`, `Question ${label}: fewer than 2 answer choices; skipped.`));
    return null;
  }
  let correct = current.answer ? options.findIndex((option) => option.letter === current.answer) : -1;
  if (correct < 0 && current.answer && current.answer.charCodeAt(0) - 65 < options.length) correct = current.answer.charCodeAt(0) - 65;
  if (correct < 0) {
    const marked = options.map((option, index) => option.marked ? index : -1).filter((index) => index >= 0);
    if (marked.length && marked.length < options.length) {
      correct = marked[0];
      if (marked.length > 1) warnings.push(tr(`Câu ${label}: có nhiều đáp án được đánh dấu; lấy đáp án đầu tiên.`, `Question ${label}: multiple answers were marked; using the first one.`));
    }
  }
  if (correct < 0) {
    warnings.push(tr(`Câu ${label}: không tìm thấy đáp án đúng, đã bỏ qua.`, `Question ${label}: no correct answer found; skipped.`));
    return null;
  }
  return {
    text,
    options: options.map((option) => option.text.trim()),
    correct,
    explanation: current.explanation.join(" ").trim(),
    images: current.images,
    optionImages: options.map((option) => option.images || []),
    explanationImages: current.explanationImages
  };
}

function parseQuestionRows(rows, fileName, loose = false) {
  const questions = [];
  const warnings = [];
  let current = null;
  let count = 0;
  let pendingImages = [];
  const close = () => {
    if (!current) return;
    const question = makeQuestion(current, warnings, fileName);
    if (question) questions.push(question);
    current = null;
  };
  const create = (text, marked, label) => {
    count += 1;
    const question = {
      label: label || count, lines: text ? [[text, marked]] : [], options: [], answer: null,
      explanation: [], inExplanation: false, images: pendingImages, explanationImages: []
    };
    pendingImages = [];
    return question;
  };
  for (const row of rows) {
    const lines = row.text.split(/[\n\r\x0b\x0c]+/);
    for (const raw of lines) {
      const line = normalizeText(raw);
      if (!line) continue;
      const answer = line.match(ANSWER_RE);
      if (answer && current) {
        current.answer = answer[1].toUpperCase();
        current.inExplanation = false;
        continue;
      }
      const explanation = line.match(EXPLANATION_RE);
      if (explanation && current) {
        current.explanation.push(explanation[1]);
        current.inExplanation = true;
        continue;
      }
      const options = parseOptions(line);
      if (options) {
        if (!current) continue;
        current.inExplanation = false;
        for (const option of options) {
          current.options.push({ ...option, marked: (row.marked && options.length === 1) || option.marked, images: [] });
        }
        continue;
      }
      const questionLabel = line.match(QUESTION_PREFIX_RE) || line.match(QUESTION_NUMBER_RE);
      if (questionLabel) {
        close();
        current = create(questionLabel[2].trim(), false, questionLabel[1]);
        continue;
      }
      if (!current) {
        current = create(line, row.marked);
      } else if (current.inExplanation) {
        current.explanation.push(line);
      } else if (current.options.length) {
        if (current.answer) {
          if (loose) {
            close();
            current = create(line, row.marked);
          } else {
            current.explanation.push(line);
          }
        } else if (loose && current.options.length >= 4) {
          close();
          current = create(line, row.marked);
        } else {
          current.options[current.options.length - 1].text += ` ${line}`;
          current.options[current.options.length - 1].marked ||= row.marked;
        }
      } else {
        current.lines.push([line, row.marked]);
      }
    }
    if (row.images.length) {
      if (!current) pendingImages.push(...row.images);
      else if (current.inExplanation) current.explanationImages.push(...row.images);
      else if (current.options.length && !current.answer) current.options[current.options.length - 1].images.push(...row.images);
      else if (current.options.length && current.answer) pendingImages.push(...row.images);
      else current.images.push(...row.images);
    }
  }
  close();
  if (!questions.length && !loose) return parseQuestionRows(rows, fileName, true);
  return { questions, warnings };
}

function shuffledQuestions(pool) {
  const questions = pool.map((question) => structuredClone(question));
  if (state.settings.shuffleQuestions) shuffle(questions);
  if (state.settings.shuffleAnswers) {
    for (const question of questions) {
      if (question.options.some((option) => NO_SHUFFLE_RE.test(option))) continue;
      const order = question.options.map((_, index) => index);
      shuffle(order);
      question.options = order.map((index) => question.options[index]);
      question.optionImages = order.map((index) => question.optionImages[index] || []);
      question.correct = order.indexOf(question.correct);
    }
  }
  return questions;
}

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function newSession(questions, title) {
  return {
    questions, title, autoAdvance: state.settings.autoAdvance,
    answers: Array(questions.length).fill(null), firstTryCorrect: Array(questions.length).fill(null),
    startedAt: Date.now(), endedAt: null, redoCount: 0
  };
}

function startQuiz() {
  const pool = getQuestionPool();
  if (!pool.length) return;
  state.session = newSession(shuffledQuestions(pool), "Làm bài");
  state.review = false;
  state.reviewFilter = "all";
  state.questionIndex = 0;
  renderQuiz();
}

function isCorrect(index) {
  return state.session.answers[index] === state.session.questions[index].correct;
}

function isWrong(index) {
  const answer = state.session.answers[index];
  return answer !== null && answer !== state.session.questions[index].correct;
}

function completedCount() {
  return state.session.answers.filter((answer) => answer !== null).length;
}

function correctCount() {
  return state.session.answers.reduce((sum, answer, index) => sum + (answer === state.session.questions[index].correct ? 1 : 0), 0);
}

function wrongCount() {
  return state.session.answers.reduce((sum, answer, index) => sum + (answer !== null && answer !== state.session.questions[index].correct ? 1 : 0), 0);
}

function missedCount() {
  return state.session.answers.filter((answer, index) => answer === null || answer !== state.session.questions[index].correct).length;
}

function renderQuiz() {
  state.screen = "quiz";
  submitButton.hidden = state.review;
  settingsButton.hidden = false;
  settingsButton.style.order = "0";
  submitButton.style.order = "1";
  cancelTimer();
  updateChromeLanguage();
  const session = state.session;
  const n = session.questions.length;
  const index = Math.max(0, Math.min(state.questionIndex, n - 1));
  state.questionIndex = index;
  const question = session.questions[index];
  const displayedQuestions = question.partNumber
    ? session.questions.filter((item) => item.partNumber === question.partNumber)
    : session.questions;
  const displayedQuestionNumber = displayedQuestions.indexOf(question) + 1;
  const answer = session.answers[index];
  const reveal = answer !== null || state.review;
  const options = question.options.map((option, optionIndex) => {
    let status = "";
    let letter = LETTERS[optionIndex];
    if (reveal && optionIndex === question.correct) {
      status = "correct";
      letter = "✓";
    } else if (reveal && optionIndex === answer) {
      status = "wrong";
      letter = "×";
    } else if (reveal) {
      status = "dimmed";
    }
    const images = (question.optionImages[optionIndex] || []).map((image) =>
      `<img class="option-image" src="${image}" alt="${tr("Hình ảnh trong đáp án", "Image in answer")} ${LETTERS[optionIndex]}" data-zoom>`
    ).join("");
    return `<button type="button" class="option ${status}" data-option="${optionIndex}" ${answer !== null || state.review ? "disabled" : ""}>
      <span class="option-letter">${letter}</span><span class="option-copy">${escapeText(option)}${images}</span>
    </button>`;
  }).join("");
  let feedback = "";
  let feedbackClass = "";
  if (answer === null && state.review) {
    feedback = tr(`Bạn chưa trả lời câu này — đáp án đúng là ${LETTERS[question.correct]}`, `You left this blank — the correct answer is ${LETTERS[question.correct]}`);
    feedbackClass = "pending";
  } else if (answer !== null && answer === question.correct) {
    feedback = tr("✓ Chính xác!", "✓ Correct!");
    feedbackClass = "correct";
  } else if (answer !== null) {
    feedback = tr(`Chưa đúng — bạn chọn ${LETTERS[answer]}, đáp án đúng là ${LETTERS[question.correct]}`, `Incorrect — you chose ${LETTERS[answer]}; the correct answer is ${LETTERS[question.correct]}`);
    feedbackClass = "wrong";
  }
  const explanation = reveal && question.explanation ? `<p class="explanation">${tr("Giải thích:", "Explanation:")} ${escapeText(question.explanation)}</p>` : "";
  const explanationImages = reveal ? question.explanationImages.map((image) =>
    `<img class="question-image" src="${image}" alt="${tr("Hình trong phần giải thích", "Image in the explanation")}" data-zoom>`
  ).join("") : "";
  const questionImages = question.images.map((image) =>
    `<img class="question-image" src="${image}" alt="${tr("Hình minh họa câu hỏi", "Question illustration")}" data-zoom>`
  ).join("");
  const previous = findAllowed(index, -1);
  const next = findAllowed(index, 1);
  const missed = missedCount();
  const wrong = wrongCount();
  const parts = new Map();
  session.questions.forEach((item, questionIndex) => {
    const partNumber = item.partNumber || 0;
    const part = parts.get(partNumber) || { partNumber, count: 0, completed: 0, questionIndices: [] };
    part.count += 1;
    part.questionIndices.push(questionIndex);
    if (session.answers[questionIndex] !== null) part.completed += 1;
    parts.set(partNumber, part);
  });
  const activePart = parts.get(question.partNumber || 0);
  const activePartName = activePart.partNumber ? tr(`Phần ${activePart.partNumber}`, `Part ${activePart.partNumber}`) : tr("bài làm", "quiz");
  const activePartQuestionButtons = activePart ? activePart.questionIndices.map((questionIndex, partQuestionIndex) => {
    const status = isCorrect(questionIndex) ? "correct" : isWrong(questionIndex) ? "wrong" : "pending";
    const statusLabel = status === "correct" ? tr("đúng", "correct") : status === "wrong" ? tr("sai", "incorrect") : tr("chưa làm", "unanswered");
    const questionNumber = partQuestionIndex + 1;
    return `<button class="question-chip part-question-chip ${status} ${questionIndex === index ? "current" : ""}" type="button"
      data-current-part-question="${questionIndex}" aria-label="${tr("Câu", "Question")} ${questionNumber}, ${statusLabel}"
      ${questionIndex === index ? 'aria-current="step"' : ""}>${questionNumber}</button>`;
  }).join("") : "";
  const activePartHeading = parts.size > 1 && activePart ? `
    <button class="quiz-current-part-heading" id="current-part-index-button" type="button"
      aria-label="${tr("Mở mục lục câu hỏi", "Open question index")}, ${tr(`Phần ${activePart.partNumber}`, `Part ${activePart.partNumber}`)}: ${tr(`đã làm ${activePart.completed}/${activePart.count} câu`, `${activePart.completed}/${activePart.count} answered`)}">
      <div class="quiz-current-part-summary"><strong>${tr(`Phần ${activePart.partNumber}`, `Part ${activePart.partNumber}`)}</strong><span>${tr(`Đã làm ${activePart.completed}/${activePart.count} câu`, `${activePart.completed}/${activePart.count} answered`)}</span></div>
    </button>` : "";
  const activePartProgress = activePart ? `
    <div class="quiz-current-part">
      ${activePartHeading}
      <div class="quiz-current-question-strip" role="group" aria-label="${tr("Danh sách câu hỏi của", "Question list for")} ${activePartName}">
        ${activePartQuestionButtons}
      </div>
      <div class="quiz-part-progress-track" role="progressbar" aria-label="${tr("Tiến độ", "Progress")} ${activePartName}: ${activePart.completed}/${activePart.count} ${questionUnit(activePart.count)}"
        aria-valuemin="0" aria-valuemax="${activePart.count}" aria-valuenow="${activePart.completed}">
        <div class="quiz-part-progress-value" style="width:${activePart.completed / activePart.count * 100}%"></div>
      </div>
    </div>` : "";

  app.innerHTML = `
    <div class="quiz-layout">
      <section class="quiz-main">
        <div class="quiz-header">
          <h1 class="question-number">${tr("Câu", "Question")} ${displayedQuestionNumber} / ${displayedQuestions.length}</h1>
          <span class="badge">${state.review ? tr("Xem lại bài làm", "Review answers") : escapeText(({ "Làm bài": tr("Làm bài", "Quiz"), "Làm lại câu sai": tr("Làm lại câu sai", "Retry missed questions"), "Làm lại toàn bộ": tr("Làm lại toàn bộ", "Retry all questions") })[session.title] || session.title)}</span>
          <span class="timer" id="timer-label"></span>
          ${state.review ? `<div class="review-tools"><button class="button ${state.reviewFilter === "all" ? "button-soft" : "button-outline"}" id="filter-all" type="button">${tr("Tất cả", "All")}</button><button class="button ${state.reviewFilter === "missed" ? "button-soft" : "button-outline"}" id="filter-missed" type="button">${tr("Sai / bỏ trống", "Incorrect / unanswered")}</button></div>` : ""}
        </div>
        <div class="quiz-scroll">
          <article class="card question-card">
            <div class="question-accent"></div>
            <p class="question-text">${escapeText(question.text)}</p>
            ${questionImages ? `<div class="question-images">${questionImages}</div>` : ""}
          </article>
          <div class="options-list">${options}</div>
          ${feedback ? `<p class="feedback ${feedbackClass}">${escapeText(feedback)}</p>` : ""}
          ${explanation}
          ${explanationImages ? `<div class="explanation-images">${explanationImages}</div>` : ""}
        </div>
        <div class="quiz-controls">
          ${activePartProgress}
          <button class="button button-outline" id="previous-question" type="button" ${previous < 0 ? "disabled" : ""}>← ${tr("Trước", "Previous")}</button>
          ${state.review ? `<button class="button button-outline" id="controls-result" type="button">${tr("Kết quả", "Results")}</button>` : `<button class="button button-warning" id="retry-question" type="button" ${missed ? "" : "disabled"}>${tr("Làm lại câu sai", "Retry missed")} (${wrong})</button>`}
          <button class="button button-primary" id="next-question" type="button" ${next < 0 ? "disabled" : ""}>${tr("Sau", "Next")} →</button>
        </div>
      </section>
    </div>`;

  app.querySelectorAll("[data-option]").forEach((button) => button.addEventListener("click", () => chooseOption(Number(button.dataset.option))));
  app.querySelector("#previous-question").addEventListener("click", () => moveQuestion(-1));
  app.querySelector("#next-question").addEventListener("click", () => moveQuestion(1));
  const currentPartButton = app.querySelector("#current-part-index-button");
  if (currentPartButton) currentPartButton.addEventListener("click", () => openQuestionIndex());
  app.querySelectorAll("[data-current-part-question]").forEach((button) => {
    button.addEventListener("click", () => goTo(Number(button.dataset.currentPartQuestion)));
  });
  const activePartQuestion = app.querySelector(".part-question-chip.current");
  const activePartQuestionStrip = app.querySelector(".quiz-current-question-strip");
  if (activePartQuestion && activePartQuestionStrip) {
    const stripBounds = activePartQuestionStrip.getBoundingClientRect();
    const questionBounds = activePartQuestion.getBoundingClientRect();
    activePartQuestionStrip.scrollLeft += questionBounds.left + questionBounds.width / 2 - stripBounds.left - stripBounds.width / 2;
  }
  if (state.review) {
    app.querySelector("#controls-result").addEventListener("click", renderResult);
    app.querySelector("#filter-all").addEventListener("click", () => setReviewFilter("all"));
    app.querySelector("#filter-missed").addEventListener("click", () => setReviewFilter("missed"));
  } else {
    app.querySelector("#retry-question").addEventListener("click", retryMissed);
  }
  app.querySelectorAll("[data-zoom]").forEach((image) => image.addEventListener("click", () => {
    const dialog = document.createElement("dialog");
    dialog.className = "image-dialog";
    const zoomed = document.createElement("img");
    zoomed.src = image.src;
    zoomed.alt = image.alt;
    dialog.append(zoomed);
    dialog.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }));
}

function renderCurrentScreen() {
  if (state.screen === "home") renderHome();
  else if (state.screen === "quiz" && state.session) {
    const resumeAutoAdvance = !state.review && state.session.autoAdvance > 0 &&
      state.session.answers[state.questionIndex] !== null;
    renderQuiz();
    if (resumeAutoAdvance) startAutoAdvance();
  }
  else if (state.screen === "result" && state.session) renderResult();
}

function openSettings() {
  const inQuiz = state.screen === "quiz" && Boolean(state.session);
  const dialog = document.createElement("dialog");
  dialog.className = "settings-dialog";
  dialog.innerHTML = `
    <div class="settings-dialog-header">
      <h2>${tr("Cài đặt", "Settings")}</h2>
      <button class="icon-button" type="button" data-close-settings aria-label="${tr("Đóng cài đặt", "Close settings")}">×</button>
    </div>
    <div class="settings-dialog-body">
      <div class="setting-switch-row">
        <span class="field-label">${tr("Âm thanh đáp án", "Answer sound")}</span>
        <label class="setting-switch">
          <span class="setting-switch-status">${state.settings.soundEnabled ? tr("Bật", "On") : tr("Tắt", "Off")}</span>
          <input id="sound-enabled" class="setting-switch-input" type="checkbox" role="switch"
            aria-label="${tr("Âm thanh đáp án", "Answer sound")}" ${state.settings.soundEnabled ? "checked" : ""}>
          <span class="setting-switch-track" aria-hidden="true"><span class="setting-switch-thumb"></span></span>
        </label>
      </div>
      <div class="setting-switch-row">
        <span class="field-label">${tr("Giao diện tối", "Dark theme")}</span>
        <label class="setting-switch">
          <span class="setting-switch-status">${state.settings.theme === "dark" ? tr("Bật", "On") : tr("Tắt", "Off")}</span>
          <input id="theme-enabled" class="setting-switch-input" type="checkbox" role="switch"
            aria-label="${tr("Giao diện tối", "Dark theme")}" ${state.settings.theme === "dark" ? "checked" : ""}>
          <span class="setting-switch-track" aria-hidden="true"><span class="setting-switch-thumb"></span></span>
        </label>
      </div>
      <div>
        <label class="field-label" for="app-language">${tr("Ngôn ngữ", "Language")}</label>
        <select id="app-language" class="select">
          <option value="vi" ${state.settings.language === "vi" ? "selected" : ""}>Tiếng Việt</option>
          <option value="en" ${state.settings.language === "en" ? "selected" : ""}>English</option>
        </select>
      </div>
      ${inQuiz ? `
        <div>
          <label class="field-label" for="quiz-auto-advance">${tr("Tự động chuyển câu", "Auto-advance")}</label>
          <select id="quiz-auto-advance" class="select">
            <option value="0" ${state.session.autoAdvance === 0 ? "selected" : ""}>${tr("Tắt", "Off")}</option>
            ${[1, 2, 3, 4, 5].map((seconds) => `<option value="${seconds}" ${state.session.autoAdvance === seconds ? "selected" : ""}>${seconds} ${secondUnit(seconds)}</option>`).join("")}
          </select>
        </div>
        <button class="button button-outline button-block" id="open-question-index" type="button">${tr("Mục lục câu hỏi", "Question index")}</button>` : ""}
    </div>`;
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector("[data-close-settings]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  const autoAdvanceSelect = dialog.querySelector("#quiz-auto-advance");
  if (autoAdvanceSelect) autoAdvanceSelect.addEventListener("change", (event) => {
    const seconds = Number(event.currentTarget.value);
    state.settings.autoAdvance = seconds;
    state.session.autoAdvance = seconds;
    renderQuiz();
  });
  dialog.querySelector("#sound-enabled").addEventListener("change", (event) => {
    state.settings.soundEnabled = event.currentTarget.checked;
    localStorage.setItem("quizonthi-sound", String(state.settings.soundEnabled));
    event.currentTarget.closest(".setting-switch-row").querySelector(".setting-switch-status").textContent = state.settings.soundEnabled
      ? tr("Bật", "On")
      : tr("Tắt", "Off");
  });
  dialog.querySelector("#theme-enabled").addEventListener("change", (event) => {
    const theme = event.currentTarget.checked ? "dark" : "light";
    state.settings.theme = theme;
    document.body.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#0b1220" : "#eff6ff";
    localStorage.setItem("quizonthi-theme", theme);
    event.currentTarget.closest(".setting-switch-row").querySelector(".setting-switch-status").textContent = theme === "dark" ? tr("Bật", "On") : tr("Tắt", "Off");
  });
  dialog.querySelector("#app-language").addEventListener("change", (event) => {
    state.settings.language = event.currentTarget.value === "en" ? "en" : "vi";
    localStorage.setItem("quizonthi-language", state.settings.language);
    dialog.addEventListener("close", () => renderCurrentScreen(), { once: true });
    dialog.close();
  });
  const questionIndexButton = dialog.querySelector("#open-question-index");
  if (questionIndexButton) questionIndexButton.addEventListener("click", () => openQuestionIndex(dialog));
}

function openQuestionIndex(settingsDialog) {
  const dialog = document.createElement("dialog");
  dialog.className = "question-index-dialog";
  const questions = state.session.questions;
  const groups = [];
  questions.forEach((question, index) => {
    const partNumber = question.partNumber || 0;
    let group = groups.find((item) => item.partNumber === partNumber);
    if (!group) {
      group = { partNumber, indices: [], completed: 0 };
      groups.push(group);
    }
    group.indices.push(index);
    if (state.session.answers[index] !== null) group.completed += 1;
  });
  groups.sort((left, right) => left.partNumber - right.partNumber);
  const hasParts = groups.filter((group) => group.partNumber > 0).length > 1;
  const partCards = groups.map((group) => {
    const title = group.partNumber ? tr(`Phần ${group.partNumber}`, `Part ${group.partNumber}`) : tr("Câu hỏi khác", "Other questions");
    return `
      <button class="question-index-part-button" type="button" data-open-part="${group.partNumber}"
        aria-label="${title}, ${tr(`đã làm ${group.completed}/${group.indices.length} câu`, `${group.completed}/${group.indices.length} answered`)}">
        <span class="question-index-part-summary"><strong>${title}</strong><span>${tr(`Đã làm ${group.completed}/${group.indices.length} câu`, `${group.completed}/${group.indices.length} answered`)}</span></span>
        <span class="quiz-part-progress-track" role="progressbar" aria-label="${tr("Tiến độ", "Progress")} ${title}: ${group.completed}/${group.indices.length} ${questionUnit(group.indices.length)}"
          aria-valuemin="0" aria-valuemax="${group.indices.length}" aria-valuenow="${group.completed}">
          <span class="quiz-part-progress-value" style="width:${group.completed / group.indices.length * 100}%"></span>
        </span>
      </button>`;
  }).join("");
  const sections = groups.map((group) => {
    const title = group.partNumber ? tr(`Phần ${group.partNumber}`, `Part ${group.partNumber}`) : tr("Câu hỏi khác", "Other questions");
    const partHeading = hasParts ? `
      <div class="question-index-part-view-heading">
        <button class="button button-outline question-index-back" type="button" data-show-parts>← ${tr("Tất cả phần", "All parts")}</button>
        <span class="question-index-part-summary"><strong>${title}</strong><span>${tr(`Đã làm ${group.completed}/${group.indices.length} câu`, `${group.completed}/${group.indices.length} answered`)}</span></span>
        <span class="quiz-part-progress-track" role="progressbar" aria-label="${tr("Tiến độ", "Progress")} ${title}: ${group.completed}/${group.indices.length} ${questionUnit(group.indices.length)}"
          aria-valuemin="0" aria-valuemax="${group.indices.length}" aria-valuenow="${group.completed}">
          <span class="quiz-part-progress-value" style="width:${group.completed / group.indices.length * 100}%"></span>
        </span>
      </div>` : "";
    return `
      <section class="question-index-section" data-part-section="${group.partNumber}" ${hasParts ? "hidden" : ""}>
        ${partHeading}
        <div class="question-grid">
          ${group.indices.map((index, partQuestionIndex) => {
            const status = isCorrect(index) ? "correct" : isWrong(index) ? "wrong" : "pending";
            const statusLabel = status === "correct" ? tr("đúng", "correct") : status === "wrong" ? tr("sai", "incorrect") : tr("chưa làm", "unanswered");
            const questionNumber = partQuestionIndex + 1;
            return `<button class="question-chip ${status} ${index === state.questionIndex ? "current" : ""}" type="button" data-index-question="${index}" aria-label="${tr("Câu", "Question")} ${questionNumber}, ${statusLabel}" ${index === state.questionIndex ? 'aria-current="step"' : ""}>${questionNumber}</button>`;
          }).join("")}
        </div>
      </section>`;
  }).join("");
  dialog.innerHTML = `
    <div class="settings-dialog-header">
      <h2>${tr("Mục lục câu hỏi", "Question index")}</h2>
      <button class="icon-button" type="button" data-close-index aria-label="${tr("Đóng mục lục", "Close index")}">×</button>
    </div>
    <div class="question-index-summary">${tr(`Đã làm ${completedCount()}/${questions.length} câu · ✓ ${correctCount()} đúng · × ${wrongCount()} sai`, `${completedCount()}/${questions.length} answered · ✓ ${correctCount()} correct · × ${wrongCount()} incorrect`)}</div>
    <div class="question-index-content">
      ${hasParts ? `<div class="question-index-part-list" data-part-list>${partCards}</div>` : ""}
      ${sections}
    </div>`;
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector("[data-close-index]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  if (hasParts) {
    const partList = dialog.querySelector("[data-part-list]");
    dialog.querySelectorAll("[data-open-part]").forEach((button) => {
      button.addEventListener("click", () => {
        partList.hidden = true;
        dialog.querySelector(`[data-part-section="${button.dataset.openPart}"]`).hidden = false;
        dialog.querySelector(".question-index-content").scrollTop = 0;
      });
    });
    dialog.querySelectorAll("[data-show-parts]").forEach((button) => {
      button.addEventListener("click", () => {
        dialog.querySelectorAll("[data-part-section]").forEach((section) => { section.hidden = true; });
        partList.hidden = false;
        dialog.querySelector(".question-index-content").scrollTop = 0;
      });
    });
  }
  dialog.querySelectorAll("[data-index-question]").forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.indexQuestion);
      state.reviewFilter = "all";
      dialog.close();
      if (settingsDialog) settingsDialog.close();
      goTo(index);
    });
  });
}

function findAllowed(index, direction) {
  for (let next = index + direction; next >= 0 && next < state.session.questions.length; next += direction) {
    if (state.reviewFilter !== "missed" || !isCorrect(next)) return next;
  }
  return -1;
}

function moveQuestion(direction) {
  const next = findAllowed(state.questionIndex, direction);
  if (next >= 0) goTo(next);
}

function goTo(index) {
  state.questionIndex = index;
  renderQuiz();
}

function chooseOption(index) {
  if (state.review || state.session.answers[state.questionIndex] !== null) return;
  const q = state.session.questions[state.questionIndex];
  state.session.answers[state.questionIndex] = index;
  state.session.firstTryCorrect[state.questionIndex] = index === q.correct;
  playAnswerSound(index === q.correct);
  renderQuiz();
  if (state.session.autoAdvance > 0) startAutoAdvance();
}

function setReviewFilter(filter) {
  state.reviewFilter = filter;
  if (filter === "missed" && isCorrect(state.questionIndex)) {
    const missed = state.session.questions.findIndex((_, index) => !isCorrect(index));
    if (missed >= 0) state.questionIndex = missed;
  }
  renderQuiz();
}

function startAutoAdvance() {
  cancelTimer();
  const seconds = state.session.autoAdvance;
  state.timerStarted = Date.now();
  const label = app.querySelector("#timer-label");
  const tick = () => {
    const remaining = seconds - (Date.now() - state.timerStarted) / 1000;
    if (remaining <= 0) {
      state.timer = null;
      const next = findAllowed(state.questionIndex, 1);
      if (next >= 0) goTo(next);
      else label.textContent = tr("Đã hết câu — hãy nộp bài", "End of quiz — submit when ready");
      return;
    }
    state.timer = setTimeout(tick, 100);
  };
  tick();
}

function cancelTimer() {
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
}

function submitQuiz() {
  const unanswered = state.session.answers.filter((answer) => answer === null).length;
  if (unanswered && !window.confirm(tr(`Bạn còn ${unanswered} câu chưa làm. Vẫn nộp bài?`, `You have ${unanswered} unanswered questions. Submit anyway?`))) return;
  state.session.endedAt = Date.now();
  renderResult();
}

function retryMissed() {
  const missed = state.session.questions.filter((question, index) => state.session.answers[index] === null || state.session.answers[index] !== question.correct);
  if (!missed.length) return;
  const next = newSession(shuffledQuestions(missed), "Làm lại câu sai");
  next.redoCount = state.session.redoCount + 1;
  state.session = next;
  state.review = false;
  state.reviewFilter = "all";
  state.questionIndex = 0;
  renderQuiz();
}

function renderResult() {
  cancelTimer();
  state.screen = "result";
  submitButton.hidden = true;
  settingsButton.hidden = false;
  settingsButton.style.order = "";
  submitButton.style.order = "";
  updateChromeLanguage();
  const session = state.session;
  const count = session.questions.length;
  const correct = correctCount();
  const wrong = wrongCount();
  const skipped = count - correct - wrong;
  const percent = count ? correct / count * 100 : 0;
  const elapsed = Math.floor(((session.endedAt || Date.now()) - session.startedAt) / 1000);
  const verdict = percent >= 90 ? tr("Xuất sắc", "Excellent") : percent >= 70 ? tr("Rất tốt", "Very good") : percent >= 50 ? tr("Đạt — cố gắng thêm nhé", "Passed — keep practicing") : tr("Cần ôn lại", "Needs more practice");
  const missed = missedCount();
  const minutes = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const seconds = String(elapsed % 60).padStart(2, "0");
  const firstTry = session.firstTryCorrect.filter(Boolean).length;
  app.innerHTML = `
    <section class="card result-card">
      <p class="eyebrow">${tr("Kết quả bài làm", "Quiz results")}</p>
      <div class="result-score">${count ? (correct / count * 10).toFixed(2) : "0"}</div>
      <p class="result-subtitle">${tr(`điểm / 10 · ${correct}/${count} câu đúng · ${Math.round(percent)}%`, `score / 10 · ${correct}/${count} correct · ${Math.round(percent)}%`)}</p>
      <p class="result-verdict">${verdict}</p>
      <div class="result-progress"><span style="width:${percent}%"></span></div>
      <div class="result-stats">
        <div class="stat"><strong style="color:#15803d">${correct}</strong><span>${tr("Đúng", "Correct")}</span></div>
        <div class="stat"><strong style="color:#dc2626">${wrong}</strong><span>${tr("Sai", "Incorrect")}</span></div>
        <div class="stat"><strong style="color:#b45309">${skipped}</strong><span>${tr("Bỏ trống", "Unanswered")}</span></div>
        <div class="stat"><strong style="color:#2563eb">${firstTry}</strong><span>${tr("Đúng ngay lần 1", "Correct on first try")}</span></div>
        <div class="stat"><strong>${session.redoCount}</strong><span>${tr("Lần làm lại", "Retries")}</span></div>
        <div class="stat"><strong>${minutes}:${seconds}</strong><span>${tr("Thời gian", "Time")}</span></div>
      </div>
      <div class="result-actions">
        <button class="button button-primary" id="review-quiz" type="button">${tr("Xem lại bài làm", "Review answers")}</button>
        <button class="button button-warning" id="retry-missed" type="button" ${missed ? "" : "disabled"}>${tr("Làm lại câu sai", "Retry missed")} (${wrong})</button>
        <button class="button button-outline" id="retry-all" type="button">${tr("Làm lại toàn bộ", "Retry all")}</button>
        <button class="button button-outline" id="result-home" type="button">${tr("Về trang chủ", "Home")}</button>
      </div>
    </section>`;
  document.querySelector("#review-quiz").addEventListener("click", () => {
    state.review = true;
    state.reviewFilter = "all";
    state.questionIndex = 0;
    renderQuiz();
  });
  document.querySelector("#retry-missed").addEventListener("click", retryMissed);
  document.querySelector("#retry-all").addEventListener("click", () => {
    const redo = newSession(shuffledQuestions(session.questions), "Làm lại toàn bộ");
    redo.redoCount = session.redoCount + 1;
    state.session = redo;
    state.review = false;
    state.questionIndex = 0;
    renderQuiz();
  });
  document.querySelector("#result-home").addEventListener("click", renderHome);
}

document.addEventListener("keydown", (event) => {
  if (state.screen !== "quiz" || event.altKey || event.ctrlKey || event.metaKey) return;
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
  const key = event.key.toUpperCase();
  if (key === "ARROWLEFT") moveQuestion(-1);
  else if (key === "ARROWRIGHT" || key === "ENTER" || key === " ") {
    event.preventDefault();
    moveQuestion(1);
  } else if (!state.review && LETTERS.includes(key) && LETTERS.indexOf(key) < state.session.questions[state.questionIndex].options.length) {
    chooseOption(LETTERS.indexOf(key));
  } else if (!state.review && /^[1-8]$/.test(key) && Number(key) <= state.session.questions[state.questionIndex].options.length) {
    chooseOption(Number(key) - 1);
  } else if (!state.review && key === "R") retryMissed();
});

settingsButton.addEventListener("click", openSettings);
submitButton.addEventListener("click", submitQuiz);

document.querySelector(".brand").addEventListener("click", (event) => {
  if (state.screen === "home") return;
  event.preventDefault();
  if (window.confirm(tr("Bạn có muốn quay về trang chủ không? Tiến độ bài làm hiện tại sẽ bị mất.", "Return to the home page? Your current quiz progress will be lost."))) {
    renderHome();
  }
});

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {
    notify(tr("Chế độ ngoại tuyến chưa bật được. Hãy mở ứng dụng qua HTTPS hoặc localhost.", "Offline mode could not be enabled. Open the app over HTTPS or localhost."));
  }));
}

renderHome();
