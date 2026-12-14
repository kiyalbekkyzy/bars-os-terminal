// Тесты команд, истории и безопасности
const test = require('node:test');
const assert = require('node:assert/strict');
const fsReal = require('node:fs');
const path = require('node:path');
const { createShell, MAX_OUTPUT } = require('../src/commands.js');
const { History } = require('../src/history.js');

// Текст всех строк вывода одной командой
const text = (events) => events.filter((e) => e.type === 'line')
  .map((e) => (Array.isArray(e.content) ? e.content.map((s) => s.text).join('') : e.content)).join('\n');
const errors = (events) => events.filter((e) => e.type === 'line' && e.cls === 'err');

function shell() {
  const history = new History();
  return { sh: createShell({ history, random: () => 0 }), history };
}

test('старт в домашней папке, приглашение показывает ~', () => {
  const { sh } = shell();
  assert.equal(text(sh.execute('pwd')), '/home/user');
  assert.equal(sh.prompt(), 'user@bars:~$');
});

test('неизвестная команда — понятная ошибка; constructor и __proto__ — тоже неизвестные', () => {
  const { sh } = shell();
  for (const name of ['nope', 'constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    const ev = sh.execute(name);
    assert.equal(errors(ev).length, 1, name);
    assert.match(text(ev), /command not found/);
  }
});

test('XSS: echo возвращает тег как обычный текст', () => {
  const { sh } = shell();
  const ev = sh.execute('echo <img src=x onerror=alert(1)>');
  assert.equal(text(ev), '<img src=x onerror=alert(1)>');
  assert.equal(text(sh.execute('echo <script>alert(1)</script>')), '<script>alert(1)</script>');
});

test('echo сохраняет пробелы в кавычках, mkdir "my folder" делает одну папку', () => {
  const { sh } = shell();
  assert.equal(text(sh.execute('echo "a   b"   c')), 'a   b c');
  sh.execute('mkdir "my folder"');
  assert.equal(text(sh.execute('ls')), 'my folder/  notes/  projects/  readme.txt');
});

test('ошибки путей в командах', () => {
  const { sh } = shell();
  assert.equal(text(sh.execute('cd readme.txt')), 'cd: readme.txt: Not a directory');
  assert.equal(text(sh.execute('cat notes')), 'cat: notes: Is a directory');
  assert.equal(text(sh.execute('cat ghost.txt')), 'cat: ghost.txt: No such file or directory');
  assert.equal(text(sh.execute('mkdir notes')), "mkdir: cannot create directory 'notes': File exists");
  sh.execute('cd ../../../../..');
  assert.equal(text(sh.execute('pwd')), '/');
});

test('перенаправление > и >> пишет в виртуальный файл', () => {
  const { sh } = shell();
  assert.deepEqual(sh.execute('echo hello > a.txt'), []);
  sh.execute('echo world >> a.txt');
  assert.equal(text(sh.execute('cat a.txt')), 'hello\nworld');
  assert.match(text(sh.execute('echo x > notes')), /Is a directory/);
});

test('незакрытая кавычка и пустой ввод', () => {
  const { sh, history } = shell();
  assert.match(text(sh.execute('echo "oops')), /unclosed quote/);
  assert.deepEqual(sh.execute(''), []);
  assert.deepEqual(sh.execute('    '), []);
  assert.deepEqual(history.list(), ['echo "oops']);
});

test('история: без пустых строк и повторов подряд, ↑/↓ работают', () => {
  const h = new History();
  h.add('ls'); h.add('ls'); h.add('   '); h.add('pwd'); h.add('ls');
  assert.deepEqual(h.list(), ['ls', 'pwd', 'ls']);
  assert.equal(h.up('dra'), 'ls');
  assert.equal(h.up(), 'pwd');
  assert.equal(h.up(), 'ls');
  assert.equal(h.up(), 'ls'); // упёрлись в начало
  assert.equal(h.down(), 'pwd');
  assert.equal(h.down(), 'ls');
  assert.equal(h.down(), 'dra'); // вернули черновик
});

test('история переживает "обновление страницы" и не доверяет испорченным данным', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  new History({ storage }).add('cat readme.txt');
  assert.deepEqual(new History({ storage }).list(), ['cat readme.txt']);
  store.set('bars-history', '{"not":"an array"}');
  assert.deepEqual(new History({ storage }).list(), []);
  store.set('bars-history', '[1, null, "ok", {"x":1}]');
  assert.deepEqual(new History({ storage }).list(), ['ok']);
  store.set('bars-history', 'not json at all');
  assert.deepEqual(new History({ storage }).list(), []);
});

test('огромный вывод обрезается, а не вешает терминал', () => {
  const { sh } = shell();
  // 40 000 строк по 40 символов в файл через >> нельзя (лимит файла), поэтому собираем вывод cat из многих файлов
  for (let i = 0; i < 30; i++) sh.execute(`echo ${'x'.repeat(4000)} > f${i}.txt`);
  const files = Array.from({ length: 30 }, (_, i) => `f${i}.txt`).join(' ');
  const ev = sh.execute(`cat ${files}`);
  const total = text(ev).length;
  assert.ok(total <= MAX_OUTPUT + 200, `вывод ${total} символов`);
  assert.match(text(ev), /вывод обрезан/);
});

test('квест проходится: ls -a находит тайник, unlock открывает вершину', () => {
  const { sh } = shell();
  sh.execute('cd /expedition/camp');
  assert.doesNotMatch(text(sh.execute('ls')), /\.tent/);
  assert.match(text(sh.execute('ls -a')), /\.tent/);
  assert.match(text(sh.execute('cd /expedition/peak')), /Permission denied/);
  assert.match(text(sh.execute('unlock BARS-0000')), /неверный код/);
  assert.match(text(sh.execute('unlock bars-7134')), /Замок открыт/);
  sh.execute('cd ../peak');
  assert.match(text(sh.execute('cat summit.txt')), /ВЕРШИНЕ/);
});

test('rm не может удалить корень, rm -rf / — пасхалка', () => {
  const { sh } = shell();
  assert.match(text(sh.execute('rm -rf /')), /корень защищён/);
  assert.match(text(sh.execute('rm -x a')), /invalid option/);
});

test('Tab-автодополнение команд и путей', () => {
  const { sh } = shell();
  assert.equal(sh.complete('his').line, 'history ');
  assert.deepEqual(sh.complete('c').options, ['cat', 'cd', 'clear', 'coffee']);
  assert.equal(sh.complete('cat rea').line, 'cat readme.txt ');
  assert.equal(sh.complete('cd no').line, 'cd notes/');
  sh.execute('mkdir "my folder"');
  assert.equal(sh.complete('cd my').line, 'cd my\\ folder/');
});

test('безопасность: в коде нет innerHTML, eval, new Function, document.write', () => {
  const dir = path.join(__dirname, '..', 'src');
  for (const file of fsReal.readdirSync(dir)) {
    const code = fsReal.readFileSync(path.join(dir, file), 'utf8')
      .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n'); // комментарии не считаем
    for (const bad of [/\.innerHTML\b/, /\.outerHTML\b/, /insertAdjacentHTML/, /\beval\s*\(/, /new\s+Function\s*\(/, /document\.write/, /\bfetch\s*\(/, /XMLHttpRequest/]) {
      assert.doesNotMatch(code, bad, `${file}: ${bad}`);
    }
  }
});
