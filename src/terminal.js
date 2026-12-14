// terminal.js — экран: клавиатура, вывод, анимации, темы.
// Весь текст попадает на страницу только через textContent — никогда как HTML.
(function () {
  'use strict';

  const MAX_LINES = 1000;          // больше строк на экране не держим
  const MAX_DELAY = 2000;          // самая длинная пауза анимации, мс
  const SAFE_CLASSES = new Set(['', 'err', 'ok', 'dim', 'accent', 'dir', 'file', 'hidden', 'prompt', 'logo']);

  const terminal = document.getElementById('terminal');
  const output = document.getElementById('output');
  const promptEl = document.getElementById('prompt');
  const input = document.getElementById('cmd');

  // localStorage может быть запрещён (приватный режим, file://) — тогда работаем без него
  const storage = (() => {
    try { const s = window.localStorage; s.setItem('bars-test', '1'); s.removeItem('bars-test'); return s; }
    catch (e) { return null; }
  })();

  const { THEMES } = window.BarsShell;
  let savedTheme = 'retro';
  try { const t = storage && storage.getItem('bars-theme'); if (THEMES.has(t)) savedTheme = t; } catch (e) { /* нет хранилища */ }

  const history = new window.BarsHistory.History({ storage });
  const shell = window.BarsShell.createShell({ history, theme: savedTheme });

  let busy = false;   // идёт анимация — ввод ждёт
  let skip = false;   // пользователь нажал клавишу — пропускаем паузы
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- вывод ----------

  const safeClass = (c) => (SAFE_CLASSES.has(c) ? c : '');

  function appendLine(content, cls) {
    const line = document.createElement('div');
    line.className = ('line ' + safeClass(cls)).trim();
    if (Array.isArray(content)) {
      for (const seg of content) {
        const span = document.createElement('span');
        const c = safeClass(seg.cls || '');
        if (c) span.className = c;
        span.textContent = seg.text;          // текст, не HTML
        line.appendChild(span);
      }
    } else {
      line.textContent = content;             // текст, не HTML
    }
    output.appendChild(line);
    while (output.childElementCount > MAX_LINES) output.firstElementChild.remove();
  }

  function echoCommand(text) {
    appendLine([{ text: shell.prompt() + ' ', cls: 'prompt' }, { text }]);
  }

  function setTheme(name) {
    if (!THEMES.has(name)) return;
    for (const n of THEMES.keys()) document.body.classList.toggle('theme-' + n, n === name);
    try { storage && storage.setItem('bars-theme', name); } catch (e) { /* не страшно */ }
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Проиграть события от оболочки: строки, паузы, очистку, смену темы
  async function play(events) {
    busy = true;
    for (const ev of events) {
      if (ev.type === 'line') appendLine(ev.content, ev.cls);
      else if (ev.type === 'clear') output.replaceChildren();
      else if (ev.type === 'theme') setTheme(ev.name);
      else if (ev.type === 'delay' && !skip && !reducedMotion) { scrollDown(); await sleep(Math.min(ev.ms, MAX_DELAY)); }
    }
    busy = false;
    skip = false;
    updatePrompt();
    scrollDown();
  }

  function updatePrompt() { promptEl.textContent = shell.prompt(); }
  function scrollDown() { terminal.scrollTop = terminal.scrollHeight; }
  function cursorToEnd() { requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length)); }

  // ---------- клавиатура ----------

  input.addEventListener('keydown', async (e) => {
    if (busy) {                 // во время анимации любая клавиша её ускоряет
      skip = true;
      e.preventDefault();
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const line = input.value;
      input.value = '';
      echoCommand(line);
      await play(shell.execute(line));
      return;
    }

    if (e.key === 'ArrowUp') { e.preventDefault(); input.value = history.up(input.value); cursorToEnd(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); input.value = history.down(); cursorToEnd(); return; }

    if (e.key === 'Tab') {
      e.preventDefault();
      const result = shell.complete(input.value);
      if (result.options.length) {
        echoCommand(input.value);
        appendLine(result.options.join('  '), 'dim');
        scrollDown();
      }
      input.value = result.line;
      return;
    }

    if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); output.replaceChildren(); return; }

    if (e.ctrlKey && (e.key === 'c' || e.key === 'C') && input.selectionStart === input.selectionEnd) {
      e.preventDefault();      // Ctrl+C без выделения — сброс строки (с выделением — обычное копирование)
      echoCommand(input.value + '^C');
      input.value = '';
      history.resetCursor();
      scrollDown();
    }
  });

  // Клик по терминалу ставит фокус в строку ввода (если человек не выделяет текст)
  terminal.addEventListener('click', () => {
    if (!window.getSelection().toString()) input.focus();
  });

  // ---------- заставка ----------

  const LOGO = [
    ' ____    _    ____  ____         ___  ____',
    '| __ )  / \\  |  _ \\/ ___|       / _ \\/ ___|',
    '|  _ \\ / _ \\ | |_) \\___ \\ _____| | | \\___ \\',
    '| |_) / ___ \\|  _ < ___) |_____| |_| |___) |',
    '|____/_/   \\_\\_| \\_\\____/       \\___/|____/',
  ].join('\n');

  function bootEvents() {
    const ev = [];
    const line = (content, cls = '') => ev.push({ type: 'line', content, cls });
    const wait = (ms) => ev.push({ type: 'delay', ms });
    line(LOGO, 'logo');
    wait(300);
    for (const step of ['Проверка снега на перевалах', 'Монтирование виртуальной ФС (только в памяти)', 'Отключение настоящих команд', 'Пробуждение снежного барса']) {
      line([{ text: '[ ' }, { text: ' OK ', cls: 'ok' }, { text: ' ] ' + step }]);
      wait(220);
    }
    line('');
    line('Добро пожаловать на BARS-OS. Набери help, чтобы увидеть команды, или quest, чтобы начать игру.', 'accent');
    line('(любая клавиша пропускает анимацию)', 'dim');
    return ev;
  }

  setTheme(savedTheme);
  updatePrompt();
  input.focus();
  play(bootEvents());
})();
