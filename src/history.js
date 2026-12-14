// history.js — история команд: ↑/↓, без пустых строк и повторов подряд,
// сохраняется в localStorage (если он доступен).
(function (root) {
  'use strict';

  const MAX_ENTRY = 4096;

  class History {
    constructor({ storage = null, key = 'bars-history', max = 500 } = {}) {
      this.storage = storage;
      this.key = key;
      this.max = max;
      this.entries = [];
      this.load();
      this.resetCursor();
    }

    // Чтение из хранилища. Данные проверяем: только массив строк разумной длины.
    load() {
      if (!this.storage) return;
      try {
        const data = JSON.parse(this.storage.getItem(this.key) || '[]');
        if (Array.isArray(data)) {
          this.entries = data
            .filter((s) => typeof s === 'string' && s.trim() !== '' && s.length <= MAX_ENTRY)
            .slice(-this.max);
        }
      } catch (e) {
        this.entries = []; // испорченные данные — просто начинаем заново
      }
    }

    save() {
      if (!this.storage) return;
      try { this.storage.setItem(this.key, JSON.stringify(this.entries)); }
      catch (e) { /* хранилище полное или запрещено — история живёт только в памяти */ }
    }

    // Добавить команду. Возвращает true, если она реально добавлена.
    add(command) {
      const line = String(command).trim();
      this.resetCursor();
      if (line === '' || line.length > MAX_ENTRY) return false;
      if (this.entries[this.entries.length - 1] === line) return false; // повтор подряд
      this.entries.push(line);
      if (this.entries.length > this.max) this.entries.shift();
      this.save();
      this.resetCursor();
      return true;
    }

    clear() {
      this.entries = [];
      this.save();
      this.resetCursor();
    }

    list() { return this.entries.slice(); }

    // ---------- навигация стрелками ----------
    resetCursor() {
      this.cursor = this.entries.length; // позиция "после последней" = новая строка
      this.draft = '';
    }

    // ↑: более старая команда. currentInput запоминаем, чтобы ↓ его вернула.
    up(currentInput = '') {
      if (this.cursor === this.entries.length) this.draft = currentInput;
      if (this.cursor > 0) this.cursor--;
      return this.entries.length ? this.entries[this.cursor] : currentInput;
    }

    // ↓: более новая команда, в конце — то, что человек набирал.
    down() {
      if (this.cursor < this.entries.length) this.cursor++;
      return this.cursor === this.entries.length ? this.draft : this.entries[this.cursor];
    }
  }

  const api = { History };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BarsHistory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
