// Тесты путей и виртуальной файловой системы
const test = require('node:test');
const assert = require('node:assert/strict');
const { VirtualFS, FsError } = require('../src/fs.js');

function makeFs() {
  const fs = new VirtualFS().load({
    home: { user: { 'readme.txt': 'hi', docs: { 'notes.txt': 'n' } } },
    tmp: {},
    vault: { __locked: 'OPEN', 'gold.txt': '$' },
  });
  fs.cd('/home/user');
  return fs;
}

test('cd ../../.. не уходит выше корня', () => {
  const fs = makeFs();
  fs.cd('../../../../../..');
  assert.equal(fs.pwd(), '/');
  fs.cd('/home/user/../../..');
  assert.equal(fs.pwd(), '/');
  assert.equal(fs.resolve('/../../etc').join('/'), 'etc');
});

test('cd: абсолютный, относительный, .., /, ~ пути', () => {
  const fs = makeFs();
  fs.cd('docs'); assert.equal(fs.pwd(), '/home/user/docs');
  fs.cd('..'); assert.equal(fs.pwd(), '/home/user');
  fs.cd('/'); assert.equal(fs.pwd(), '/');
  fs.cd('home/user/docs'); assert.equal(fs.pwd(), '/home/user/docs');
  fs.cd('~'); assert.equal(fs.pwd(), '/home/user');
  fs.cd('./docs/../docs//.'); assert.equal(fs.pwd(), '/home/user/docs');
  assert.equal(fs.displayPath(), '~/docs');
});

test('cd в файл — Not a directory, текущая папка не меняется', () => {
  const fs = makeFs();
  assert.throws(() => fs.cd('readme.txt'), { message: 'Not a directory' });
  assert.throws(() => fs.cd('readme.txt/x'), { message: 'Not a directory' });
  assert.equal(fs.pwd(), '/home/user');
});

test('cd в несуществующую папку — No such file or directory', () => {
  const fs = makeFs();
  assert.throws(() => fs.cd('nope'), { message: 'No such file or directory' });
});

test('cat папки и несуществующего файла', () => {
  const fs = makeFs();
  assert.throws(() => fs.readFile('docs'), { message: 'Is a directory' });
  assert.throws(() => fs.readFile('ghost.txt'), { message: 'No such file or directory' });
  assert.equal(fs.readFile('docs/notes.txt'), 'n');
});

test('mkdir существующей папки — File exists; mkdir -p — без ошибки', () => {
  const fs = makeFs();
  assert.throws(() => fs.mkdir('docs'), { message: 'File exists' });
  fs.mkdir('a/b/c', { parents: true });
  fs.mkdir('a/b/c', { parents: true });
  assert.equal(fs.lookup('a/b/c').type, 'dir');
  assert.throws(() => fs.mkdir('x/y'), { message: 'No such file or directory' });
});

test('mkdir "my folder" создаёт одну папку с пробелом в имени', () => {
  const fs = makeFs();
  fs.mkdir('my folder');
  assert.deepEqual(fs.ls().map((e) => e.name), ['docs', 'my folder', 'readme.txt']);
});

test('опасные имена: __proto__ и constructor — обычные имена, без порчи объектов', () => {
  const fs = makeFs();
  fs.mkdir('__proto__');
  fs.touch('constructor');
  assert.equal(fs.lookup('__proto__').type, 'dir');
  assert.equal(fs.lookup('constructor').type, 'file');
  assert.equal({}.polluted, undefined);
  assert.throws(() => fs.lookup('toString'), { message: 'No such file or directory' });
});

test('плохие имена отклоняются', () => {
  const fs = makeFs();
  assert.throws(() => fs.mkdir(''), FsError);
  assert.throws(() => fs.touch('a\u0000b'), /control characters/);
  assert.throws(() => fs.touch('x'.repeat(300)), /too long/);
  assert.throws(() => fs.mkdir('/'), /not permitted/);
});

test('запись, дописывание и лимит размера файла', () => {
  const fs = makeFs();
  fs.writeFile('a.txt', 'one');
  fs.writeFile('a.txt', '\ntwo', { append: true });
  assert.equal(fs.readFile('a.txt'), 'one\ntwo');
  assert.throws(() => fs.writeFile('big.txt', 'x'.repeat(200000)), /too large/);
  assert.throws(() => fs.writeFile('docs', 'x'), /Is a directory/);
});

test('rm: файл, папка без -r, текущая папка', () => {
  const fs = makeFs();
  fs.rm('readme.txt');
  assert.equal(fs.exists('readme.txt'), false);
  assert.throws(() => fs.rm('docs'), /Is a directory/);
  fs.cd('docs');
  assert.throws(() => fs.rm('/home', { recursive: true }), /current directory/);
  assert.throws(() => fs.rm('/'), /not permitted/);
});

test('запертая папка открывается только правильным кодом', () => {
  const fs = makeFs();
  assert.throws(() => fs.cd('/vault'), /Permission denied/);
  assert.throws(() => fs.readFile('/vault/gold.txt'), /Permission denied/);
  assert.equal(fs.unlock('/vault', 'wrong'), false);
  assert.equal(fs.unlock('/vault', 'OPEN'), true);
  assert.equal(fs.readFile('/vault/gold.txt'), '$');
});

test('лимит количества узлов защищает от бесконечного mkdir', () => {
  const fs = makeFs();
  assert.throws(() => { for (let i = 0; i < 6000; i++) fs.touch('f' + i); }, /node limit/);
});
