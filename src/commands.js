// commands.js — оболочка: принимает строку, разбирает её парсером,
// находит команду в Map и возвращает список "событий" для экрана.
// Здесь нет DOM: этот файл не знает, как выглядит страница, поэтому его легко тестировать.
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const Parser = isNode ? require('./parser.js') : root.BarsParser;
  const FS = isNode ? require('./fs.js') : root.BarsFS;
  const Content = isNode ? require('./content.js') : root.BarsContent;

  const MAX_OUTPUT = 100000; // символов вывода на одну команду

  const THEMES = new Map([
    ['retro', { user: 'user', host: 'bars', title: 'зелёный ЭЛТ-монитор' }],
    ['cyber', { user: 'user', host: 'n30n', title: 'киберпанк' }],
    ['granny', { user: 'vnuchok', host: 'babushka', title: 'терминал бабушки' }],
  ]);

  // Разбор флагов: ['-rf', 'a', '--', '-b'] → { flags: Set(r,f), rest: ['a','-b'] }
  function parseFlags(name, args, allowed) {
    const flags = new Set();
    const rest = [];
    let flagsDone = false;
    for (const arg of args) {
      if (!flagsDone && arg === '--') { flagsDone = true; continue; }
      if (!flagsDone && arg.length > 1 && arg.startsWith('-')) {
        for (const f of arg.slice(1)) {
          if (!allowed.includes(f)) throw new CommandError(`${name}: invalid option -- '${f}'`);
          flags.add(f);
        }
        continue;
      }
      rest.push(arg);
    }
    return { flags, rest };
  }

  class CommandError extends Error {}

  // Облачко для barsay: перенос текста по словам
  function speechBubble(text, width = 40) {
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
      for (let w = word; w.length; w = w.slice(width)) {
        const piece = w.slice(0, width);
        if (!line) line = piece;
        else if ((line + ' ' + piece).length <= width) line += ' ' + piece;
        else { lines.push(line); line = piece; }
      }
    }
    if (line || !lines.length) lines.push(line);
    const max = Math.max(...lines.map((l) => l.length));
    const out = [' ' + '_'.repeat(max + 2)];
    lines.forEach((l, i) => {
      const [a, b] = lines.length === 1 ? ['<', '>'] : i === 0 ? ['/', '\\'] : i === lines.length - 1 ? ['\\', '/'] : ['|', '|'];
      out.push(`${a} ${l.padEnd(max)} ${b}`);
    });
    out.push(' ' + '-'.repeat(max + 2));
    return out.join('\n');
  }

  const BARS_ART = [
    '   \\',
    '    \\    /\\_/\\',
    '        ( o.o )   ~ снежный барс ~',
    '         > ^ <',
    '        /|   |\\',
    '       (_|   |_)~~~~',
  ].join('\n');

  const COFFEE_ART = ['     ( (', '      ) )', '   ........', '   |      |]', '   \\      /', '    `----\''].join('\n');

  function createShell({ fs, history, now = () => new Date(), random = Math.random, theme = 'retro' } = {}) {
    if (!fs) { fs = new FS.VirtualFS().load(Content.WORLD); fs.cd('~'); }
    const state = { theme: THEMES.has(theme) ? theme : 'retro' };
    const commands = new Map();

    const def = (name, usage, desc, run, hidden = false) => commands.set(name, { usage, desc, run, hidden });

    // ---------- уровень 1 ----------

    def('help', 'help [команда]', 'список команд или справка по одной', (args, ctx) => {
      if (args[0]) {
        const c = commands.get(args[0]);
        if (!c || c.hidden) throw new CommandError(`help: no help for '${args[0]}'`);
        ctx.print(`${c.usage}\n  ${c.desc}`);
        return;
      }
      ctx.print('Команды BARS-OS (все работают только с виртуальными файлами):', 'accent');
      const visible = [...commands.values()].filter((c) => !c.hidden);
      const width = Math.max(...visible.map((c) => c.usage.length));
      for (const c of visible) ctx.print(`  ${c.usage.padEnd(width)}  ${c.desc}`);
      ctx.print('Клавиши: ↑/↓ история, Tab автодополнение, Ctrl+L очистить, Ctrl+C сбросить строку.', 'dim');
    });

    def('ls', 'ls [-a] [путь...]', 'содержимое папки (-a: со скрытыми)', (args, ctx) => {
      const { flags, rest } = parseFlags('ls', args, ['a']);
      const paths = rest.length ? rest : ['.'];
      paths.forEach((p, i) => {
        const entries = fs.ls(p, { all: flags.has('a') }); // ошибки FsError поймает execute
        if (paths.length > 1) ctx.print(`${i ? '\n' : ''}${p}:`);
        if (!entries.length) return;
        const segments = [];
        entries.forEach((e, j) => {
          if (j) segments.push({ text: '  ' });
          const cls = e.type === 'dir' ? 'dir' : e.name.startsWith('.') ? 'hidden' : 'file';
          segments.push({ text: e.type === 'dir' ? e.name + '/' : e.name, cls });
        });
        ctx.print(segments);
      });
    });

    def('cd', 'cd [путь]', 'перейти в папку (без пути — домой ~)', (args) => {
      if (args.length > 1) throw new CommandError('cd: too many arguments');
      const target = args[0] === undefined ? '~' : args[0];
      try { fs.cd(target); }
      catch (e) {
        if (e instanceof FS.FsError && e.message === 'Permission denied' && target.includes('peak')) {
          throw new CommandError(`cd: ${target}: Permission denied — вершина заперта. Ищи код: cat /expedition/start.txt`);
        }
        throw e;
      }
    });

    def('pwd', 'pwd', 'показать текущую папку', (args, ctx) => ctx.print(fs.pwd()));

    def('cat', 'cat файл...', 'показать содержимое файла', (args, ctx) => {
      if (!args.length) throw new CommandError('cat: missing file operand');
      for (const p of args) {
        try {
          ctx.print(fs.readFile(p).replace(/\n$/, ''));
        } catch (e) {
          if (!(e instanceof FS.FsError)) throw e;
          ctx.error(`cat: ${p}: ${e.message}`); // одна ошибка не мешает остальным файлам
        }
      }
    });

    def('mkdir', 'mkdir [-p] папка...', 'создать папку (-p: со всеми родителями)', (args, ctx) => {
      const { flags, rest } = parseFlags('mkdir', args, ['p']);
      if (!rest.length) throw new CommandError('mkdir: missing operand');
      for (const p of rest) {
        try { fs.mkdir(p, { parents: flags.has('p') }); }
        catch (e) {
          if (!(e instanceof FS.FsError)) throw e;
          ctx.error(`mkdir: cannot create directory '${p}': ${e.message}`);
        }
      }
    });

    def('touch', 'touch файл...', 'создать пустой файл', (args, ctx) => {
      if (!args.length) throw new CommandError('touch: missing file operand');
      for (const p of args) {
        try { fs.touch(p); }
        catch (e) {
          if (!(e instanceof FS.FsError)) throw e;
          ctx.error(`touch: cannot touch '${p}': ${e.message}`);
        }
      }
    });

    def('echo', 'echo [текст...]', 'напечатать текст (echo hi > файл — записать в файл)', (args, ctx) => {
      ctx.print(args.join(' '));
    });

    def('clear', 'clear', 'очистить экран', (args, ctx) => ctx.clear());

    def('history', 'history [-c]', 'история команд (-c: очистить)', (args, ctx) => {
      const { flags } = parseFlags('history', args, ['c']);
      if (flags.has('c')) { history && history.clear(); return; }
      const list = history ? history.list() : [];
      const pad = String(list.length).length;
      list.forEach((cmd, i) => ctx.print(`  ${String(i + 1).padStart(pad)}  ${cmd}`));
    });

    // ---------- дополнительно ----------

    def('rm', 'rm [-r] путь...', 'удалить виртуальный файл/папку', (args, ctx) => {
      const { flags, rest } = parseFlags('rm', args, ['r', 'f']);
      if (!rest.length) throw new CommandError('rm: missing operand');
      if (rest.some((p) => fs.resolve(p).length === 0)) {
        throw new CommandError('rm: корень защищён горами. Даже барс не может удалить /');
      }
      for (const p of rest) {
        try { fs.rm(p, { recursive: flags.has('r') }); }
        catch (e) {
          if (!(e instanceof FS.FsError)) throw e;
          if (!(flags.has('f') && e.message === 'No such file or directory')) ctx.error(`rm: cannot remove '${p}': ${e.message}`);
        }
      }
    });

    def('tree', 'tree [путь]', 'дерево папок', (args, ctx) => {
      ctx.print(fs.tree(args[0] || '.').join('\n'));
    });

    def('whoami', 'whoami', 'кто я', (args, ctx) => ctx.print(THEMES.get(state.theme).user));

    def('date', 'date', 'текущие дата и время', (args, ctx) => ctx.print(now().toString()));

    def('theme', 'theme [retro|cyber|granny]', 'сменить тему оформления', (args, ctx) => {
      if (!args[0]) {
        for (const [name, t] of THEMES) ctx.print(`  ${name === state.theme ? '*' : ' '} ${name.padEnd(7)} ${t.title}`);
        return;
      }
      if (!THEMES.has(args[0])) throw new CommandError(`theme: unknown theme '${args[0]}'. Есть: ${[...THEMES.keys()].join(', ')}`);
      state.theme = args[0];
      ctx.theme(args[0]);
      if (args[0] === 'granny') ctx.print('Внучок, ты покушал? Шрифт сделала побольше, чтобы глаза не портил.', 'accent');
      else ctx.print(`Тема: ${THEMES.get(args[0]).title}`, 'accent');
    });

    def('fortune', 'fortune', 'мудрость дня', (args, ctx) => {
      const list = Content.FORTUNES;
      ctx.print(list[Math.floor(random() * list.length) % list.length], 'accent');
    });

    def('barsay', 'barsay текст', 'снежный барс говорит твой текст', (args, ctx) => {
      ctx.print(speechBubble(args.join(' ') || 'Мяу. То есть... Р-р-р!') + '\n' + BARS_ART);
    });

    def('coffee', 'coffee', 'сварить кофе в горах', (args, ctx) => {
      ctx.print('Разжигаем горелку...', 'dim');
      ctx.delay(500);
      ctx.print('На высоте 3000 м вода кипит примерно при 90°C...', 'dim');
      ctx.delay(700);
      ctx.print(COFFEE_ART + '\nКофе готов. Слегка недоварен, но с видом на горы.');
    });

    def('hack', 'hack', '«взломать» что-нибудь (понарошку)', (args, ctx) => {
      const steps = [
        'Подключение к мейнфрейму барса...',
        'Обход файрвола из снега... [██████░░░░] 60%',
        'Обход файрвола из снега... [██████████] 100%',
        'Расшифровка пароля: ********',
      ];
      for (const s of steps) { ctx.print(s, 'ok'); ctx.delay(450); }
      ctx.print('ДОСТУП ПОЛУЧЕН... шутка.', 'accent');
      ctx.print('Этот терминал ничего не может взломать: он не выполняет настоящие команды.\nИменно поэтому он безопасен.');
    });

    def('quest', 'quest', 'игра «Код снежного барса»', (args, ctx) => {
      let opened = false;
      try { fs.lookup('/expedition/peak/summit.txt'); opened = true; } catch (e) { /* ещё заперто */ }
      if (opened) ctx.print('Вершина уже открыта! cat /expedition/peak/summit.txt', 'ok');
      else ctx.print(fs.readFile('/expedition/start.txt'));
    });

    def('unlock', 'unlock КОД', 'открыть запертую вершину кодом', (args, ctx) => {
      if (args.length !== 1) throw new CommandError('unlock: usage: unlock КОД');
      let ok;
      try { ok = fs.unlock('/expedition/peak', args[0].toUpperCase()); }
      catch (e) {
        if (e instanceof FS.FsError && e.message === 'Not locked') { ctx.print('Вершина уже открыта.'); return; }
        throw e;
      }
      if (!ok) throw new CommandError('unlock: неверный код. Барс недовольно фыркает.');
      ctx.print('Щёлк! Замок открыт. Теперь: cd /expedition/peak, затем cat summit.txt', 'ok');
    });

    def('about', 'about', 'о проекте', (args, ctx) => {
      ctx.print('BARS-OS — учебный терминал (курс «Разработка с ИИ»).\nВиртуальная ФС в памяти, никаких настоящих команд, вывод только как текст.');
    });

    // ---------- пасхалки (не видны в help) ----------
    def('sudo', 'sudo', '', () => {
      throw new CommandError('user is not in the sudoers file. Барс доложит об этом инциденте.');
    }, true);
    def('exit', 'exit', '', (args, ctx) => ctx.print('Из гор так просто не уходят. Закрой вкладку, если очень надо.'), true);
    def('salam', 'salam', '', (args, ctx) => ctx.print('Саламатсызбы! Кош келиңиз на базу BARS-OS.', 'accent'), true);

    // ---------- выполнение строки ----------

    // Возвращает массив событий:
    //   { type: 'line', content: string | [{text, cls}], cls }
    //   { type: 'delay', ms }   { type: 'clear' }   { type: 'theme', name }
    function execute(input) {
      const events = [];
      let size = 0;
      let truncated = false;

      const push = (content, cls) => {
        if (truncated) return;
        const text = Array.isArray(content) ? content.map((s) => s.text).join('') : String(content);
        if (size + text.length > MAX_OUTPUT) {
          truncated = true;
          events.push({ type: 'line', content: `... вывод обрезан: больше ${MAX_OUTPUT} символов`, cls: 'err' });
          return;
        }
        size += text.length;
        events.push({ type: 'line', content: Array.isArray(content) ? content : text, cls: cls || '' });
      };
      const error = (msg) => push(msg, 'err');

      let parsed;
      try {
        parsed = Parser.parse(input);
      } catch (e) {
        if (history) history.add(input);
        error(e instanceof Parser.ParseError ? `parse error: ${e.message}` : 'parse error');
        return events;
      }
      if (!parsed) return events; // пустая строка: ничего не делаем и не пишем в историю
      if (history) history.add(input);

      const command = commands.get(parsed.cmd);
      if (!command) {
        error(`${parsed.cmd}: command not found. Набери help`);
        return events;
      }

      // При > / >> обычный вывод собираем в буфер, ошибки показываем на экране
      const buffer = [];
      const ctx = {
        print: parsed.redirect
          ? (content) => buffer.push(Array.isArray(content) ? content.map((s) => s.text).join('') : String(content))
          : push,
        error,
        delay: (ms) => { if (!parsed.redirect) events.push({ type: 'delay', ms }); },
        clear: () => events.push({ type: 'clear' }),
        theme: (name) => events.push({ type: 'theme', name }),
      };

      try {
        command.run(parsed.args, ctx);
      } catch (e) {
        if (e instanceof CommandError) error(e.message);
        else if (e instanceof FS.FsError) {
          const where = parsed.args[0] !== undefined ? parsed.args[0] + ': ' : '';
          error(`${parsed.cmd}: ${where}${e.message}`);
        } else {
          error(`${parsed.cmd}: unexpected error`); // подробности не показываем пользователю
          if (typeof console !== 'undefined') console.error(e);
        }
      }

      if (parsed.redirect) {
        const text = buffer.length ? buffer.join('\n') + '\n' : '';
        try { fs.writeFile(parsed.redirect.target, text, { append: parsed.redirect.op === '>>' }); }
        catch (e) {
          if (!(e instanceof FS.FsError)) throw e;
          error(`${parsed.cmd}: ${parsed.redirect.target}: ${e.message}`);
        }
      }
      return events;
    }

    // ---------- Tab-автодополнение ----------
    // Возвращает { line, options }: новая строка и варианты (если их несколько)
    function complete(line) {
      const firstSpace = line.search(/\s/);
      if (firstSpace === -1) {
        const names = [...commands.entries()].filter(([n, c]) => !c.hidden && n.startsWith(line)).map(([n]) => n).sort();
        if (names.length === 1) return { line: names[0] + ' ', options: [] };
        return { line: extend(line, names), options: names.length > 1 ? names : [] };
      }
      const cut = line.lastIndexOf(' ') + 1;
      const head = line.slice(0, cut);
      const fragment = line.slice(cut);
      const slash = fragment.lastIndexOf('/');
      const dirPart = slash === -1 ? '' : fragment.slice(0, slash + 1);
      const base = slash === -1 ? fragment : fragment.slice(slash + 1);
      const matches = fs.namesIn(dirPart || '.')
        .filter((e) => e.name.startsWith(base) && (base.startsWith('.') || !e.name.startsWith('.')))
        .sort((a, b) => a.name.localeCompare(b.name));
      if (matches.length === 1) {
        const m = matches[0];
        const name = m.name.replace(/([\s"'\\])/g, '\\$1'); // пробелы экранируем: my\ folder
        return { line: head + dirPart + name + (m.type === 'dir' ? '/' : ' '), options: [] };
      }
      const names = matches.map((m) => m.name);
      const extended = extend(base, names);
      return {
        line: head + dirPart + (/[\s"'\\]/.test(extended) ? base : extended),
        options: names.length > 1 ? names.map((n, i) => n + (matches[i].type === 'dir' ? '/' : '')) : [],
      };
    }

    // Общий префикс вариантов
    function extend(prefix, names) {
      if (!names.length) return prefix;
      let common = names[0];
      for (const n of names) while (!n.startsWith(common)) common = common.slice(0, -1);
      return common.length > prefix.length ? common : prefix;
    }

    function prompt() {
      const t = THEMES.get(state.theme);
      return `${t.user}@${t.host}:${fs.displayPath()}$`;
    }

    return { execute, complete, prompt, commands, fs, state };
  }

  const api = { createShell, THEMES, MAX_OUTPUT, speechBubble };
  if (isNode) module.exports = api;
  else root.BarsShell = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
