// Тесты разбора ввода. Запуск: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, tokenize, ParseError } = require('../src/parser.js');

test('пустой ввод и одни пробелы — это не команда', () => {
  assert.equal(parse(''), null);
  assert.equal(parse('     '), null);
  assert.equal(parse('\t  \t'), null);
});

test('лишние пробелы между словами и по краям игнорируются', () => {
  assert.deepEqual(parse('   ls    -a     /home   '), { cmd: 'ls', args: ['-a', '/home'], redirect: null });
});

test('mkdir "my folder" — один аргумент, а не два', () => {
  assert.deepEqual(parse('mkdir "my folder"').args, ['my folder']);
  assert.deepEqual(parse("mkdir 'my folder'").args, ['my folder']);
});

test('echo "a   b" сохраняет пробелы внутри кавычек', () => {
  assert.deepEqual(parse('echo "a   b"').args, ['a   b']);
  assert.deepEqual(parse('echo "hello world"').args, ['hello world']);
});

test('незакрытая кавычка — понятная ошибка', () => {
  assert.throws(() => parse('echo "hello'), { name: 'ParseError', message: /unclosed quote "/ });
  assert.throws(() => parse("echo 'hello"), ParseError);
});

test('пустые кавычки дают пустой аргумент', () => {
  assert.deepEqual(parse('mkdir ""').args, ['']);
});

test('экранирование: \\" внутри кавычек, \\ пробел вне кавычек', () => {
  assert.deepEqual(parse('echo "say \\"hi\\""').args, ['say "hi"']);
  assert.deepEqual(parse('mkdir my\\ folder').args, ['my folder']);
});

test('одинарные кавычки не трогают обратный слэш', () => {
  assert.deepEqual(parse("echo 'a\\b'").args, ['a\\b']);
});

test('слитые кавычки склеиваются в одно слово', () => {
  assert.deepEqual(parse('echo ab"c d"e').args, ['abc de']);
});

test('перенаправление > и >>', () => {
  assert.deepEqual(parse('echo hi > a.txt'), { cmd: 'echo', args: ['hi'], redirect: { op: '>', target: 'a.txt' } });
  assert.deepEqual(parse('echo hi >>a.txt').redirect, { op: '>>', target: 'a.txt' });
  assert.deepEqual(parse('echo "a > b"').args, ['a > b']); // в кавычках > — просто текст
});

test('ошибки перенаправления', () => {
  assert.throws(() => parse('echo hi >'), /syntax error/);
  assert.throws(() => parse('echo hi > a > b'), /only one redirection/);
  assert.throws(() => parse('> file'), /missing command/);
});

test('HTML — это просто текст для парсера', () => {
  assert.deepEqual(parse('echo <img src=x onerror=alert(1)>'),
    { cmd: 'echo', args: ['<img', 'src=x', 'onerror=alert(1)>'], redirect: null });
  assert.deepEqual(tokenize('<b>bold</b>'), [{ type: 'word', value: '<b>bold</b>' }]);
});

test('слишком длинный ввод отклоняется', () => {
  assert.throws(() => parse('echo ' + 'x'.repeat(5000)), /too long/);
});
