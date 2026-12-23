"use strict";
/* 안 보고 설명하기 (백지 공부법): 문제 3개를 푼 뒤 설명하고, Gemini가 bank.js의 핵심(pts)을 기준으로 채점한다.
   채점 기준은 서버가 explain.json에서 직접 읽는다(= bank.js의 id·제목·핵심). bank.js의 pts를 고치면 explain.json도 다시 만든다. */
const PASS = 70;
const AI_URL = "https://script.google.com/macros/s/AKfycbxJ8XXccwEh_Aql2TTObEJhIkpXqQbE7jUYLkfCYxMjF53U9SposIeu2wxD5GC5dDBylw/exec";
const asArr = v => Array.isArray(v) ? v : (v ? [v] : []);
const cpNorm = t => String(t || "").replace(/[\s.,·!?()\[\]"'“”‘’:;\/~\-→=]+/g, "");

/* ---- 말하기 (국시 오답 퀘스트와 같은 방식) ---- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, recOn = false, srBlocked = false;
function micToggle() {
  if (!SR || srBlocked) { const el = $("#explainIn"); if (el) el.focus(); return; }
  if (recOn && rec) { rec.stop(); return; }
  try {
    rec = new SR(); rec.lang = "ko-KR"; rec.continuous = true; rec.interimResults = false;
    rec.onstart = () => { recOn = true; micUI(); };
    rec.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) { const el = $("#explainIn"); if (el) { el.value = (el.value ? el.value.replace(/\s*$/, " ") : "") + e.results[i][0].transcript; el.dispatchEvent(new Event("input", { bubbles: true })); } } };
    rec.onerror = e => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { srBlocked = true; render(); } };
    rec.onend = () => { recOn = false; micUI(); };
    rec.start();
  } catch (e) { srBlocked = true; render(); }
}
function micUI() { document.querySelectorAll(".btn.mic").forEach(b => { b.setAttribute("aria-pressed", String(recOn)); b.textContent = recOn ? "⏹ 그만 말하기" : "🎤 말하기"; }); }
function stopVoice() { try { if (recOn && rec) rec.stop(); } catch (e) {} }
const micBtn = () => (SR && !srBlocked) ? '<button class="btn mic" data-act="mic" aria-pressed="' + recOn + '">' + (recOn ? "⏹ 그만 말하기" : "🎤 말하기") + "</button>" : '<button class="btn" data-act="mic">🎤 말하기</button><span class="small muted">이 브라우저는 마이크가 막혀 있어요. 칸을 누르고 키보드의 🎤 받아쓰기로 말하세요.</span>';

/* ---- 채점 ---- */
/* AI가 안 될 때: 핵심마다 중요한 낱말이 절반 넘게 들어 있으면 말한 것으로 본다. 뜻이 반대인 것은 못 잡는다(화면에 알림) */
function simpleGrade(t, said) {
  const T = cpNorm(said), has = w => T.includes(w) || (w.length >= 3 && T.includes(w.slice(0, -1))) || (w.length >= 4 && T.includes(w.slice(0, -2)));
  const good = [], missing = [];
  t.pts.forEach(p => {
    const ws = [...new Set(String(p).split(/[\s·=→\/|,()+:]+/).map(cpNorm).filter(w => w.length >= 2 && !/^[\d①-⑳]+$/.test(w)))], miss = ws.filter(w => !has(w));
    if (ws.length && (ws.length - miss.length) / ws.length >= 0.5) good.push({ point: p, why: "" }); else missing.push({ point: p, explain: "" });
  });
  return { simple: true, score: Math.round(good.length / t.pts.length * 100), summary: "핵심 " + t.pts.length + "개 중 " + good.length + "개를 말했어요.", good, missing, wrong: [], better: "" };
}
async function gradeExplain() {
  const r = run, x = r && r.ex; if (!x || x.busy) return;
  const el = $("#explainIn"); if (el) x.said = el.value.trim();
  if (!x.said) { x.err = "먼저 말하거나 써 주세요."; return render(); }
  stopVoice(); x.busy = true; x.err = ""; render();
  let g = null, stop = false, why = "지금은 AI 채점에 연결되지 않아 핵심 낱말로 채점했어요.";
  const ctl = new AbortController(), body = JSON.stringify({ id: "law_" + r.t.id, said: x.said.slice(0, 800) });
  // text/plain 이어야 브라우저가 사전 확인(preflight) 없이 보낸다
  const ask = async () => {
    const j = await (await fetch(AI_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, signal: ctl.signal })).json();
    if (j && j.ok && j.grade && isFinite(j.grade.score)) return j.grade;
    if (j && j.code === "limit") { stop = true; why = "지금은 AI 채점을 쓰는 사람이 많아 핵심 낱말로 채점했어요. 잠시 뒤 「다시 채점」을 눌러 보세요."; }
    if (j && (j.code === "bad" || j.code === "nokey")) stop = true;   // 다시 보내도 같은 답
    throw new Error("no grade");
  };
  const wait = ms => new Promise(ok => setTimeout(ok, ms)), tries = [];
  for (const ms of [6000, 7000, 15000]) {
    if (stop || run !== r) break;
    tries.push(ask());
    g = await Promise.race([Promise.any(tries).catch(() => null), wait(ms)]) || null;
    if (g || stop) break;
    await wait(700);
  }
  ctl.abort();
  if (run !== r) return;   // 기다리는 동안 나간 경우
  x.grade = g || Object.assign(simpleGrade(r.t, x.said), { why }); x.busy = false;
  const st = S.topics[r.t.id], score = x.grade.score | 0;
  if (st) { st.ex = { score, ai: !x.grade.simple, d: today() }; st.rev = !(quizAll(r) && score >= PASS); }
  save(); render();
}
const quizAll = r => r.res.length > 0 && r.res.every(Boolean);
const passNow = r => quizAll(r) && !!r.ex.grade && (r.ex.grade.score | 0) >= PASS;
const revList = () => POOL().filter(t => S.topics[t.id] && S.topics[t.id].rev);

/* ---- 화면 ---- */
function gBlock(title, arr, k) {
  arr = asArr(arr); if (!arr.length) return "";
  return '<div class="gb ' + k + '"><h3>' + title + "</h3><ul>" + arr.map(a => { const o = a && typeof a === "object" ? a : { point: a }, bd = o.why || o.explain || o.fix || ""; return "<li><b>" + esc(o.point || o.said || "") + "</b>" + (bd ? '<div class="small">' + esc(bd) + "</div>" : "") + "</li>"; }).join("") + "</ul></div>";
}
function viewExplain(r) {
  const x = r.ex, t = r.t, ok = r.res.filter(Boolean).length;
  let h = '<p class="small muted" style="margin:0">문제 ' + r.res.length + "개 중 " + ok + "개 맞음 · 이제 안 보고 설명할 차례예요.</p>" +
    '<h3 class="sub">🗣 「' + esc(t.title) + "」의 핵심 " + t.pts.length + "가지를 떠올려 설명해 보세요.</h3>" +
    '<p class="small muted" style="margin:0">정리한 내용을 보지 말고 말하거나 써 보세요. 3문제를 다 맞히고 설명이 ' + PASS + "점 이상이면 학습 완료예요.<br>쓴 설명은 채점하려고 Google Gemini로 보내져요. 이름 같은 개인정보는 쓰지 마세요.</p>" +
    '<div class="row">' + micBtn() + '</div><textarea id="explainIn" maxlength="800" aria-label="설명 쓰기" placeholder="말하거나 직접 써도 돼요."' + (x.busy ? " readonly" : "") + ">" + esc(x.said) + "</textarea>";
  if (x.err) h += '<div class="notice">' + esc(x.err) + "</div>";
  if (!x.grade || x.busy) return h + '<button class="btn primary big" data-act="grade"' + (x.busy ? " disabled" : "") + ">" + (x.busy ? "Gemini가 채점하는 중… (보통 5초, 길면 30초)" : "✅ 채점 받기") + "</button>" + (x.busy ? "" : '<button class="btn" data-act="finish">설명 건너뛰기 (복습할 주제로 남아요)</button>') + "</section>";
  const g = x.grade, pass = passNow(r);
  h += '<div class="row"><span class="score">' + (g.score | 0) + '</span><span class="small muted">/ 100 · ' + (g.simple ? "핵심 낱말 비교 (AI 채점 아님)" : "Gemini 채점") + '</span><span class="chip' + (pass ? " okc" : "") + '">' + (pass ? "학습 완료" : "복습할 주제로 남음") + "</span></div>";
  if (g.summary) h += '<p style="margin:0">' + esc(g.summary) + "</p>";
  if (!pass && (g.score | 0) >= PASS) h += '<div class="notice">설명은 통과했지만 틀린 문제가 있어 복습할 주제로 남겼어요.</div>';
  if (g.simple) h += '<div class="notice">' + (g.why ? esc(g.why) + " " : "") + "낱말이 들어 있는지만 봐서, 뜻을 반대로 말해도 잡아내지 못해요. 아래 핵심과 직접 비교해 보세요.</div>";
  if (!g.simple && !asArr(g.missing).length && !asArr(g.wrong).length) h += '<div class="notice ok">틀리거나 빠뜨린 부분이 없어요 👏</div>';
  h += gBlock("❗ 안 말한 부분", g.missing, "warn") + gBlock("✖ 틀리게 말한 부분 (바로잡기)", g.wrong, "no") + gBlock("⭕ 맞게 말한 부분", g.good, "ok");
  if (g.better) h += '<div class="gb"><h3>이렇게 말하면 더 좋아요</h3><p style="margin:4px 0 0">' + esc(g.better) + "</p></div>";
  h += '<details><summary>📌 정리한 핵심 보기</summary><ul class="pts" style="margin-top:8px">' + t.pts.map(p => "<li>" + esc(p) + "</li>").join("") + "</ul></details>";
  return h + '<button class="btn primary big" data-act="finish">끝내기</button><button class="btn" data-act="grade">고쳐 쓰고 다시 채점</button></section>';
}
document.addEventListener("input", e => { if (e.target.id === "explainIn" && run && run.ex) run.ex.said = e.target.value; });
