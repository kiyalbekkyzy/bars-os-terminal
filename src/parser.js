// parser.js — превращает строку ввода в команду и аргументы.
// Ничего не выполняет: только разбирает текст.
(function (root) {
  'use strict';

  const MAX_INPUT = 4096;

  class ParseError extends Error {
    constructor(message) {
      super(message);
      this.name = 'ParseError';
    }
  }

  // Разбить строку на токены: { type: 'word', value } или { type: 'op', value: '>' | '>>' }
  function tokenize(input) {
    if (typeof input !== 'string') throw new ParseError('input must be a string');
    if (input.length > MAX_INPUT) throw new ParseError(`input too long (max ${MAX_INPUT} characters)`);

    const tokens = [];
    let current = '';     // слово, которое сейчас собираем
    let inWord = false;   // начали ли мы слово (нужно, чтобы "" стало пустым аргументом)
    let quote = null;     // открытая кавычка: '"', "'" или null

    const pushWord = () => {
      if (inWord) tokens.push({ type: 'word', value: current });
      current = '';
      inWord = false;
    };

    for (let i = 0; i < input.length; i++) {
      const ch = input[i];

      if (quote) {
        if (ch === quote) { quote = null; continue; }                // закрыли кавычку
        if (quote === '"' && ch === '\\' && (input[i + 1] === '"' || input[i + 1] === '\\')) {
          current += input[++i];                                     // \" или \\ внутри "…"
          continue;
        }
        current += ch;                                               // внутри кавычек всё — текст
        continue;
      }

      if (ch === '"' || ch === "'") { quote = ch; inWord = true; continue; }

      if (ch === '\\') {                                             // \x вне кавычек = буква x
        if (i + 1 < input.length) { current += input[++i]; inWord = true; }
        continue;
      }

      if (/\s/.test(ch)) { pushWord(); continue; }                   // пробел/таб — разделитель

      // > — перенаправление, только если начинает новое слово (после пробела).
      // Внутри слова (<b>, alert(1)>) это обычный символ.
      if (ch === '>' && !inWord) {
        if (input[i + 1] === '>') { tokens.push({ type: 'op', value: '>>' }); i++; }
        else tokens.push({ type: 'op', value: '>' });
        continue;
      }

      current += ch;
      inWord = true;
    }

    if (quote) throw new ParseError(`unclosed quote ${quote}`);
    pushWord();
    return tokens;
  }

  // Собрать из токенов команду: { cmd, args, redirect } или null для пустой строки
  function parse(input) {
    const tokens = tokenize(input);
    if (tokens.length === 0) return null;

    const words = [];
    let redirect = null;

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === 'word') { words.push(t.value); continue; }

      // t — оператор > или >>
      const target = tokens[i + 1];
      if (!target || target.type !== 'word') throw new ParseError(`syntax error near '${t.value}'`);
      if (redirect) throw new ParseError('only one redirection is allowed');
      redirect = { op: t.value, target: target.value };
      i++; // имя файла уже использовали
    }

    if (words.length === 0) throw new ParseError('missing command');
    return { cmd: words[0], args: words.slice(1), redirect };
  }

  const api = { tokenize, parse, ParseError, MAX_INPUT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BarsParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
