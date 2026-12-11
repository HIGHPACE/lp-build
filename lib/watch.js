// BrowserSync とファイル監視。
//
// SCSS は保存されたファイルに対応するエントリだけをコンパイルする。
// 全件（css:all）は104エントリで数秒かかるが、1ファイルなら0.5秒台で済む。
//
// 監視対象にはパーシャル（_*.scss）も含める。lib/css.js の SCSS_SRC は
// "!./**/_*.scss" でパーシャルを除外しているため、これを監視グロブに使うと
// パーシャルを保存しても何も起きない。
const browserSync = require('browser-sync').create();
const path = require('node:path');

const css = require('./css');
const images = require('./images');
const scssTargets = require('./scss-targets');

const NOT_NODE_MODULES = '!./node_modules/**';

// 監視でシンボリックリンクをたどらない。_Materials / _Design は共有ドライブへの
// リンク（claude-skills の drive-link）なので、たどるとドライブ内の数千〜数万の
// フォルダまで監視してしまう（sbivc では監視590フォルダのうち581がリンク先だった）。
// chokidar の既定は followSymlinks: true。
const WATCH_OPTIONS = { followSymlinks: false };

// scope（LP_BUILD_SCOPE、lib/scope.js）があれば案件ディレクトリだけを見る。
const scopedGlobs = (pattern, scope) =>
  scope ? scope.map((s) => `./${s}/${pattern}`) : [`./${pattern}`];

// 監視グロブ。パーシャルを含み、exclude で外したディレクトリは監視しない。
const scssWatchGlobs = (excludes = [], scope = null) => [
  ...scopedGlobs('**/*.scss', scope),
  NOT_NODE_MODULES,
  ...excludes.map((p) => '!./' + String(p).replace(/^\.?\//, ''))
];

// ブラウザをリロードするだけの監視グロブ（php / html / css / js）
const reloadGlobs = (ext, scope = null) => [...scopedGlobs(`**/*.${ext}`, scope), NOT_NODE_MODULES];

const DEFAULT_PROXY = 'http://localhost:8000';

// BrowserSync の proxy 先。WordPress テーマの案件では Local のサイトURL
// （http://<site>.local）を向ける必要があるため、プロジェクト側の gulpfile から
// 指定できるようにしている。指定しなければ従来どおり localhost:8000 を見る。
//
// 環境変数を最優先にしているのは、同じテーマを別のドメインで開く担当者が
// gulpfile.js を書き換えずに済むようにするため。書き換えると
// コミットに無関係な差分が混ざる。
const resolveProxy = (options = {}) =>
  process.env.LP_BUILD_PROXY || options.proxy || DEFAULT_PROXY;

const register = (gulp, options = {}) => {
  gulp.task('serve', (done) => {
    browserSync.init({ proxy: resolveProxy(options), open: true });
    done();
  });

  gulp.task('watch', (done) => {
    const browserReload = (done) => {
      browserSync.reload();
      done();
    };

    // node_modules を除外する。除外しないと './**/*.js' だけで
    // node_modules 配下の2000超のディレクトリを監視してしまう。
    const scope = options.scope || null;
    for (const ext of ['php', 'html', 'css', 'js']) {
      gulp.watch(reloadGlobs(ext, scope), WATCH_OPTIONS, browserReload);
    }

    const excludes = options.exclude || [];
    const scssWatcher = gulp.watch(scssWatchGlobs(excludes, scope), WATCH_OPTIONS);

    const compileChangedScss = (changedPath) => {
      const rel = path.relative(process.cwd(), changedPath);
      const entries = scssTargets.resolveEntries(rel, excludes);

      if (entries.length === 0) return;

      // パーシャルの場合は読み替え先を表示する
      const isPartial = path.basename(rel).startsWith('_');
      console.log('[scss] ' + rel + (isPartial ? ' → ' + entries.join(', ') : ''));

      // リロードは上の './**/*.css' 監視が拾う（ここで reload すると二重になる）
      (async () => {
        for (const e of entries) {
          await css.compileOne(e);
          await css.compileOne(e, { min: true });
        }
      })().catch((err) => console.log('[scss] コンパイル失敗:', err.message));
    };

    scssWatcher.on('change', compileChangedScss);
    scssWatcher.on('add', compileChangedScss);

    gulp.watch(images.imageGlobs(scope), WATCH_OPTIONS, gulp.series('images', 'webp', browserReload));
    gulp.watch(images.svgGlobs(scope), WATCH_OPTIONS, gulp.series('svgs', browserReload));

    done();
  });

  // 最初に一括ビルド → サーバー起動 → 監視
  gulp.task(
    'default',
    gulp.series(gulp.parallel('css:all', 'images', 'webp', 'svgs'), 'serve', 'watch')
  );
};

module.exports = { register, scssWatchGlobs, reloadGlobs, resolveProxy, WATCH_OPTIONS };
