// fs.js — виртуальная файловая система. Живёт только в памяти (Map),
// никогда не трогает настоящие файлы компьютера.
(function (root) {
  'use strict';

  const HOME = ['home', 'user'];
  const MAX_NAME = 255;
  const MAX_FILE_SIZE = 100000;
  const MAX_NODES = 5000;

  class FsError extends Error {
    constructor(message) {
      super(message);
      this.name = 'FsError';
    }
  }

  const makeDir = () => ({ type: 'dir', children: new Map() });
  const makeFile = (content = '') => ({ type: 'file', content: String(content) });

  // Проверка имени файла/папки
  function validateName(name) {
    if (name === '') throw new FsError('Invalid name: empty');
    if (name === '.' || name === '..') throw new FsError(`Invalid name: ${name}`);
    if (name.length > MAX_NAME) throw new FsError('File name too long');
    if (/[\u0000-\u001f\u007f]/.test(name)) throw new FsError('Invalid name: control characters');
  }

  class VirtualFS {
    constructor() {
      this.root = makeDir();
      this.cwd = [];        // текущая папка как массив сегментов
      this.nodeCount = 1;
    }

    // ---------- пути ----------

    // Превратить строку пути в массив сегментов от корня.
    // '..' в корне ничего не делает — выше '/' уйти нельзя.
    resolve(path) {
      if (typeof path !== 'string') throw new FsError('Invalid path');
      let start;
      let rest = path;
      if (path === '~' || path.startsWith('~/')) { start = HOME.slice(); rest = path.slice(1); }
      else if (path.startsWith('/')) start = [];
      else start = this.cwd.slice();

      const parts = start;
      for (const seg of rest.split('/')) {
        if (seg === '' || seg === '.') continue;
        if (seg === '..') { parts.pop(); continue; }   // pop() на пустом массиве — просто ничего
        parts.push(seg);
      }
      return parts;
    }

    toPath(parts) { return '/' + parts.join('/'); }

    pwd() { return this.toPath(this.cwd); }

    // Красивый путь для приглашения: /home/user/docs → ~/docs
    displayPath() {
      const isHome = HOME.every((seg, i) => this.cwd[i] === seg);
      if (isHome && this.cwd.length >= HOME.length) {
        const tail = this.cwd.slice(HOME.length);
        return tail.length ? '~/' + tail.join('/') : '~';
      }
      return this.pwd();
    }

    // Найти узел по сегментам. Бросает понятные ошибки.
    nodeAt(parts) {
      let node = this.root;
      for (const seg of parts) {
        if (node.type !== 'dir') throw new FsError('Not a directory');
        if (node.locked) throw new FsError('Permission denied');
        const next = node.children.get(seg);
        if (!next) throw new FsError('No such file or directory');
        node = next;
      }
      return node;
    }

    lookup(path) { return this.nodeAt(this.resolve(path)); }

    exists(path) {
      try { this.lookup(path); return true; } catch (e) { return false; }
    }

    // Родительская папка и имя последнего сегмента (для создания/удаления)
    parentOf(path) {
      const parts = this.resolve(path);
      if (parts.length === 0) throw new FsError('Operation not permitted on /');
      const name = parts[parts.length - 1];
      const parent = this.nodeAt(parts.slice(0, -1));
      if (parent.type !== 'dir') throw new FsError('Not a directory');
      if (parent.locked) throw new FsError('Permission denied');
      return { parent, name, parts };
    }

    addNode(parent, name, node) {
      validateName(name);
      if (this.nodeCount >= MAX_NODES) throw new FsError('No space left on device (node limit)');
      parent.children.set(name, node);
      this.nodeCount++;
      return node;
    }

    // ---------- операции ----------

    cd(path) {
      const parts = this.resolve(path);
      const node = this.nodeAt(parts);
      if (node.type !== 'dir') throw new FsError('Not a directory');
      if (node.locked) throw new FsError('Permission denied');
      this.cwd = parts;
    }

    // Список: [{ name, type }], отсортирован, скрытые (.имя) только с all
    ls(path = '.', { all = false } = {}) {
      const node = this.lookup(path);
      if (node.type === 'file') {
        const parts = this.resolve(path);
        return [{ name: parts[parts.length - 1], type: 'file' }];
      }
      if (node.locked) throw new FsError('Permission denied');
      return [...node.children.entries()]
        .filter(([name]) => all || !name.startsWith('.'))
        .map(([name, child]) => ({ name, type: child.type }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }

    readFile(path) {
      const node = this.lookup(path);
      if (node.type === 'dir') throw new FsError('Is a directory');
      return node.content;
    }

    writeFile(path, content, { append = false } = {}) {
      const text = String(content);
      const { parent, name } = this.parentOf(path);
      const existing = parent.children.get(name);
      if (existing && existing.type === 'dir') throw new FsError('Is a directory');
      const newContent = append && existing ? existing.content + text : text;
      if (newContent.length > MAX_FILE_SIZE) throw new FsError('File too large');
      if (existing) existing.content = newContent;
      else this.addNode(parent, name, makeFile(newContent));
    }

    mkdir(path, { parents = false } = {}) {
      if (parents) {
        const parts = this.resolve(path);
        let node = this.root;
        for (const seg of parts) {
          if (node.locked) throw new FsError('Permission denied');
          let next = node.children.get(seg);
          if (!next) next = this.addNode(node, seg, makeDir());
          else if (next.type !== 'dir') throw new FsError('Not a directory');
          node = next;
        }
        return;
      }
      const { parent, name } = this.parentOf(path);
      if (parent.children.has(name)) throw new FsError('File exists');
      this.addNode(parent, name, makeDir());
    }

    touch(path) {
      const { parent, name } = this.parentOf(path);
      if (parent.children.has(name)) return; // уже есть — как в настоящем touch, ничего не ломаем
      this.addNode(parent, name, makeFile(''));
    }

    rm(path, { recursive = false } = {}) {
      const { parent, name, parts } = this.parentOf(path);
      const node = parent.children.get(name);
      if (!node) throw new FsError('No such file or directory');
      if (node.type === 'dir' && !recursive) throw new FsError('Is a directory (use rm -r)');
      // Нельзя удалить папку, в которой мы стоим (или её родителя)
      const isAncestorOfCwd = parts.every((seg, i) => this.cwd[i] === seg) && parts.length <= this.cwd.length;
      if (isAncestorOfCwd) throw new FsError('Cannot remove the current directory or its parent');
      parent.children.delete(name);
      this.nodeCount -= countNodes(node);
    }

    // Строки для команды tree
    tree(path = '.', maxLines = 500) {
      const start = this.lookup(path);
      const lines = [path === '.' ? '.' : path];
      const walk = (node, prefix) => {
        if (node.type !== 'dir' || node.locked) return;
        const entries = [...node.children.entries()]
          .filter(([n]) => !n.startsWith('.'))
          .sort((a, b) => a[0].localeCompare(b[0]));
        entries.forEach(([name, child], i) => {
          if (lines.length >= maxLines) return;
          const last = i === entries.length - 1;
          const label = child.type === 'dir' ? name + '/' + (child.locked ? ' [locked]' : '') : name;
          lines.push(prefix + (last ? '└── ' : '├── ') + label);
          walk(child, prefix + (last ? '    ' : '│   '));
        });
      };
      walk(start, '');
      return lines;
    }

    // Список имён в папке для Tab-автодополнения (без ошибок)
    namesIn(path) {
      try {
        const node = this.lookup(path);
        if (node.type !== 'dir' || node.locked) return [];
        return [...node.children.entries()].map(([name, child]) => ({ name, type: child.type }));
      } catch (e) {
        return [];
      }
    }

    // Загрузить начальное дерево из простого объекта
    // { "file.txt": "текст", "folder": { ... }, "locked": { __locked: "CODE", ... } }
    load(spec, node = this.root) {
      for (const [name, value] of Object.entries(spec)) {
        if (name === '__locked') { node.locked = true; node.code = value; continue; }
        if (typeof value === 'string') this.addNode(node, name, makeFile(value));
        else this.load(value, this.addNode(node, name, makeDir()));
      }
      return this;
    }

    // Отпереть запертую папку кодом (для квеста)
    unlock(path, code) {
      const { parent, name } = this.parentOf(path);
      const node = parent.children.get(name);
      if (!node) throw new FsError('No such file or directory');
      if (node.type !== 'dir' || !node.locked) throw new FsError('Not locked');
      if (code !== node.code) return false;
      node.locked = false;
      return true;
    }
  }

  function countNodes(node) {
    if (node.type !== 'dir') return 1;
    let n = 1;
    for (const child of node.children.values()) n += countNodes(child);
    return n;
  }

  const api = { VirtualFS, FsError, HOME, MAX_FILE_SIZE, MAX_NODES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BarsFS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
