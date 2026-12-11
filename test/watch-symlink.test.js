const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const watch = require('../lib/watch');

// _Materials / _Design は共有ドライブへのシンボリックリンク（claude-skills の drive-link）。
// 監視がリンクをたどると、ドライブ内の数千〜数万のフォルダまで監視してしまう。
// watch タスクが登録するすべての gulp.watch に followSymlinks: false が渡ることを確認する。
test('watch タスクの gulp.watch はすべてシンボリックリンクをたどらない', () => {
  const calls = [];
  const tasks = {};
  const fakeGulp = {
    task: (name, fn) => { tasks[name] = fn; },
    series: () => () => {},
    parallel: () => () => {},
    watch: (globs, opts, fn) => { calls.push({ globs, opts }); return { on: () => {} }; }
  };
  watch.register(fakeGulp, {});
  tasks.watch(() => {});

  assert.ok(calls.length >= 6, 'php/html/css/js・scss・画像・svg の監視が登録される');
  for (const c of calls) {
    assert.strictEqual(
      c.opts && typeof c.opts === 'object' && c.opts.followSymlinks, false,
      `followSymlinks: false が渡る: ${JSON.stringify(c.globs)}`
    );
  }
});

// 実際の gulp.watch（chokidar）でも、リンク先のフォルダが監視対象に入らないことを確認する
test('実際の gulp.watch でリンク先のフォルダを監視しない', async () => {
  const gulp = require('gulp');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-build-watch-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-build-drive-'));
  fs.mkdirSync(path.join(outside, 'deep'), { recursive: true });
  fs.writeFileSync(path.join(outside, 'deep', 'x.php'), '');
  fs.writeFileSync(path.join(tmp, 'index.php'), '');
  fs.symlinkSync(outside, path.join(tmp, '_Materials'));

  const cwd = process.cwd();
  process.chdir(tmp);
  try {
    const w = gulp.watch(watch.reloadGlobs('php'), watch.WATCH_OPTIONS);
    await new Promise((resolve) => w.on('ready', resolve));
    const dirs = Object.keys(w.getWatched());
    await w.close();
    assert.ok(!dirs.some((d) => d.includes('deep')), 'リンク先の deep を監視しない: ' + dirs.join(', '));
  } finally {
    process.chdir(cwd);
  }
});
