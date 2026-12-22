# Cat Quiz

Cat Quiz is a browser-based quiz app that reads `.docx` files locally and can be installed as a Progressive Web App (PWA). It does not upload documents or answers to a server. Offline spelling correction fixes a small set of common typos and words with exactly one close dictionary match; ambiguous and unknown words are left unchanged.

## Run locally

From this folder, run:

```powershell
python -m http.server 8000
```

Open `http://localhost:8000` in a recent browser. The app shell is cached for offline use after its first successful load. Word files are processed by the browser; ZIP deflate support is required.

## Install on iPhone

Host these files at an HTTPS address, open that address in Safari on the iPhone, tap **Share**, then **Add to Home Screen**. iPhone PWA installation requires HTTPS; `localhost` is a development exception and is not an installable address for a different phone. No hosting or publishing is included in this project.

## Supported Word layout

- Question headings such as `Câu 1: ...`, `Question 1: ...`, or `1. ...`
- Options labeled `A.`, `B.`, and so on, including several options in one paragraph
- Correct answers declared with `Đáp án: A` / `Answer: A`, or marked with `*`, bold, underline, or highlight
- Optional `Giải thích:` text, images in question/answer/explanation paragraphs, and paragraphs inside tables

The app supports shuffling, adjustable 0–5 second auto-advance after answering a question (manual navigation does not start the timer), light/dark appearance, keyboard navigation, short correct/incorrect answer tones, review, scoring, and retrying missed or unanswered questions. During a quiz, use **Nộp bài** at the top right beside **Cài đặt**; settings can change the auto-advance delay or appearance, or open the question index. The previous/next controls stay fixed at the bottom of the screen, with wider touch targets. For quizzes loaded from multiple files, question numbering restarts at 1 in each part; the bottom bar shows only the current part, its scrollable question buttons, and progress, and opens the question index when the part heading is tapped. The question index first lists parts with their answered/total counts, then opens that part's numbered question grid. Image conversion from unsupported Word formats may not be available in the browser.

The Vietnamese word list is from [Street Side Software's cspell-dicts](https://github.com/streetsidesoftware/cspell-dicts/tree/main/dictionaries/vi_VN), licensed under the MIT License; its license is included at `spellcheck/LICENSE`. Spelling corrections are best-effort and do not modify the original Word file.
